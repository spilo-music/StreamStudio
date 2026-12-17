use screencapturekit::{
    cm::CMSampleBufferExt, cv::CVPixelBufferLockFlags, prelude::*, recording_output::*,
};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex, mpsc},
    time::{Duration, Instant},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Latest = Arc<Mutex<Option<Vec<u8>>>>;

#[derive(serde::Serialize)]
pub struct Display {
    id: u32,
    width: u32,
    height: u32,
}

pub fn displays() -> Result<Vec<Display>> {
    Ok(SCShareableContent::get()?
        .displays()
        .iter()
        .map(|d| Display {
            id: d.display_id(),
            width: d.width(),
            height: d.height(),
        })
        .collect())
}

fn dimensions(w: u32, h: u32, limit: u32) -> (u32, u32) {
    let edge = w.max(h).max(1);
    let scale =
        |v: u32| ((u64::from(v) * u64::from(edge.min(limit)) / u64::from(edge)) as u32 & !1).max(2);
    (scale(w), scale(h))
}

struct Preview {
    latest: Latest,
    last: Mutex<Option<Instant>>,
}

impl SCStreamOutputTrait for Preview {
    fn did_output_sample_buffer(&self, sample: CMSampleBuffer, _: SCStreamOutputType) {
        let Ok(mut last) = self.last.try_lock() else {
            return;
        };
        if last.is_some_and(|t| t.elapsed() < Duration::from_millis(80)) {
            return;
        }
        let Some(buffer) = sample.pixel_buffer() else {
            return;
        };
        let Ok(lock) = buffer.lock(CVPixelBufferLockFlags::READ_ONLY) else {
            return;
        };
        // SAFETY: ScreenCaptureKit retains this immutable BGRA sample for the callback.
        // The read lock outlives the slice. Only owned, tightly packed pixels leave here.
        let Some(bytes) = (unsafe { lock.as_slice() }) else {
            return;
        };
        if let Some(frame) = pack(bytes, lock.width(), lock.height(), lock.bytes_per_row())
            && let Ok(mut slot) = self.latest.try_lock()
        {
            *slot = Some(frame);
            *last = Some(Instant::now());
        }
    }
}

fn pack(bytes: &[u8], w: usize, h: usize, stride: usize) -> Option<Vec<u8>> {
    if w == 0
        || h == 0
        || w > 8192
        || h > 8192
        || stride < w * 4
        || bytes.len() < stride.checked_mul(h)?
    {
        return None;
    }
    let step = w.max(h).div_ceil(640);
    let mut out = Vec::with_capacity(8 + 4 * w.div_ceil(step) * h.div_ceil(step));
    out.extend_from_slice(&(w.div_ceil(step) as u32).to_le_bytes());
    out.extend_from_slice(&(h.div_ceil(step) as u32).to_le_bytes());
    for row in bytes.chunks_exact(stride).take(h).step_by(step) {
        for p in row[..w * 4].as_chunks::<4>().0.iter().step_by(step) {
            out.extend_from_slice(&[p[2], p[1], p[0], 255]);
        }
    }
    Some(out)
}

struct Recording {
    _output: SCRecordingOutput,
    done: mpsc::Receiver<std::result::Result<(), String>>,
    path: PathBuf,
}

pub struct Session {
    stream: SCStream,
    latest: Latest,
    recording: Option<Recording>,
    errors: mpsc::Receiver<String>,
}

struct Delegate(mpsc::Sender<String>);
impl SCStreamDelegateTrait for Delegate {
    fn did_stop_with_error(&self, error: screencapturekit::error::SCError) {
        let _ = self.0.send(error.to_string());
    }
}

impl Session {
    pub fn start(id: u32, path: Option<PathBuf>, audio: bool, microphone: bool) -> Result<Self> {
        let content = SCShareableContent::get()?;
        let display = content
            .displays()
            .into_iter()
            .find(|d| d.display_id() == id)
            .ok_or("Display disconnected")?;
        let apps = content.applications();
        let excluded: Vec<_> = apps
            .iter()
            .filter(|a| a.process_id() as u32 == std::process::id())
            .collect();
        let filter = SCContentFilter::create()
            .with_display(&display)
            .with_excluding_applications(&excluded, &[])
            .build()?;
        let (w, h) = dimensions(
            display.width(),
            display.height(),
            if path.is_some() { 1920 } else { 640 },
        );
        let config = SCStreamConfiguration::new()
            .with_width(w)
            .with_height(h)
            .with_pixel_format(PixelFormat::BGRA)
            .with_queue_depth(3)
            .with_fps(if path.is_some() { 30 } else { 12 })
            .with_captures_audio(audio && path.is_some())
            .with_excludes_current_process_audio(true)
            .with_captures_microphone(microphone && path.is_some())?;
        let (tx, errors) = mpsc::channel();
        let mut stream = SCStream::new_with_delegate(&filter, &config, Delegate(tx.clone()))?;
        let latest = Latest::default();
        stream.add_output_handler(
            Preview {
                latest: latest.clone(),
                last: Mutex::new(None),
            },
            SCStreamOutputType::Screen,
        )?;
        let recording = if let Some(path) = path {
            if path.try_exists()? {
                return Err("Recording already exists".into());
            }
            let options = SCRecordingOutputConfiguration::new()?
                .with_output_url(&path)?
                .with_video_codec(SCRecordingOutputCodec::H264)
                .with_output_file_type(SCRecordingOutputFileType::MP4);
            let (finish, done) = mpsc::channel();
            let fail = finish.clone();
            let callbacks = RecordingCallbacks::new()
                .on_finish(move || {
                    let _ = finish.send(Ok(()));
                })
                .on_fail(move |error| {
                    let _ = tx.send(error.clone());
                    let _ = fail.send(Err(error));
                });
            let output = SCRecordingOutput::new_with_delegate(&options, callbacks)
                .ok_or("Recording unavailable on this Mac")?;
            stream.add_recording_output(&output)?;
            Some(Recording {
                _output: output,
                done,
                path,
            })
        } else {
            None
        };
        stream.start_capture()?;
        Ok(Self {
            stream,
            latest,
            recording,
            errors,
        })
    }

    pub fn frame(&self) -> Result<Vec<u8>> {
        if let Ok(error) = self.errors.try_recv() {
            return Err(error.into());
        }
        Ok(self
            .latest
            .lock()
            .map_err(|_| "Preview unavailable")?
            .take()
            .unwrap_or_default())
    }

    pub fn stop(self) -> Result<Option<PathBuf>> {
        self.stream.stop_capture()?;
        if let Some(rec) = self.recording {
            rec.done
                .recv_timeout(Duration::from_secs(12))
                .map_err(|_| "Recording finalization not confirmed")??;
            if rec.path.metadata()?.len() == 0 {
                return Err("Recording is empty".into());
            }
            Ok(Some(rec.path))
        } else {
            Ok(None)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fits_landscape_and_portrait_without_upscaling() {
        assert_eq!(dimensions(3840, 2160, 1920), (1920, 1080));
        assert_eq!(dimensions(2160, 3840, 1920), (1080, 1920));
        assert_eq!(dimensions(801, 601, 1920), (800, 600));
    }
    #[test]
    fn converts_bgra_and_skips_padding() {
        assert_eq!(
            pack(&[1, 2, 3, 4, 0, 0, 5, 6, 7, 8, 0, 0], 1, 2, 6).unwrap(),
            [1, 0, 0, 0, 2, 0, 0, 0, 3, 2, 1, 255, 7, 6, 5, 255]
        );
    }
    #[test]
    fn rejects_invalid_buffers() {
        assert!(pack(&[], 1, 1, 4).is_none());
        assert!(pack(&[0; 8], 2, 1, 4).is_none());
        assert!(pack(&[], 0, 0, 0).is_none());
    }
}
