use crate::FrameTime;
use crate::timings::Stage;
use studio_engine::{
    filters::{Chain, Settings},
    publish::Status,
};
type Filters = Arc<std::sync::Mutex<[Settings; 2]>>;
use crate::movie_audio::{Change, Playback};
use apple_cf::{
    cm::{CMClock, CMSampleBuffer, CMTime},
    cv::{CVPixelBuffer, CVPixelBufferLockFlags},
    iosurface::IOSurface,
};
use avassetwriter::{AVWriterError, FileType, InputId, Writer};
use screencapturekit::prelude::*;
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicI64, AtomicU8, AtomicU32, AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use studio_engine::audio::{BLOCK, InputClock, Mixer, RATE, levels};
use studio_engine::stream::Stream;
use videotoolbox::prelude::{Codec, CompressionSession, FrameProperties, HardwareAcceleration};

pub(crate) type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
#[cfg(test)]
const FPS: i32 = 60;
use crate::video_profile::{Rate, VideoProfile, blocks, frames, samples};
// Wait 250 ms for late system packets without shifting their presentation times.
const DELAY: i64 = 15;
// Keep each video queue within one 250 ms audio lookahead. Raw ScreenCaptureKit
// callbacks retain system-owned surfaces, so their smaller limit stays unchanged.
pub(crate) const STUDIO_QUEUE: usize = DELAY as usize;
// Keep file-only catch-up inside the existing audio lookahead.
pub(crate) const MOVIE_WINDOW: i64 = DELAY;
const TICKS: i64 = BLOCK as i64;

#[derive(Clone, Default)]
pub struct Inputs {
    pub trace_errors: bool,
    pub profile: VideoProfile,
    pub recording_kbps: Option<u32>,
    pub broadcast: Option<studio_engine::publish::Options>,
    pub filters: [Settings; 2],
    pub port: Option<u16>,
    pub studio: bool,
    pub movies: Vec<(String, f32)>,
    pub title: Option<Arc<[u8]>>,
    pub delays: [u32; 2],
    pub system: Option<f32>,
    pub mic: Option<f32>,
    pub mic_device: Option<String>,
    pub sync_test: bool,
}

#[derive(Default)]
pub struct Channel {
    gain: AtomicU32,
    delay: AtomicU32,
    meter: AtomicU64,
    disconnected: AtomicBool,
}
impl Channel {
    fn set(&self, gain: f32, delay: u32) {
        self.gain
            .store(gain.clamp(0., 2.).to_bits(), Ordering::Relaxed);
        self.delay.store(delay.min(2000), Ordering::Relaxed);
    }
    fn measure(&self, samples: &[[f32; 2]], gain: f32) {
        let [peak, rms] = levels(samples, gain);
        let pair = (u64::from(peak.to_bits()) << 32) | u64::from(rms.to_bits());
        let pair = if pair == 0 {
            u64::from((-0.0f32).to_bits())
        } else {
            pair
        };
        self.meter
            .try_update(Ordering::Relaxed, Ordering::Relaxed, |prev| {
                (prev == 0 || peak > f32::from_bits((prev >> 32) as u32)).then_some(pair)
            })
            .ok();
    }
    fn read(&self) -> [f32; 2] {
        let pair = self.meter.swap(0, Ordering::Relaxed);
        if pair == 0 || self.disconnected.load(Ordering::Acquire) {
            [-100.; 2]
        } else {
            [
                f32::from_bits((pair >> 32) as u32),
                f32::from_bits(pair as u32),
            ]
        }
    }
}
#[path = "Microphone.rs"]
mod microphone;
use microphone::Microphone;

struct Audio(CMSampleBuffer, usize);
struct Bus {
    filters: Filters,
    chains: [Chain; 2],
    channels: Arc<[Channel; 2]>,
    clocks: [InputClock; 2],
}

struct SoundHandler {
    video_started: Option<Arc<AtomicBool>>,
    tx: mpsc::SyncSender<Audio>,
    index: usize,
    drops: Arc<AtomicU64>,
}
impl SCStreamOutputTrait for SoundHandler {
    fn did_output_sample_buffer(&self, sample: CMSampleBuffer, _: SCStreamOutputType) {
        // The microphone starts before encoder and scene warmup. Pre-roll has
        // no place on the output timeline and can fill the shared audio queue.
        if self
            .video_started
            .as_ref()
            .is_some_and(|started| !started.load(Ordering::Acquire))
        {
            return;
        }
        if self.tx.try_send(Audio(sample, self.index)).is_err() {
            self.drops.fetch_add(1, Ordering::Relaxed);
        }
    }
}

// Reduce only the preview workload for one second after missed deadlines.
// The scene and both outputs retain the selected frame rate.
#[derive(Default)]
pub struct PreviewBudget {
    severe: AtomicU32,
    frames: AtomicU32,
    last: AtomicI64,
    skipped: AtomicU64,
}
impl PreviewBudget {
    fn pressure(&self) {
        self.frames.store(60, Ordering::Relaxed);
    }
    fn observe(&self, recorder_delay: i64, network_frames: usize) {
        if recorder_delay > 6 * TICKS || network_frames > 6 {
            self.overloaded();
        } else if recorder_delay > 3 * TICKS || network_frames > 3 {
            self.pressure();
        }
    }
    fn overloaded(&self) {
        self.pressure();
        self.severe.store(30, Ordering::Relaxed);
    }
    pub fn allow(&self, now: i64) -> bool {
        let interval = if self.severe.load(Ordering::Relaxed) > 0 {
            4
        } else {
            2
        };
        if self.frames.load(Ordering::Relaxed) > 0
            && now - self.last.load(Ordering::Relaxed) < TICKS * interval - 96
        {
            self.skipped.fetch_add(1, Ordering::Relaxed);
            return false;
        }
        self.last.store(now, Ordering::Relaxed);
        true
    }
    fn tick(&self) {
        let _ = self
            .severe
            .try_update(Ordering::Relaxed, Ordering::Relaxed, |v| v.checked_sub(1));
        let _ = self
            .frames
            .try_update(Ordering::Relaxed, Ordering::Relaxed, |v| v.checked_sub(1));
    }
}

type QueuedVideo = (CVPixelBuffer, CMTime, Instant, bool);
const CONVERTED: usize = 2;
#[derive(Clone)]
pub struct VideoHandler {
    video_started: Arc<AtomicBool>,
    budget: Arc<PreviewBudget>,
    pub changes: mpsc::Sender<(CMTime, Change)>,
    tx: mpsc::SyncSender<QueuedVideo>,
    drops: Arc<AtomicU64>,
}
impl VideoHandler {
    pub fn limit_preview(&self) {
        self.budget.pressure();
    }
    pub fn send(&self, buffer: CVPixelBuffer, pts: CMTime) {
        self.send_rendered(buffer, pts, false);
    }

    pub fn send_rendered(&self, buffer: CVPixelBuffer, pts: CMTime, replayable: bool) {
        self.video_started.store(true, Ordering::Release);
        self.budget.tick();
        let start = Instant::now();
        let mut frame = (buffer, pts, start, replayable);
        loop {
            match self.tx.try_send(frame) {
                Ok(()) | Err(mpsc::TrySendError::Disconnected(_)) => return,
                Err(mpsc::TrySendError::Full(value)) => frame = value,
            }
            self.budget.overloaded();
            // File timelines can burst after a decoder stall. Give the writer
            // up to three ticks to catch up, never wait on live capture callbacks.
            if !replayable || start.elapsed() >= Duration::from_millis(50) {
                Stage::Overflow.count();
                self.drops.fetch_add(1, Ordering::Relaxed);
                return;
            }
            thread::sleep(Duration::from_millis(1));
        }
    }
}

#[path = "OutputControl.rs"]
pub mod control;
pub struct Recording {
    pub budget: Arc<PreviewBudget>,
    pub commands: mpsc::Sender<control::Request>,
    pub network: Arc<Status>,
    pub filters: Filters,
    pub stream_failed: Arc<AtomicBool>,
    pub listening: Arc<AtomicU8>,
    pub monitor: mpsc::Receiver<(u8, [u8; BLOCK * 4])>,

    channels: Arc<[Channel; 2]>,
    enabled: [bool; 2],
    microphone: Option<Microphone>,
    stop: Arc<AtomicBool>,
    cutoff: Arc<AtomicI64>,
    worker: Option<thread::JoinHandle<std::result::Result<Option<PathBuf>, String>>>,
}

impl Drop for Recording {
    fn drop(&mut self) {
        drop(self.microphone.take());
        self.stop.store(true, Ordering::Release);
    }
}

impl Recording {
    pub fn create(
        stream: Option<&mut SCStream>,
        path: Option<PathBuf>,
        size: (u32, u32),
        inputs: Inputs,
        errors: mpsc::Sender<String>,
    ) -> Result<(Self, VideoHandler)> {
        if let Some(path) = &path
            && path.try_exists()?
        {
            return Err("Recording already exists".into());
        }
        let cutoff = Arc::new(AtomicI64::new(i64::MAX));
        let color = if inputs.studio
            && inputs.port.is_none()
            && inputs.title.is_none()
            && !inputs.sync_test
        {
            SharedColor::new(size)
        } else {
            None
        };
        // Count the image being converted against the same 15-frame budget.
        let capacity = if color.is_some() {
            STUDIO_QUEUE - CONVERTED - 1
        } else if inputs.studio {
            STUDIO_QUEUE
        } else {
            7
        };
        let (video, frames) = mpsc::sync_channel(capacity);
        let (audio, sound) = mpsc::sync_channel(64);
        let drops = Arc::<AtomicU64>::default();
        let audio_drops = Arc::<AtomicU64>::default();
        let channels = Arc::<[Channel; 2]>::default();
        let video_started = Arc::<AtomicBool>::default();
        let handler = |index| SoundHandler {
            video_started: (index == 1).then(|| video_started.clone()),
            tx: audio.clone(),
            index,
            drops: audio_drops.clone(),
        };
        if let Some(gain) = inputs.system {
            channels[0].set(gain, inputs.delays[0]);
            stream
                .ok_or("Missing audio stream")?
                .add_output_handler(handler(0), SCStreamOutputType::Audio)?;
        }
        let microphone = if let Some(gain) = inputs.mic {
            channels[1].set(gain, inputs.delays[1]);
            Some(Microphone::start(
                inputs.mic_device.as_deref(),
                handler(1),
                channels.clone(),
            )?)
        } else {
            None
        };
        let stop = Arc::<AtomicBool>::default();
        let (changes, events) = mpsc::channel();
        let (speaker, monitor) = mpsc::sync_channel(6);
        let listening = Arc::<AtomicU8>::default();
        let stream_failed = Arc::<AtomicBool>::default();
        let network = Arc::<Status>::default();
        let filters = Arc::new(std::sync::Mutex::new(inputs.filters));
        let (commands, requests) = mpsc::channel();
        let budget = Arc::<PreviewBudget>::default();
        let recorder = Recorder {
            budget: budget.clone(),
            requests,
            network: network.clone(),
            events,
            speaker,
            listening: listening.clone(),
            stream_failed: stream_failed.clone(),
            bus: Bus {
                filters: filters.clone(),
                chains: Default::default(),
                channels: channels.clone(),
                clocks: Default::default(),
            },
            frames,
            color,
            sound,
            stop: stop.clone(),
            cutoff: cutoff.clone(),
            drops: drops.clone(),
            inputs: inputs.clone(),
            audio_drops,
        };
        let (ready, wait) = mpsc::channel();
        let trace_errors = inputs.trace_errors;
        let worker = thread::Builder::new()
            .name("StudioRecorder".into())
            .spawn(move || {
                media_priority();
                let _activity = OutputActivity::begin();
                recorder.run(path, size, ready).map_err(|e| {
                    let text = e.to_string();
                    if trace_errors {
                        eprintln!("Recorder failed: {text}");
                    }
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
                budget: budget.clone(),
                commands,
                channels,
                network,
                filters,
                monitor,
                listening,
                stream_failed,
                microphone,
                enabled: [inputs.system.is_some(), inputs.mic.is_some()],
                stop,
                cutoff,
                worker: Some(worker),
            },
            VideoHandler {
                video_started,
                budget,
                tx: video,
                drops,
                changes,
            },
        ))
    }
    pub fn adjust(&self, index: usize, gain: f32, delay: u32) -> std::result::Result<(), String> {
        if self.enabled.get(index) != Some(&true) {
            return Err("Enable the input before starting a recording".into());
        }
        self.channels[index].set(gain, delay);
        Ok(())
    }
    pub fn microphone_disconnected(&self) -> bool {
        self.channels[1].disconnected.load(Ordering::Acquire)
    }
    pub fn meters(&self) -> [[f32; 2]; 2] {
        self.channels.each_ref().map(Channel::read)
    }
    pub fn mark_end(&self) {
        if let Ok(end) = ticks(CMClock::host_time_clock().time()) {
            self.cutoff.store(end, Ordering::Release);
        }
    }

    pub fn finish(mut self) -> Result<Option<PathBuf>> {
        drop(self.microphone.take());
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
    budget: Arc<PreviewBudget>,
    requests: mpsc::Receiver<control::Request>,
    network: Arc<Status>,
    events: mpsc::Receiver<(CMTime, Change)>,
    speaker: mpsc::SyncSender<(u8, [u8; BLOCK * 4])>,
    listening: Arc<AtomicU8>,
    stream_failed: Arc<AtomicBool>,

    bus: Bus,
    frames: mpsc::Receiver<QueuedVideo>,
    color: Option<SharedColor>,
    sound: mpsc::Receiver<Audio>,
    stop: Arc<AtomicBool>,
    cutoff: Arc<AtomicI64>,
    drops: Arc<AtomicU64>,
    inputs: Inputs,
    audio_drops: Arc<AtomicU64>,
}

// Both independent H.264 sessions can read one immutable NV12 image.
pub(crate) struct SharedColor {
    transfer: videotoolbox::PixelTransferSession,
    pool: apple_cf::cv::CVPixelBufferPool,
}
impl SharedColor {
    fn new((width, height): (u32, u32)) -> Option<Self> {
        let transfer = videotoolbox::PixelTransferSession::new().ok()?;
        let _ = transfer.set_real_time(true);
        let pool = apple_cf::cv::CVPixelBufferPool::create(
            width as usize,
            height as usize,
            u32::from_be_bytes(*b"420v"),
            STUDIO_QUEUE + 2,
        )
        .ok()?;
        Some(Self { transfer, pool })
    }
    // Prefer the hardware encoder's surface layout, but only when both
    // sessions can still consume an IOSurface-backed 420v frame.
    fn prefer_pool(&mut self, encoder: &CompressionSession, size: (u32, u32)) -> bool {
        let Some(pool) = encoder.pixel_buffer_pool() else {
            return false;
        };
        // SAFETY: pool retains its native reference for this entire call.
        let Ok(Some(pool)) = (unsafe {
            apple_cf::cv::CVPixelBufferPool::from_raw_borrowed_with_max_buffers(
                pool.as_ptr(),
                STUDIO_QUEUE + 2,
            )
        }) else {
            return false;
        };
        let Ok(test) = pool.create_pixel_buffer() else {
            return false;
        };
        if test.pixel_format() != u32::from_be_bytes(*b"420v")
            || test.io_surface().is_none()
            || (test.width(), test.height()) != (size.0 as usize, size.1 as usize)
        {
            return false;
        }
        self.pool = pool;
        true
    }
    // Convert the next frame while both hardware sessions consume the previous
    // one. Only this worker can block on the converted queue, never capture.
    fn start(
        self,
        source: mpsc::Receiver<QueuedVideo>,
        stop: Arc<AtomicBool>,
    ) -> Result<mpsc::Receiver<QueuedVideo>> {
        let (tx, rx) = mpsc::sync_channel(CONVERTED);
        thread::Builder::new()
            .name("StudioColor".into())
            .spawn(move || {
                media_priority();
                loop {
                    match source.recv_timeout(Duration::from_millis(18)) {
                        Ok((frame, pts, queued, replayable)) => {
                            Stage::ColorQueue.from(queued);
                            let pixel = Stage::Convert
                                .measure(|| self.convert(&frame))
                                .unwrap_or(frame);
                            if tx.send((pixel, pts, queued, replayable)).is_err() {
                                break;
                            }
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) if !stop.load(Ordering::Acquire) => {
                            continue;
                        }
                        Err(_) => break,
                    }
                }
            })?;
        Ok(rx)
    }
    pub(crate) fn convert(&self, input: &CVPixelBuffer) -> Option<CVPixelBuffer> {
        let output = self.pool.create_pixel_buffer().ok()?;
        self.transfer.transfer(input, &output).ok()?;
        Some(output)
    }
}

struct Output {
    fps: Rate,
    nv12: bool,
    profile: VideoProfile,
    broadcast: Option<crate::network_output::Broadcast>,
    playback: Playback,
    pending: std::collections::VecDeque<(i64, Change)>,
    speaker: mpsc::SyncSender<(u8, [u8; BLOCK * 4])>,
    listening: Arc<AtomicU8>,
    stream: Option<Stream>,
    composite: Option<crate::compositor::Composite>,
    test_channel: Arc<[Channel; 2]>,
    file: Option<control::FileOutput>,
    switches: control::Switches,
    audio: bool,
    mixer: Mixer,
    monitor_mix: studio_engine::audio::MonitorMix,
    next: i64,
    sound_blocks: i64,
    repeated: i64,
    held_slots: i64,
    flashed: bool,
    sync_test: bool,
}

impl Output {
    fn sound_until(&mut self, end: i64) -> Result<()> {
        if self.audio {
            while self.sound_blocks < end {
                let position = self.sound_blocks * TICKS;
                objc2::rc::autoreleasepool(|_| -> std::result::Result<(), String> {
                    while self
                        .pending
                        .front()
                        .is_some_and(|(at, _)| *at <= position + TICKS / 2)
                    {
                        if let Some((_, change)) = self.pending.pop_front() {
                            self.playback.change(change)?;
                        }
                    }
                    self.playback.render(&mut self.mixer, position)
                })?;
                let mut pcm = [0; BLOCK * 4];
                let pts = CMTime::new(self.mixer.render(&mut pcm), RATE as i32);
                self.write_audio(&pcm, pts)?;
                let route = self.listening.load(Ordering::Acquire);
                self.monitor_mix.select(route & 3, position);
                if route != 0 {
                    let mut headphones = pcm;
                    if route != 4 {
                        self.monitor_mix.render(&mut headphones);
                    }
                    let _ = self.speaker.try_send((route, headphones));
                }
                if let Some(stream) = &self.stream {
                    stream.send(b'A', position, &pcm);
                }
                if let Some(b) = &mut self.broadcast
                    && b.audio.push(&pcm, &b.publisher).is_err()
                {
                    b.publisher.status.fail();
                    self.broadcast = None;
                }
                self.sound_blocks += 1;
                self.drain_file();
            }
        }
        Ok(())
    }

    fn emit(&mut self, buffer: &CVPixelBuffer) -> Result<()> {
        let pts = self.fps.time(self.next);
        // The stream worker stays ready for file stop. Only share immutable
        // encoded samples when both fixed profiles and AVC headers agree.
        let mut shared_stream = None;
        if let Some(b) = &mut self.broadcast {
            if self.nv12
                && self.profile.stream_size() == self.profile.file_size()
                && self.file.as_ref().is_some_and(|f| {
                    f.closing.is_none() && b.matches_file(f.kbps, f.config.as_ref())
                })
            {
                shared_stream = Some(b);
            } else {
                b.submit(buffer, self.next);
            }
        }
        if let Some(file) = &self.file
            && file.closing.is_none()
        {
            let scaled;
            let buffer = if let Some(scaler) = &file.scaler {
                scaled = scaler.convert(buffer).ok_or("Recording scale failed")?;
                &scaled
            } else {
                buffer
            };
            if self.stream.is_none() {
                let buffer = if let Some(c) = &mut self.composite {
                    let source = buffer.io_surface().ok_or("Missing video surface")?;
                    Stage::Render.measure(|| c.render(&source))?;
                    c.pixel()
                } else {
                    buffer
                };
                // SAFETY: buffer stays live for the retain and the renderer never mutates published frames.
                let input = unsafe { CVPixelBuffer::from_raw_borrowed(buffer.as_ptr()) }
                    .ok_or("Cannot retain recording frame")?;
                let props = FrameProperties::new().with_force_key_frame(
                    shared_stream.as_ref().is_some_and(|b| b.shared_key())
                        || file.start == self.next,
                );
                // Pass the native sample straight to AVAssetWriter without copying the AVCC payload.
                let sample = Stage::FileEncode.measure(|| {
                    futures_executor::block_on(file.encoder.encode_frame_async(
                        input,
                        pts,
                        CMTime::INVALID,
                        props.to_dictionary(),
                    ))
                })?;
                Stage::FileWrite
                    .measure(|| append(|| file.writer.append_sample(file.video, &sample)))?;
                if let Some(b) = shared_stream {
                    b.submit_shared(sample, self.next);
                }
            } else {
                let surface = buffer.io_surface().ok_or("Missing video surface")?;
                let image = match self.composite.as_mut() {
                    Some(c) => c.render(&surface)?,
                    None => &surface,
                };
                let encoded = Stage::FileEncode.measure(|| {
                    file.encoder.encode_with_properties(
                        image,
                        pts,
                        FrameProperties::new().with_force_key_frame(
                            shared_stream.as_ref().is_some_and(|b| b.shared_key())
                                || file.start == self.next,
                        ),
                    )
                })?;
                let sample = encoded.cm_sample_buffer().ok_or("Missing H.264 sample")?;
                Stage::FileWrite
                    .measure(|| append(|| file.writer.append_sample(file.video, sample)))?;
                if let Some(stream) = &self.stream {
                    stream.send(b'V', samples(self.next, self.fps), &encoded.data);
                }
            }
        }
        self.next += 1;
        Stage::Audio.measure(|| self.sound_until(blocks(self.next, self.fps) - DELAY))
    }

    fn hold_until(&mut self, buffer: &CVPixelBuffer, end: i64, delay: i64) -> Result<()> {
        let gap = end - self.next;
        if gap > self.fps.value().ceil() as i64 * 2 {
            eprintln!("Video clock gap: {gap} frames at {}", self.next);
            // Bound recovery work on bad timestamps or a long system suspension.
            if gap > self.fps.value().ceil() as i64 * 30 {
                return Err("Video clock discontinuity".into());
            }
        }
        // A fresh frame is already waiting. Let its PTS extend the prior image
        // instead of spending scarce encoder time duplicating stale surfaces.
        let opening_file = self
            .file
            .as_ref()
            .is_some_and(|file| file.start == self.next);
        if !opening_file && self.stream.is_none() && !self.sync_test && should_hold(gap, delay) {
            self.held_slots += gap;
            self.next = end;
            return Stage::Audio.measure(|| self.sound_until(blocks(end, self.fps) - DELAY));
        }
        while self.next < end {
            self.emit(buffer)?;
            Stage::Repeat.count();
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
            self.test_channel[0].measure(&tone, 1.);
        }
        self.flashed = white;
        Ok(())
    }
}

fn should_hold(gap: i64, delay: i64) -> bool {
    gap > 0 && delay > 3 * TICKS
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

// App Nap may coalesce frame timers when the preview is covered. Scope the
// activity to the recorder thread so errors and normal stops release it alike.
struct OutputActivity(
    objc2::rc::Retained<objc2::runtime::ProtocolObject<dyn objc2::runtime::NSObjectProtocol>>,
);
impl OutputActivity {
    fn begin() -> Self {
        use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};
        Self(
            NSProcessInfo::processInfo().beginActivityWithOptions_reason(
                NSActivityOptions::UserInitiated,
                &NSString::from_str("StreamStudio live video and audio output"),
            ),
        )
    }
}
impl Drop for OutputActivity {
    fn drop(&mut self) {
        // SAFETY: this is the unique activity token returned by beginActivity above.
        unsafe { objc2_foundation::NSProcessInfo::processInfo().endActivity(&self.0) }
    }
}

// Keep the original user-initiated default. Apply changes only to new
// media workers, never to the WebView, event loop or system audio callbacks.
const MEDIA_QOS: [(&str, u32, i32); 5] = [
    ("High", 0x21, 0),
    ("Above Normal", 0x21, -5),
    ("Normal", 0x19, 0),
    ("Below Normal", 0x11, 0),
    ("Idle", 0x09, 0),
];
static PRIORITY: AtomicU8 = AtomicU8::new(2);
pub fn set_media_priority(name: &str) -> std::result::Result<(), String> {
    let index = MEDIA_QOS
        .iter()
        .position(|entry| entry.0 == name)
        .ok_or("Unknown media priority")?;
    PRIORITY.store(index as u8, Ordering::Relaxed);
    Ok(())
}
#[test]
fn mac_media_priorities_apply_on_worker_threads() {
    unsafe extern "C" {
        fn pthread_get_qos_class_np(
            thread: *mut std::ffi::c_void,
            qos: *mut u32,
            relative: *mut i32,
        ) -> i32;
        fn pthread_self() -> *mut std::ffi::c_void;
    }
    for &(_, class, relative) in &MEDIA_QOS {
        thread::spawn(move || {
            assert_eq!(apply_priority(class, relative), 0);
            let (mut actual, mut offset) = (0, 0);
            // SAFETY: the calling thread is live and both output locations are writable.
            assert_eq!(
                unsafe { pthread_get_qos_class_np(pthread_self(), &mut actual, &mut offset) },
                0
            );
            assert_eq!((actual, offset), (class, relative));
        })
        .join()
        .unwrap();
    }
    assert!(set_media_priority("Realtime").is_err());
}
pub(crate) fn media_priority() {
    let (name, class, relative) = MEDIA_QOS[PRIORITY.load(Ordering::Relaxed) as usize];
    let code = apply_priority(class, relative);
    if code != 0 {
        eprintln!("Cannot set media priority {name}: {code}");
    }
}
fn apply_priority(class: u32, relative: i32) -> i32 {
    unsafe extern "C" {
        fn pthread_set_qos_class_self_np(class: u32, relative: i32) -> i32;
    }
    // SAFETY: SDK QoS constants and valid offsets apply only to this worker.
    unsafe { pthread_set_qos_class_self_np(class, relative) }
}
fn encoder(
    (w, h): (u32, u32),
    kbps: u32,
    key_seconds: u32,
    fps: Rate,
    source: Option<&SharedColor>,
) -> Result<CompressionSession> {
    if !(500..=50000).contains(&kbps) || key_seconds > 10 {
        return Err("Invalid video profile".into());
    }
    let key = if key_seconds == 0 { 2 } else { key_seconds };
    let build = |mode, explicit| {
        let builder = CompressionSession::builder(w as i32, h as i32, Codec::H264)
            .with_hardware_acceleration(mode)
            .with_real_time(true)
            .with_allow_frame_reordering(false)
            .with_average_bit_rate(kbps as i32 * 1000)
            .with_expected_frame_rate(fps.value())
            .with_max_keyframe_interval((fps.value() * f64::from(key)).round() as i32);
        if explicit
            && let Some(attributes) = source.and_then(|color| color.pool.pixel_buffer_attributes())
        {
            builder
                .with_source_pixel_buffer_attributes(attributes)
                .build()
        } else {
            builder.build()
        }
    };
    let (session, mode) = match build(HardwareAcceleration::Required, true).or_else(|e| {
        if source.is_some() {
            build(HardwareAcceleration::Required, false)
        } else {
            Err(e)
        }
    }) {
        Ok(enc) => (enc, "hardware"),
        Err(_) => (build(HardwareAcceleration::Preferred, false)?, "automatic"),
    };
    // With no B frames we can request immediate output instead of having
    // the async adapter flush each outstanding PTS on its first poll.
    if source.is_some() {
        use apple_cf::cf::{CFDictionary, CFNumber, CFString};
        let props = CFDictionary::from_pairs(&[(
            &CFString::new("MaxFrameDelayCount"),
            &CFNumber::from_i64(0),
        )]);
        let immediate = session.set_properties(&props).is_ok();
        println!("VideoToolbox immediate output={immediate}");
    }
    println!("VideoToolbox {mode} {w}x{h} target={kbps} kbps key={key}s");
    Ok(session)
}

impl Recorder {
    fn run(
        mut self,
        path: Option<PathBuf>,
        (w, h): (u32, u32),
        ready: mpsc::Sender<()>,
    ) -> Result<Option<PathBuf>> {
        let mut profile = self.inputs.profile;
        if !self.inputs.studio {
            profile.width = w;
            profile.height = h;
            profile.recording = None;
        }
        let fps = profile.fps;
        let playback = objc2::rc::autoreleasepool(|_| Playback::open(&self.inputs.movies))?;
        let stream = self
            .inputs
            .port
            .map(|port| Stream::connect(port, self.stream_failed.clone()))
            .transpose()?;

        let composite = self
            .inputs
            .title
            .as_deref()
            .map(|pixels| crate::compositor::Composite::new(w as usize, h as usize, pixels))
            .transpose()?;
        let nv12 = self.color.is_some();
        // A stream may be the first sink. Retain its pool before moving
        // the session to the network thread so a later recording can share it.
        let mut native = false;
        let broadcast = if let Some(opts) = self.inputs.broadcast.take() {
            let warm = control::WarmEncoder::new(
                profile.stream_size(),
                opts.bitrate,
                opts.key_seconds,
                nv12,
                profile,
            )?;
            if path.is_none()
                && profile.stream_size() == (w, h)
                && let Some(color) = self.color.as_mut()
            {
                native = color.prefer_pool(&warm.session, (w, h));
            }
            Some(crate::network_output::Broadcast::attach(
                opts,
                self.network.clone(),
                warm,
            )?)
        } else {
            None
        };
        let audio = broadcast.is_some()
            || self.inputs.studio
            || !self.inputs.movies.is_empty()
            || self.inputs.system.is_some()
            || self.inputs.mic.is_some()
            || self.inputs.sync_test;
        let file = path
            .map(|path| {
                control::FileOutput::open(
                    path,
                    control::WarmEncoder::new(
                        profile.file_size(),
                        self.inputs.recording_kbps.unwrap_or(12000),
                        2,
                        nv12,
                        profile,
                    )?,
                    0,
                    audio,
                    stream.as_ref(),
                )
            })
            .transpose()?;
        if let Some(mut color) = self.color.take() {
            if let Some(f) = &file
                && f.scaler.is_none()
            {
                native = color.prefer_pool(&f.encoder, (w, h));
            }
            if crate::timings::enabled() {
                println!("Native encoder pool={native}");
            }
            self.frames = color.start(self.frames, self.stop.clone())?;
        }
        ready.send(())?;
        let mut out = Output {
            fps,
            nv12,
            profile,
            broadcast,
            playback,
            stream,
            pending: Default::default(),
            speaker: self.speaker,
            listening: self.listening,
            composite,
            test_channel: self.bus.channels.clone(),
            file,
            switches: Default::default(),
            audio,
            mixer: Mixer::default(),
            monitor_mix: Default::default(),
            next: 0,
            sound_blocks: 0,
            repeated: 0,
            held_slots: 0,
            flashed: false,
            sync_test: self.inputs.sync_test,
        };
        let mut previous = None;
        let mut spare = None;
        let mut base = None;
        let clock = CMClock::host_time_clock();
        let mut received = 0u64;
        let mut max_delay = 0;
        let mut idle_grace = 6;
        let mut report = Instant::now();
        let mut timing = Instant::now();
        let mut scratch = Vec::with_capacity(4096);
        let result = (|| -> Result<()> {
            loop {
                if timing.elapsed() >= Duration::from_secs(1) {
                    crate::timings::report(out.next);
                    timing = Instant::now();
                }
                out.poll_switch();
                for request in self.requests.try_iter() {
                    out.change(request);
                }
                let stopping = self.stop.load(Ordering::Acquire);
                let sample = self.frames.recv_timeout(Duration::from_millis(18));
                let idle = sample.is_err();
                if let Ok((buffer, pts, queued, replayable)) = sample {
                    idle_grace = if replayable { MOVIE_WINDOW } else { 6 };
                    Stage::Queue.from(queued);
                    let time = ticks(pts)?;
                    if time >= self.cutoff.load(Ordering::Acquire) {
                        continue;
                    }
                    let epoch = *base.get_or_insert(time);
                    for (pts, change) in self.events.try_iter() {
                        out.pending.push_back((ticks(pts)? - epoch, change));
                    }
                    let delay = ticks(clock.time())? - time;
                    max_delay = max_delay.max(delay);
                    self.budget
                        .observe(delay, out.broadcast.as_ref().map_or(0, |b| b.backlog()));
                    if report.elapsed() >= Duration::from_secs(60) {
                        eprintln!(
                            "Output frames={} repeats={} held_slots={} video_drops={} audio_drops={} preview_skips={} network={} network_skips={}",
                            out.next,
                            out.repeated,
                            out.held_slots,
                            self.drops.load(Ordering::Relaxed),
                            self.audio_drops.load(Ordering::Relaxed),
                            self.budget.skipped.load(Ordering::Relaxed),
                            out.broadcast
                                .as_ref()
                                .map_or("off", |b| b.publisher.status.state()),
                            out.broadcast.as_ref().map_or(0, |b| b.skipped())
                        );
                        report = Instant::now();
                    }
                    let delta = time - epoch;
                    let index = if fps == Rate::DEFAULT {
                        frame_index(delta, out.next)
                    } else {
                        fps.nearest(delta)
                    };
                    received += 1;
                    if index < out.next {
                        // Save an unused oversampled image for a gap in the next slot.
                        spare = Some((buffer, delta));
                    } else {
                        if let Some((candidate, pts)) = spare.take()
                            && index > out.next
                            && (samples(out.next, fps) - pts).abs() <= samples(1, fps)
                        {
                            out.test_pulse(&candidate, pts)?;
                            out.emit(&candidate)?;
                            previous = Some(candidate);
                        }
                        if let Some(ref last) = previous {
                            out.hold_until(last, index, delay)?;
                        }
                        out.test_pulse(&buffer, delta)?;
                        out.emit(&buffer)?;
                        previous = Some(buffer);
                    }
                } else if stopping
                    && (!nv12 || matches!(sample, Err(mpsc::RecvTimeoutError::Disconnected)))
                {
                    break;
                }
                if let Some(epoch) = base {
                    for packet in self.sound.try_iter().take(64) {
                        mix_packet(
                            &mut self.bus,
                            &mut out.mixer,
                            Some(&mut out.monitor_mix),
                            packet,
                            epoch,
                            &mut scratch,
                        )?;
                    }
                    if idle && let Some(ref last) = previous {
                        let wall =
                            ticks(clock.time())?.min(self.cutoff.load(Ordering::Acquire)) - epoch;
                        out.hold_until(last, frames(wall, fps) - idle_grace, 0)?;
                    }
                }
            }
            let epoch = base.ok_or("Recording stopped before the first video frame")?;
            for packet in self.sound.try_iter() {
                mix_packet(
                    &mut self.bus,
                    &mut out.mixer,
                    Some(&mut out.monitor_mix),
                    packet,
                    epoch,
                    &mut scratch,
                )?
            }
            if let Some(ref last) = previous {
                out.hold_until(
                    last,
                    frames(
                        ticks(clock.time())?.min(self.cutoff.load(Ordering::Acquire)) - epoch,
                        fps,
                    ),
                    0,
                )?;
            }
            out.sound_until(blocks(out.next, fps))?;
            Ok(())
        })();
        if let Err(error) = result {
            // End at the last accepted video timestamp. Preserve the original
            // capture error even when the asset writer itself has failed.
            match out.finish_file() {
                Ok(Some(_)) => eprintln!("Partial recording finalized at frame {}", out.next),
                Err(_) => eprintln!("Partial recording could not be finalized"),
                _ => {}
            }
            return Err(error);
        }
        let path = out.finish_file()?;
        if let Some(broadcast) = out.broadcast.take() {
            broadcast.finish();
        }
        crate::timings::report(out.next);
        println!(
            "Preview pressure skips={}",
            self.budget.skipped.load(Ordering::Relaxed)
        );
        println!(
            "Recorder: max_latency_ticks={max_delay} samples={received} output={} repeats={} held_slots={} video_drops={} audio_drops={} audio_blocks={} late={} early={} peak={:.3}",
            out.next,
            out.repeated,
            out.held_slots,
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
    bus: &mut Bus,
    mixer: &mut Mixer,
    monitor: Option<&mut studio_engine::audio::MonitorMix>,
    Audio(sample, index): Audio,
    base: i64,
    scratch: &mut Vec<[f32; 2]>,
) -> Result<()> {
    if bus.channels[index].disconnected.load(Ordering::Acquire) {
        return Ok(());
    }
    let desc = sample.format_description().ok_or("Missing audio format")?;
    let channels = desc.audio_channel_count().ok_or("Missing channel count")? as usize;
    let rate = desc
        .audio_sample_rate()
        .ok_or("Missing audio sample rate")?
        .round() as u32;
    if !(1..=2).contains(&channels)
        || !(8000..=192000).contains(&rate)
        || !desc.is_pcm()
        || desc.audio_is_big_endian()
    {
        return Err("Expected mono or stereo little-endian PCM".into());
    }
    let flags = desc.audio_format_flags().ok_or("Missing format flags")?;
    let format = match (flags & 5, desc.audio_bits_per_channel()) {
        (1, Some(32)) => Pcm::Float32,
        (4, Some(16)) => Pcm::Signed16,
        (4, Some(24)) => Pcm::Signed24,
        _ => return Err("Unsupported PCM format".into()),
    };
    let stride = format as u32 * if flags & 32 != 0 { 1 } else { channels as u32 };
    if desc.audio_bytes_per_frame() != Some(stride) {
        return Err("Unsupported padded PCM".into());
    }
    let list = sample
        .audio_buffer_list()
        .map_err(|_| "Audio packet unavailable")?;
    let first = list.get(0).ok_or("Missing PCM channel")?.data();
    let second = list.get(1).map(|p| p.data());
    let frames = usize::try_from(sample.num_samples())?;
    decode_pcm(format, channels, frames, first, second, scratch)?;
    let channel = &bus.channels[index];
    let gain = f32::from_bits(channel.gain.load(Ordering::Relaxed));
    let offset = i64::from(channel.delay.load(Ordering::Relaxed)) * 48;
    let settings = bus
        .filters
        .lock()
        .map_err(|_| "Filter settings unavailable")?[index];
    bus.chains[index].process(settings, rate, scratch);
    channel.measure(scratch, gain);
    let pts = ticks(sample.presentation_timestamp())? - base + offset;
    if let Some(monitor) = monitor {
        monitor.input(index, pts, rate, gain, scratch);
    }
    bus.clocks[index].mix(mixer, pts, rate, gain, scratch);
    Ok(())
}

#[derive(Clone, Copy)]
enum Pcm {
    Signed16 = 2,
    Signed24 = 3,
    Float32 = 4,
}
fn decode_pcm(
    format: Pcm,
    channels: usize,
    frames: usize,
    first: &[u8],
    second: Option<&[u8]>,
    scratch: &mut Vec<[f32; 2]>,
) -> Result<()> {
    let size = format as usize;
    if !(1..=2).contains(&channels)
        || frames > RATE
        || frames * size > first.len()
        || (channels == 2
            && second.map_or(first.len() < frames * size * 2, |p| p.len() < frames * size))
    {
        return Err("Malformed PCM packet".into());
    }
    let read = |bytes: &[u8], i: usize| match format {
        Pcm::Signed16 => f32::from(i16::from_le_bytes(bytes.as_chunks::<2>().0[i])) / 32768.,
        Pcm::Signed24 => {
            let [a, b, c] = bytes.as_chunks::<3>().0[i];
            i32::from_le_bytes([0, a, b, c]) as f32 / 2147483648.
        }
        Pcm::Float32 => f32::from_le_bytes(bytes.as_chunks::<4>().0[i]),
    };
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
    fn decodes_packed_stereo_pcm24() {
        let mut data = Vec::new();
        decode_pcm(Pcm::Signed24, 2, 1, &[0, 0, 128, 0, 0, 64], None, &mut data).unwrap();
        assert_eq!(data, [[-1., 0.5]]);
    }
    #[test]
    fn decodes_usb_mic_signed_pcm16() {
        let mut data = Vec::new();
        decode_pcm(Pcm::Signed16, 1, 3, &[0, 128, 0, 0, 0, 64], None, &mut data).unwrap();
        assert_eq!(data, [[-1.; 2], [0.; 2], [0.5; 2]]);
        assert!(decode_pcm(Pcm::Signed16, 2, 2, &[0; 7], None, &mut data).is_err());
    }
    #[test]
    fn holds_the_loudest_packet_until_polled_and_bounds_controls() {
        let c = Channel::default();
        c.set(3., 2500);
        assert_eq!(f32::from_bits(c.gain.load(Ordering::Relaxed)), 2.);
        assert_eq!(c.delay.load(Ordering::Relaxed), 2000);
        c.measure(&[[1., 1.]], 1.);
        c.measure(&[[0.25, 0.25]], 1.);
        assert_eq!(c.read(), [0., 0.]);
        assert_eq!(c.read(), [-100.; 2]);
    }
    #[test]
    fn only_coalesce_missing_slots_under_pressure() {
        assert!(!should_hold(0, 7 * TICKS));
        assert!(!should_hold(1, 3 * TICKS));
        assert!(!should_hold(60, 0));
        assert!(should_hold(1, 3 * TICKS + 1));
    }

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
        decode_pcm(Pcm::Float32, 1, 2, &bytes[..8], None, &mut scratch).unwrap();
        assert_eq!(scratch, [[0.25; 2], [-0.5; 2]]);
        decode_pcm(
            Pcm::Float32,
            2,
            2,
            &bytes[..8],
            Some(&bytes[8..]),
            &mut scratch,
        )
        .unwrap();
        assert_eq!(scratch, [[0.25, 0.75], [-0.5, -1.]]);
        decode_pcm(Pcm::Float32, 2, 2, bytes, None, &mut scratch).unwrap();
        assert_eq!(scratch, [[0.25, -0.5], [0.75, -1.]]);
        assert!(decode_pcm(Pcm::Float32, 2, 2, &bytes[..8], None, &mut scratch).is_err());
        assert!(decode_pcm(Pcm::Float32, 2, 2, bytes, Some(&bytes[..4]), &mut scratch).is_err());
    }
}

#[cfg(test)]
#[path = "AudioProbe.rs"]
mod audio_probe;

#[test]
fn preview_budget_recovers_without_slowing_the_output_clock() {
    let budget = PreviewBudget::default();
    assert!(budget.allow(0));
    budget.pressure();
    assert!(!budget.allow(TICKS));
    assert!(budget.allow(TICKS * 2));
    for _ in 0..60 {
        budget.tick();
    }
    assert!(budget.allow(TICKS * 3));
}

#[test]
fn preview_steps_back_up_after_encoder_backlog() {
    let budget = PreviewBudget::default();
    budget.overloaded();
    assert!(!budget.allow(3 * TICKS));
    assert!(budget.allow(4 * TICKS));
    for _ in 0..30 {
        budget.tick();
    }
    assert!(budget.allow(6 * TICKS));
    assert!(!budget.allow(7 * TICKS));
    for _ in 0..30 {
        budget.tick();
    }
    assert!(budget.allow(7 * TICKS));
}

#[test]
#[ignore = "requires VideoToolbox and IOSurface"]
fn color_worker_drains_queued_frames_in_timestamp_order() -> Result<()> {
    let color = SharedColor::new((640, 360)).ok_or("Missing color transfer")?;
    let pool = apple_cf::cv::CVPixelBufferPool::create(640, 360, u32::from_be_bytes(*b"BGRA"), 8)
        .map_err(|_| "Missing test pool")?;
    let (tx, rx) = mpsc::sync_channel(6);
    let stop = Arc::new(AtomicBool::new(false));
    let out = color.start(rx, stop.clone())?;
    for index in 0..6 {
        let pixel = pool
            .create_pixel_buffer()
            .map_err(|_| "Missing test frame")?;
        tx.send((
            pixel,
            CMTime::new(index, FPS),
            Instant::now(),
            index % 2 == 0,
        ))
        .map_err(|_| "Converter disconnected")?;
    }
    stop.store(true, Ordering::Release);
    // Keep the sender open to exercise the stop path, including the tail
    // of the queue that cannot fit in the converted channel.
    for index in 0..6 {
        let (pixel, pts, _, replayable) = out.recv_timeout(Duration::from_secs(2))?;
        assert_eq!(ticks(pts)?, index * TICKS);
        assert_eq!(replayable, index % 2 == 0);
        assert_eq!(pixel.pixel_format(), u32::from_be_bytes(*b"420v"));
    }
    assert!(matches!(
        out.recv_timeout(Duration::from_secs(2)),
        Err(mpsc::RecvTimeoutError::Disconnected)
    ));
    Ok(())
}

#[test]
fn separate_network_encoder_can_throttle_preview_independently() {
    let budget = PreviewBudget::default();
    budget.observe(0, 3);
    assert!(budget.allow(TICKS));
    budget.observe(0, 4);
    assert!(!budget.allow(2 * TICKS));
    assert!(budget.allow(3 * TICKS));
    budget.observe(0, 7);
    assert!(!budget.allow(6 * TICKS));
    assert!(budget.allow(7 * TICKS));
}
