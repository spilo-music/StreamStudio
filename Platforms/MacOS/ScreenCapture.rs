use crate::live_recorder::{Inputs, Recording, VideoHandler};
use crate::scene_renderer::{Kind, Layer, Renderer, Screens};
use screencapturekit::cg::CGRect;
use screencapturekit::{cm::CMSampleBufferExt, cv::CVPixelBufferLockFlags, prelude::*};
use std::{
    path::PathBuf,
    sync::{Arc, mpsc},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
enum Source {
    Display,
    Window,
    TestDisplay(CGRect),
}

type Latest = Arc<studio_engine::LatestFrame<apple_cf::cv::CVPixelBuffer>>;

#[derive(serde::Serialize)]
pub struct Display {
    id: u32,
    width: u32,
    height: u32,
}

pub fn microphones() -> Vec<(String, String)> {
    screencapturekit::audio_devices::AudioInputDevice::list()
        .into_iter()
        .map(|d| (d.id, d.name))
        .collect()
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

#[derive(serde::Serialize)]
pub struct WindowChoice {
    id: u32,
    pid: i32,
    label: String,
}

pub fn windows() -> Result<Vec<WindowChoice>> {
    Ok(SCShareableContent::get()?
        .windows()
        .iter()
        .filter_map(|w| {
            let owner = w.owning_application()?;
            let pid = owner.process_id();
            let name = w.title()?;
            if !w.is_on_screen()
                || w.window_layer() != 0
                || pid as u32 == std::process::id()
                || name.trim().is_empty()
            {
                return None;
            }
            Some(WindowChoice {
                id: w.window_id(),
                pid,
                label: format!("{} · {}", owner.application_name(), name),
            })
        })
        .collect())
}

#[derive(serde::Deserialize)]
#[serde(tag = "kind")]
pub enum Target {
    #[serde(skip)]
    TestDisplay(u32),
    Studio,
    Display {
        id: u32,
    },
    Window {
        id: u32,
        pid: i32,
    },
}

fn display_crop(display: CGRect, window: CGRect) -> Option<CGRect> {
    let x = window.origin.x - display.origin.x;
    let y = window.origin.y - display.origin.y;
    let (w, h) = (window.size.width, window.size.height);
    (x >= 0.0
        && y >= 0.0
        && w > 0.0
        && h > 0.0
        && x + w <= display.size.width
        && y + h <= display.size.height)
        .then(|| CGRect::new(x, y, w, h))
}

fn dimensions(w: u32, h: u32, limit: u32) -> (u32, u32) {
    let edge = w.max(h).max(1);
    let scale =
        |v: u32| ((u64::from(v) * u64::from(edge.min(limit)) / u64::from(edge)) as u32 & !1).max(2);
    (scale(w), scale(h))
}

// Only the scene renderer needs a short history. Raw preview stays latest-only.
#[derive(Clone, Default)]
struct SceneCapture(crate::scene_renderer::History);
impl SCStreamOutputTrait for SceneCapture {
    fn did_output_sample_buffer(&self, sample: CMSampleBuffer, _: SCStreamOutputType) {
        if let Some(buffer) = sample.pixel_buffer() {
            crate::timings::Stage::Screen.count();
            self.0.push(buffer);
        }
    }
}

struct Preview(Latest, Option<VideoHandler>);

impl SCStreamOutputTrait for Preview {
    fn did_output_sample_buffer(&self, sample: CMSampleBuffer, _: SCStreamOutputType) {
        if let Some(buffer) = sample.pixel_buffer() {
            crate::timings::Stage::Screen.count();
            self.0.publish(buffer);
            if let Some(tx) = &self.1
                && let Some(frame) = sample.pixel_buffer()
            {
                tx.send(frame, sample.presentation_timestamp())
            }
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

// An empty key belongs exclusively to a root window or the calibration probe.
fn screen_plan<'a>(
    target: Target,
    keys: impl Iterator<Item = &'a str>,
    system: bool,
) -> Result<Vec<(Option<String>, Target)>> {
    let mut plan = Vec::new();
    let mut remaining = keys.collect::<std::collections::BTreeSet<_>>();
    let root = match target {
        Target::Studio => None,
        Target::Display { id } if id != 0 => Some(id.to_string()),
        Target::Display { .. } => return Err("Invalid display".into()),
        Target::Window { .. } | Target::TestDisplay(_) => Some(String::new()),
    };
    if let Some(key) = root {
        if !remaining.remove(key.as_str()) {
            return Err("Missing root screen layer".into());
        }
        plan.push((Some(key), target));
    }
    for key in remaining {
        let id = key
            .parse::<u32>()
            .ok()
            .filter(|id| *id != 0 && id.to_string() == key)
            .ok_or("Select a display in the source scene")?;
        plan.push((Some(key.to_owned()), Target::Display { id }));
    }
    if plan.is_empty() && system {
        plan.push((None, Target::Studio));
    }
    Ok(plan)
}

pub struct Session {
    title: Option<Arc<[u8]>>,
    streams: Vec<SCStream>,
    pub renderer: Option<Renderer>,
    latest: Latest,
    pub recording: Option<Recording>,
    errors: mpsc::Receiver<String>,
}

struct Delegate(mpsc::Sender<String>);
impl SCStreamDelegateTrait for Delegate {
    fn did_stop_with_error(&self, error: screencapturekit::error::SCError) {
        let _ = self.0.send(error.to_string());
    }
}

impl Session {
    pub fn start(
        target: Target,
        path: Option<PathBuf>,
        inputs: Inputs,
        layers: Vec<Layer>,
    ) -> Result<Self> {
        let mut inputs = inputs;
        if layers.len() > 16 {
            return Err("Too many visible layers".into());
        }
        inputs.studio = true;
        inputs.movies = layers
            .iter()
            .filter(|l| matches!(l.kind, Kind::Movie))
            .map(|l| (l.value.clone(), l.gain.unwrap_or(1.0)))
            .collect();
        let encoding = path.is_some() || inputs.broadcast.is_some();
        let profile = inputs.profile;
        let inputs = if encoding {
            inputs
        } else {
            Inputs {
                profile,
                ..Default::default()
            }
        };
        let (tx, errors) = mpsc::channel();
        let latest = Latest::default();
        let plan = screen_plan(
            target,
            layers
                .iter()
                .filter(|l| matches!(l.kind, Kind::Screen))
                .map(|l| l.value.as_str()),
            inputs.system.is_some(),
        )?;
        let mut screens = Screens::default();
        let mut streams = Vec::new();
        // Capture system audio once, even when several displays are visible.
        let video_only = Inputs {
            profile,
            studio: true,
            ..Default::default()
        };
        for (key, target) in plan {
            let (filter, w, h, source) = Self::filter(target, profile.size().0.max(1920))?;
            let config = Self::configuration(
                w,
                h,
                source,
                if streams.is_empty() {
                    &inputs
                } else {
                    &video_only
                },
                encoding,
            )?;
            let mut stream = SCStream::new_with_delegate(&filter, &config, Delegate(tx.clone()))?;
            if let Some(key) = key {
                let capture = SceneCapture::default();
                screens.insert(key, capture.0.clone());
                stream.add_output_handler(capture, SCStreamOutputType::Screen)?;
            }
            streams.push(stream);
        }
        let (recording, video) = if encoding {
            let (recorder, handler) = Recording::create(
                streams.first_mut(),
                path,
                profile.size(),
                inputs,
                tx.clone(),
            )?;
            (Some(recorder), Some(handler))
        } else {
            (None, None)
        };
        let renderer = Renderer::spawn(layers, screens, latest.clone(), video, tx, profile)?;
        for (index, stream) in streams.iter().enumerate() {
            if let Err(error) = stream.start_capture() {
                for started in &streams[..index] {
                    let _ = started.stop_capture();
                }
                return Err(error.into());
            }
        }
        Ok(Self {
            title: None,
            streams,
            latest,
            recording,
            errors,
            renderer: Some(renderer),
        })
    }
    pub(crate) fn microphone_filter() -> Result<SCContentFilter> {
        Ok(Self::filter(Target::Studio, 16)?.0)
    }
    fn filter(target: Target, limit: u32) -> Result<(SCContentFilter, u32, u32, Source)> {
        let content = SCShareableContent::get()?;
        let id = match target {
            Target::TestDisplay(id) => {
                let window = content
                    .windows()
                    .into_iter()
                    .find(|win| {
                        win.window_id() == id
                            && win
                                .owning_application()
                                .is_some_and(|app| app.process_id() as u32 == std::process::id())
                    })
                    .ok_or("StreamStudio test window not found")?;
                let frame = window.frame();
                let (display, crop) = content
                    .displays()
                    .into_iter()
                    .find_map(|display| {
                        display_crop(display.frame(), frame).map(|crop| (display, crop))
                    })
                    .ok_or("Test window must fit inside one display")?;
                let filter = SCContentFilter::create()
                    .with_display(&display)
                    .with_including_windows(&[&window])
                    .build()?;
                return Ok((filter, 1920, 1080, Source::TestDisplay(crop)));
            }

            Target::Studio => content
                .displays()
                .first()
                .ok_or("No audio capture display")?
                .display_id(),
            Target::Display { id } => id,
            Target::Window { id, pid } => {
                let window = content
                    .windows()
                    .into_iter()
                    .find(|win| {
                        win.window_id() == id
                            && win.is_on_screen()
                            && win.window_layer() == 0
                            && win.owning_application().is_some_and(|app| {
                                app.process_id() == pid && pid as u32 != std::process::id()
                            })
                    })
                    .ok_or("Window unavailable. Select it again.")?;
                let size = window.frame().size;
                let (w, h) = dimensions(size.width as u32, size.height as u32, limit);
                let filter = SCContentFilter::create().with_window(&window).build()?;
                return Ok((filter, w, h, Source::Window));
            }
        };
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
        let (w, h) = dimensions(display.width(), display.height(), limit);
        if matches!(target, Target::Studio) {
            Ok((filter, 16, 16, Source::Display))
        } else {
            Ok((filter, w, h, Source::Display))
        }
    }

    pub fn test_window(
        id: u32,
        path: PathBuf,
        display_test: bool,
        title: Option<Vec<u8>>,
    ) -> Result<Self> {
        if display_test {
            let (filter, _, _, source) = Self::filter(Target::TestDisplay(id), 1920)?;
            return Self::open(
                filter,
                1920,
                1080,
                Some(path),
                Inputs {
                    title: title.map(Arc::from),
                    sync_test: cfg!(debug_assertions)
                        && std::env::args().any(|a| a == "--live-sync-test"),
                    ..Default::default()
                },
                source,
            );
        }
        let content = SCShareableContent::get()?;
        let window = content
            .windows()
            .into_iter()
            .find(|win| {
                win.window_id() == id
                    && win
                        .owning_application()
                        .is_some_and(|app| app.process_id() as u32 == std::process::id())
            })
            .ok_or("StreamStudio test window not found")?;
        let filter = SCContentFilter::create().with_window(&window).build()?;
        Self::open(
            filter,
            960,
            540,
            Some(path),
            Inputs::default(),
            Source::Window,
        )
    }

    fn configuration(
        w: u32,
        h: u32,
        source: Source,
        inputs: &Inputs,
        record: bool,
    ) -> Result<SCStreamConfiguration> {
        let config = SCStreamConfiguration::new()
            .with_width(w)
            .with_height(h)
            .with_scales_to_fit(true)
            .with_preserves_aspect_ratio(true)?
            .with_pixel_format(PixelFormat::BGRA)
            .with_queue_depth(7)
            .with_fps(if w == 16 && h == 16 {
                1
            } else if record && inputs.studio {
                (inputs.profile.fps.value() * 1.5).ceil().clamp(1., 120.) as u32
            } else if record {
                120
            } else {
                60
            })
            .with_shows_cursor(matches!(source, Source::Display))
            .with_sample_rate(48000)
            .with_channel_count(2)
            .with_captures_audio(inputs.system.is_some())
            .with_excludes_current_process_audio(true)
            .with_captures_microphone(false)?;
        let config = match source {
            Source::Display => config,
            Source::Window => config.with_ignores_shadows_single_window(true)?,
            Source::TestDisplay(crop) => config
                .with_ignores_shadows_display(true)?
                .with_source_rect(crop),
        };
        Ok(config)
    }
    fn open(
        filter: SCContentFilter,
        w: u32,
        h: u32,
        path: Option<PathBuf>,
        inputs: Inputs,
        source: Source,
    ) -> Result<Self> {
        let title = inputs.title.clone();
        if title.is_some() && (w < 416 || h < 80) {
            return Err("Display too small for title".into());
        }
        let encoding = path.is_some() || inputs.broadcast.is_some();
        let profile = inputs.profile;
        let inputs = if encoding {
            inputs
        } else {
            Inputs {
                profile,
                ..Default::default()
            }
        };
        let config = Self::configuration(w, h, source, &inputs, encoding)?;
        let (tx, errors) = mpsc::channel();
        let mut stream = SCStream::new_with_delegate(&filter, &config, Delegate(tx.clone()))?;
        let latest = Latest::default();
        let (recording, video) = if encoding {
            let (recorder, handler) =
                Recording::create(Some(&mut stream), path, (w, h), inputs, tx)?;
            (Some(recorder), Some(handler))
        } else {
            (None, None)
        };
        stream.add_output_handler(Preview(latest.clone(), video), SCStreamOutputType::Screen)?;
        stream.start_capture()?;
        Ok(Self {
            title,
            streams: vec![stream],
            renderer: None,
            latest,
            recording,
            errors,
        })
    }

    pub fn gpu_frame(
        &self,
        window: &objc2_app_kit::NSView,
        bounds: crate::metal_preview::Bounds,
    ) -> Result<bool> {
        if let Ok(error) = self.errors.try_recv() {
            return Err(error.into());
        }
        if let Some(recording) = &self.recording
            && !recording.budget.allow(
                apple_cf::cm::CMClock::host_time_clock()
                    .time()
                    .convert_scale(48000)
                    .value,
            )
        {
            return Ok(false);
        }
        crate::metal_preview::render(window, bounds, self.title.as_deref(), || self.latest.take())
            .map_err(|e| format!("GPU: {e}").into())
    }

    pub fn frame(&self) -> Result<Vec<u8>> {
        if let Ok(error) = self.errors.try_recv() {
            return Err(error.into());
        }
        let Some(buffer) = self.latest.take() else {
            return Ok(Vec::new());
        };
        let lock = buffer
            .lock(CVPixelBufferLockFlags::READ_ONLY)
            .map_err(|_| "Cannot read the preview surface")?;
        // SAFETY: the retained BGRA pixel buffer stays read-locked while pack copies
        // visible pixels. The borrowed bytes never escape this function.
        let bytes = unsafe { lock.as_slice() }.ok_or("Cannot map the preview surface")?;
        pack(bytes, lock.width(), lock.height(), lock.bytes_per_row())
            .ok_or_else(|| "Invalid preview dimensions".into())
    }

    pub fn stop(self) -> Result<Option<PathBuf>> {
        if let Some(recorder) = &self.recording {
            recorder.mark_end();
        }
        drop(self.renderer);
        let mut stopped = Ok(());
        for stream in self.streams {
            stopped = stopped.and(stream.stop_capture());
        }
        let path = self.recording.map(Recording::finish).transpose()?.flatten();
        stopped?;
        Ok(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn screen_routes_deduplicate_and_preserve_the_audio_owner() {
        let plan = screen_plan(
            Target::Display { id: 22 },
            ["11", "22", "11"].into_iter(),
            true,
        )
        .unwrap();
        assert_eq!(plan.len(), 2);
        assert!(matches!(plan[0].1, Target::Display { id: 22 }));
        assert!(matches!(plan[1].1, Target::Display { id: 11 }));
        let nested = screen_plan(Target::Studio, ["11", "11"].into_iter(), true).unwrap();
        assert_eq!(nested.len(), 1);
        assert_eq!(nested[0].0.as_deref(), Some("11"));
        let audio = screen_plan(Target::Studio, std::iter::empty(), true).unwrap();
        assert!(matches!(audio.as_slice(), [(None, Target::Studio)]));
        let window = screen_plan(
            Target::Window { id: 7, pid: 42 },
            ["11", ""].into_iter(),
            false,
        )
        .unwrap();
        assert!(matches!(window[0].1, Target::Window { .. }));
        assert_eq!(window.len(), 2);
    }

    #[test]
    fn screen_routes_reject_missing_or_ambiguous_devices() {
        for key in ["", "0", "012", "4294967296", "missing"] {
            assert!(screen_plan(Target::Studio, [key].into_iter(), false).is_err());
        }
        assert!(screen_plan(Target::Display { id: 22 }, ["11"].into_iter(), false).is_err());
    }

    #[test]
    fn converts_secondary_display_coordinates_and_rejects_spanning_windows() {
        let screen = CGRect::new(-1440., 200., 1440., 900.);
        let crop = display_crop(screen, CGRect::new(-1400., 220., 640., 360.)).unwrap();
        assert_eq!((crop.origin.x, crop.origin.y), (40., 20.));
        assert!(display_crop(screen, CGRect::new(-100., 210., 640., 360.)).is_none());
        assert!(display_crop(screen, CGRect::new(-1400., 190., 640., 360.)).is_none());
    }

    #[test]
    fn fits_landscape_and_portrait_without_upscaling() {
        assert_eq!(dimensions(3840, 2160, 3840), (3840, 2160));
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

#[cfg(test)]
#[path = "LiveInputLoad.rs"]
mod live_input_load;
