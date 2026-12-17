use apple_cf::{
    cm::{CMClock, CMSampleBuffer, CMTime},
    cv::{CVPixelBuffer, CVPixelBufferLockFlags},
    iosurface::IOSurface,
};
use avassetwriter::{AVWriterError, FileType, InputId, Writer};
use screencapturekit::{cm::CMSampleBufferExt, prelude::*};
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use studio_engine::audio::{BLOCK, Mixer, RATE};
use videotoolbox::prelude::{Codec, CompressionSession, FrameProperties, HardwareAcceleration};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const FPS: i32 = 60;
const DELAY: i64 = 6;
const TICKS: i64 = BLOCK as i64;

#[derive(Clone, Copy)]
pub struct Inputs {
    pub system: Option<f32>,
    pub mic: Option<f32>,
    pub sync_test: bool,
}

struct Audio(CMSampleBuffer, f32);
struct SoundHandler {
    tx: mpsc::SyncSender<Audio>,
    gain: f32,
    drops: Arc<AtomicU64>,
}
impl SCStreamOutputTrait for SoundHandler {
    fn did_output_sample_buffer(&self, sample: CMSampleBuffer, _: SCStreamOutputType) {
        if self.tx.try_send(Audio(sample, self.gain)).is_err() {
            self.drops.fetch_add(1, Ordering::Relaxed);
        }
    }
}

pub struct VideoHandler {
    tx: mpsc::SyncSender<CMSampleBuffer>,
    drops: Arc<AtomicU64>,
}
impl VideoHandler {
    pub fn send(&self, sample: CMSampleBuffer) {
        if self.tx.try_send(sample).is_err() {
            self.drops.fetch_add(1, Ordering::Relaxed);
        }
    }
}

pub struct Recording {
    stop: Arc<AtomicBool>,
    cutoff: Arc<AtomicI64>,
    worker: Option<thread::JoinHandle<std::result::Result<PathBuf, String>>>,
}

impl Drop for Recording {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
    }
}

impl Recording {
    pub fn create(
        stream: &mut SCStream,
        path: PathBuf,
        size: (u32, u32),
        inputs: Inputs,
        errors: mpsc::Sender<String>,
    ) -> Result<(Self, VideoHandler)> {
        if path.try_exists()? {
            return Err("Recording already exists".into());
        }
        let cutoff = Arc::new(AtomicI64::new(i64::MAX));
        let (video, frames) = mpsc::sync_channel(5);
        let (audio, sound) = mpsc::sync_channel(64);
        let drops = Arc::<AtomicU64>::default();
        let audio_drops = Arc::<AtomicU64>::default();
        for (gain, kind) in [
            (inputs.system, SCStreamOutputType::Audio),
            (inputs.mic, SCStreamOutputType::Microphone),
        ] {
            if let Some(gain) = gain {
                stream.add_output_handler(
                    SoundHandler {
                        tx: audio.clone(),
                        gain,
                        drops: audio_drops.clone(),
                    },
                    kind,
                )?;
            }
        }
        let stop = Arc::<AtomicBool>::default();
        let recorder = Recorder {
            frames,
            sound,
            stop: stop.clone(),
            cutoff: cutoff.clone(),
            drops: drops.clone(),
            inputs,
            audio_drops,
        };
        let (ready, wait) = mpsc::channel();
        let worker = thread::Builder::new()
            .name("StudioRecorder".into())
            .spawn(move || {
                recorder.run(path, size, ready).map_err(|e| {
                    let text = e.to_string();
                    let _ = errors.send(text.clone());
                    text
                })
            })?;
        if wait.recv().is_err() {
            worker
                .join()
                .map_err(|_| "Recorder initialization failed")??;
            return Err("Recorder unavailable".into());
        }
        Ok((
            Self {
                stop,
                cutoff,
                worker: Some(worker),
            },
            VideoHandler { tx: video, drops },
        ))
    }
    pub fn mark_end(&self) {
        if let Ok(end) = ticks(CMClock::host_time_clock().time()) {
            self.cutoff.store(end, Ordering::Release);
        }
    }

    pub fn finish(mut self) -> Result<PathBuf> {
        self.stop.store(true, Ordering::Release);
        Ok(self
            .worker
            .take()
            .ok_or("Recorder unavailable")?
            .join()
            .map_err(|_| "Recording thread failed")??)
    }
}

fn ticks(time: CMTime) -> Result<i64> {
    if time.timescale <= 0 || !time.is_numeric() {
        return Err("Invalid media timestamp".into());
    }
    Ok(time.convert_scale(RATE as i32).value)
}

fn append(mut write: impl FnMut() -> std::result::Result<(), AVWriterError>) -> Result<()> {
    let start = Instant::now();
    loop {
        match write() {
            Err(AVWriterError::InputNotReady) if start.elapsed() < Duration::from_secs(2) => {
                thread::sleep(Duration::from_millis(1))
            }
            other => return Ok(other?),
        }
    }
}

struct Recorder {
    frames: mpsc::Receiver<CMSampleBuffer>,
    sound: mpsc::Receiver<Audio>,
    stop: Arc<AtomicBool>,
    cutoff: Arc<AtomicI64>,
    drops: Arc<AtomicU64>,
    inputs: Inputs,
    audio_drops: Arc<AtomicU64>,
}

struct Output {
    encoder: CompressionSession,
    writer: Writer,
    video: InputId,
    audio: Option<InputId>,
    mixer: Mixer,
    next: i64,
    sound_blocks: i64,
    repeated: i64,
    flashed: bool,
    sync_test: bool,
}

impl Output {
    fn sound_until(&mut self, end: i64) -> Result<()> {
        if let Some(track) = self.audio {
            while self.sound_blocks < end {
                let mut pcm = [0; BLOCK * 4];
                let pts = CMTime::new(self.mixer.render(&mut pcm), RATE as i32);
                append(|| self.writer.append_audio_pcm(track, &pcm, BLOCK, pts))?;
                self.sound_blocks += 1;
            }
        }
        Ok(())
    }

    fn emit(&mut self, buffer: &CVPixelBuffer) -> Result<()> {
        let pts = CMTime::new(self.next, FPS);
        let surface = buffer.io_surface().ok_or("Missing video surface")?;
        let encoded = self.encoder.encode_with_properties(
            &surface,
            pts,
            FrameProperties::new().with_force_key_frame(self.next == 0),
        )?;
        let sample = encoded.cm_sample_buffer().ok_or("Missing H.264 sample")?;
        append(|| self.writer.append_sample(self.video, sample))?;
        self.next += 1;
        self.sound_until(self.next - DELAY)
    }

    fn hold_until(&mut self, buffer: &CVPixelBuffer, end: i64) -> Result<()> {
        if end - self.next > FPS as i64 * 2 {
            return Err("Video clock discontinuity".into());
        }
        while self.next < end {
            self.emit(buffer)?;
            self.repeated += 1;
        }
        Ok(())
    }

    fn test_pulse(&mut self, buffer: &CVPixelBuffer, pts: i64) -> Result<()> {
        if !self.sync_test {
            return Ok(());
        }
        let lock = buffer
            .lock(CVPixelBufferLockFlags::READ_ONLY)
            .map_err(|_| "Test marker unreadable")?;
        // SAFETY: this test-only read stays within the lifetime of the locked BGRA buffer.
        let bytes = unsafe { lock.as_slice() }.ok_or("Marker data missing")?;
        let pos = lock.bytes_per_row() * (lock.height() / 20) + lock.width() / 2 * 4;
        let white = bytes
            .get(pos..pos + 3)
            .is_some_and(|p| p.iter().all(|v| *v > 230));
        if white && !self.flashed {
            let mut tone = [[0.; 2]; 2400];
            for (i, pair) in tone.iter_mut().enumerate() {
                *pair = [0.12 * (i as f32 * std::f32::consts::TAU / 48.).sin(); 2];
            }
            self.mixer.mix(pts, 48000, 1., &tone);
        }
        self.flashed = white;
        Ok(())
    }
}

// Prefer the next vacant slot when a capture arrives slightly late.
// Limit correction to 14 ms and always round against the original epoch.
fn frame_index(delta: i64, next: i64) -> i64 {
    let nearest = (delta + TICKS / 2).div_euclid(TICKS);
    if nearest == next + 1 && delta - next * TICKS <= 14 * RATE as i64 / 1000 {
        next
    } else {
        nearest
    }
}

impl Recorder {
    fn run(self, path: PathBuf, (w, h): (u32, u32), ready: mpsc::Sender<()>) -> Result<PathBuf> {
        let writer = Writer::create(&path, FileType::Mp4)?;
        let make_encoder = |mode| {
            CompressionSession::builder(w as i32, h as i32, Codec::H264)
                .with_hardware_acceleration(mode)
                .with_real_time(true)
                .with_allow_frame_reordering(false)
                .with_average_bit_rate(12_000_000)
                .with_expected_frame_rate(FPS.into())
                .with_max_keyframe_interval(FPS * 2)
                .build()
        };
        let encoder = match make_encoder(HardwareAcceleration::Required) {
            Ok(enc) => {
                println!("VideoToolbox hardware session");
                enc
            }
            Err(_) => make_encoder(HardwareAcceleration::Preferred)?,
        };
        // Warm up VideoToolbox before the stream starts. Only the format enters the writer.
        let surface = IOSurface::create(w as usize, h as usize, u32::from_be_bytes(*b"BGRA"), 4)
            .ok_or("Cannot allocate warmup surface")?;
        let warm = encoder.encode(&surface, CMTime::new(-1, FPS))?;
        let video = writer
            .add_video_input_from_sample(warm.cm_sample_buffer().ok_or("Missing H.264 format")?)?;
        drop(warm);
        drop(surface);
        let audio =
            if self.inputs.system.is_some() || self.inputs.mic.is_some() || self.inputs.sync_test {
                Some(writer.add_audio_input_pcm(RATE as f64, 2, 16)?)
            } else {
                None
            };
        writer.start_session(CMTime::new(0, FPS))?;
        ready.send(())?;
        let mut out = Output {
            encoder,
            writer,
            video,
            audio,
            mixer: Mixer::default(),
            next: 0,
            sound_blocks: 0,
            repeated: 0,
            flashed: false,
            sync_test: self.inputs.sync_test,
        };
        let mut previous = None;
        let mut base = None;
        let clock = CMClock::host_time_clock();
        let mut received = 0u64;
        let mut max_delay = 0;
        let mut scratch = Vec::with_capacity(4096);
        loop {
            let stopping = self.stop.load(Ordering::Acquire);
            let sample = self.frames.recv_timeout(Duration::from_millis(18));
            let idle = sample.is_err();
            if let Ok(sample) = sample {
                let Some(buffer) = sample.pixel_buffer() else {
                    continue;
                };
                let time = ticks(sample.presentation_timestamp())?;
                if time >= self.cutoff.load(Ordering::Acquire) {
                    continue;
                }
                let epoch = *base.get_or_insert(time);
                max_delay = max_delay.max(ticks(clock.time())? - time);
                let delta = time - epoch;
                let index = frame_index(delta, out.next);
                received += 1;
                if index >= out.next {
                    if let Some(ref last) = previous {
                        out.hold_until(last, index)?;
                    }
                    out.test_pulse(&buffer, delta)?;
                    out.emit(&buffer)?;
                    previous = Some(buffer);
                }
            } else if stopping {
                break;
            }
            if let Some(epoch) = base {
                for packet in self.sound.try_iter().take(64) {
                    mix_packet(&mut out.mixer, packet, epoch, &mut scratch)?;
                }
                if idle && let Some(ref last) = previous {
                    let wall =
                        ticks(clock.time())?.min(self.cutoff.load(Ordering::Acquire)) - epoch;
                    out.hold_until(last, wall.div_euclid(TICKS) - 3)?;
                }
            }
        }
        let epoch = base.ok_or("Recording stopped before the first video frame")?;
        for packet in self.sound.try_iter() {
            mix_packet(&mut out.mixer, packet, epoch, &mut scratch)?
        }
        if let Some(ref last) = previous {
            out.hold_until(
                last,
                (ticks(clock.time())?.min(self.cutoff.load(Ordering::Acquire)) - epoch)
                    .div_euclid(TICKS),
            )?;
        }
        out.sound_until(out.next)?;
        out.writer.end_session(CMTime::new(out.next, FPS))?;
        out.writer.finish()?;
        if path.metadata()?.len() == 0 {
            return Err("Recording is empty".into());
        }
        println!(
            "Recorder: max_latency_ticks={max_delay} samples={received} output={} repeats={} video_drops={} audio_drops={} audio_blocks={} late={} early={} peak={:.3}",
            out.next,
            out.repeated,
            self.drops.load(Ordering::Relaxed),
            self.audio_drops.load(Ordering::Relaxed),
            out.sound_blocks,
            out.mixer.late,
            out.mixer.early,
            out.mixer.peak
        );
        Ok(path)
    }
}

fn mix_packet(
    mixer: &mut Mixer,
    Audio(sample, gain): Audio,
    base: i64,
    scratch: &mut Vec<[f32; 2]>,
) -> Result<()> {
    let desc = sample.format_description().ok_or("Missing audio format")?;
    let channels = desc.audio_channel_count().ok_or("Missing channel count")? as usize;
    let rate = desc
        .audio_sample_rate()
        .ok_or("Missing audio sample rate")?
        .round() as u32;
    if !(1..=2).contains(&channels)
        || !(8000..=192000).contains(&rate)
        || !desc.is_pcm()
        || !desc.audio_is_float()
        || desc.audio_bits_per_channel() != Some(32)
        || desc.audio_is_big_endian()
    {
        return Err("Expected mono or stereo little-endian float32 PCM".into());
    }
    let list = sample
        .audio_buffer_list()
        .map_err(|_| "Audio packet unavailable")?;
    let first = list.get(0).ok_or("Missing PCM channel")?.data();
    let second = list.get(1).map(|p| p.data());
    let frames = usize::try_from(sample.num_samples())?;
    decode_float_pcm(channels, frames, first, second, scratch)?;
    mixer.mix(
        ticks(sample.presentation_timestamp())? - base,
        rate,
        gain,
        scratch,
    );
    Ok(())
}

fn decode_float_pcm(
    channels: usize,
    frames: usize,
    first: &[u8],
    second: Option<&[u8]>,
    scratch: &mut Vec<[f32; 2]>,
) -> Result<()> {
    if !(1..=2).contains(&channels)
        || frames > RATE
        || frames * 4 > first.len()
        || (channels == 2 && second.map_or(first.len() < frames * 8, |p| p.len() < frames * 4))
    {
        return Err("Malformed PCM packet".into());
    }
    let read = |bytes: &[u8], i: usize| f32::from_le_bytes(bytes.as_chunks::<4>().0[i]);
    scratch.clear();
    for i in 0..frames {
        scratch.push(match (channels, second) {
            (1, _) => [read(first, i); 2],
            (_, Some(right)) => [read(first, i), read(right, i)],
            _ => [read(first, i * 2), read(first, i * 2 + 1)],
        })
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn corrects_small_jitter_without_skipping_real_gaps() {
        assert_eq!(frame_index(0, 0), 0);
        assert_eq!(frame_index(200, 1), 0);
        assert_eq!(frame_index(1450, 1), 1);
        assert_eq!(frame_index(1600, 1), 2);
        assert_eq!(frame_index(48000 * 3600, 1), 60 * 3600);
    }

    #[test]
    fn converts_mono_planar_and_interleaved_packets() {
        let mut scratch = Vec::new();
        let data = [0.25f32, -0.5, 0.75, -1.].map(f32::to_le_bytes);
        let bytes = data.as_flattened();
        decode_float_pcm(1, 2, &bytes[..8], None, &mut scratch).unwrap();
        assert_eq!(scratch, [[0.25; 2], [-0.5; 2]]);
        decode_float_pcm(2, 2, &bytes[..8], Some(&bytes[8..]), &mut scratch).unwrap();
        assert_eq!(scratch, [[0.25, 0.75], [-0.5, -1.]]);
        decode_float_pcm(2, 2, bytes, None, &mut scratch).unwrap();
        assert_eq!(scratch, [[0.25, -0.5], [0.75, -1.]]);
        assert!(decode_float_pcm(2, 2, &bytes[..8], None, &mut scratch).is_err());
        assert!(decode_float_pcm(2, 2, bytes, Some(&bytes[..4]), &mut scratch).is_err());
    }
}
