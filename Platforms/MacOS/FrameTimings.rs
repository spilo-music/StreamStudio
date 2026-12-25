//! Opt-in aggregate timings. Never include scene data, media paths or destination details.
use std::{
    sync::{
        OnceLock,
        atomic::{AtomicU64, Ordering::Relaxed},
    },
    time::Instant,
};

#[derive(Clone, Copy, Debug)]
pub enum Stage {
    Screen,
    ScreenReuse,
    Sources,
    Render,
    RenderSubmit,
    RenderHandoff,
    SceneGpu,
    PreviewGpu,
    Queue,
    Convert,
    FileEncode,
    FileWrite,
    Audio,
    ColorQueue,
    StreamQueue,
    StreamEncode,
    Repeat,
    Overflow,
    LateWake,
}
use Stage::*;
const STAGES: [Stage; 19] = [
    Screen,
    ScreenReuse,
    Sources,
    Render,
    RenderSubmit,
    RenderHandoff,
    SceneGpu,
    PreviewGpu,
    Queue,
    Convert,
    FileEncode,
    FileWrite,
    Audio,
    ColorQueue,
    StreamQueue,
    StreamEncode,
    Repeat,
    Overflow,
    LateWake,
];
#[derive(Default)]
struct Stats {
    count: AtomicU64,
    total: AtomicU64,
    peak: AtomicU64,
    slow: AtomicU64,
}
static STATS: [Stats; STAGES.len()] = [const {
    Stats {
        count: AtomicU64::new(0),
        total: AtomicU64::new(0),
        peak: AtomicU64::new(0),
        slow: AtomicU64::new(0),
    }
}; STAGES.len()];
pub fn enabled() -> bool {
    static ACTIVE: OnceLock<bool> = OnceLock::new();
    cfg!(debug_assertions)
        && *ACTIVE.get_or_init(|| std::env::var_os("STREAMSTUDIO_FRAME_TIMINGS").is_some())
}
impl Stage {
    pub fn seconds(self, seconds: f64) {
        if enabled() && seconds.is_finite() && seconds > 0. {
            self.sample((seconds * 1_000_000.).round() as u64);
        }
    }
    pub fn from(self, start: Instant) {
        if enabled() {
            self.sample(start.elapsed().as_micros() as u64);
        }
    }
    pub fn count(self) {
        if enabled() {
            self.sample(0)
        }
    }
    pub fn measure<T>(self, f: impl FnOnce() -> T) -> T {
        if !enabled() {
            return f();
        }
        let start = Instant::now();
        let value = f();
        self.from(start);
        value
    }
    fn sample(self, us: u64) {
        let s = &STATS[self as usize];
        s.count.fetch_add(1, Relaxed);
        s.total.fetch_add(us, Relaxed);
        s.peak.fetch_max(us, Relaxed);
        if us > 16666 {
            s.slow.fetch_add(1, Relaxed);
        }
    }
}
pub fn report(frame: i64) {
    if !enabled() {
        return;
    }
    let mut line = format!("Timing frame={frame}");
    for stage in STAGES {
        use std::fmt::Write;
        let s = &STATS[stage as usize];
        let count = s.count.swap(0, Relaxed);
        let total = s.total.swap(0, Relaxed);
        let peak = s.peak.swap(0, Relaxed);
        let slow = s.slow.swap(0, Relaxed);
        let _ = write!(line, " {stage:?}={count}/{total}/{peak}/{slow}");
    }
    eprintln!("{line}");
}

// Use the same monotonic timebase on Intel and Apple Silicon. Recompute
// the remaining interval after an interrupted wait, never spin on failure.
pub fn wait_until(deadline: Instant) {
    #[repr(C)]
    struct Timebase {
        numer: u32,
        denom: u32,
    }
    unsafe extern "C" {
        fn mach_timebase_info(info: *mut Timebase) -> i32;
        fn mach_absolute_time() -> u64;
        fn mach_wait_until(deadline: u64) -> i32;
    }
    static SCALE: OnceLock<Option<Timebase>> = OnceLock::new();
    let scale = SCALE.get_or_init(|| {
        let mut info = Timebase { numer: 0, denom: 0 };
        // SAFETY: this is writable storage for mach_timebase_info_data_t.
        let ok = unsafe { mach_timebase_info(&mut info) } == 0;
        (ok && info.numer != 0 && info.denom != 0).then_some(info)
    });
    if let Some(scale) = scale {
        // SAFETY: the Mach clock functions accept scalar arguments only.
        let now = unsafe { mach_absolute_time() };
        let Some(left) = deadline.checked_duration_since(Instant::now()) else {
            return;
        };
        let ticks = left.as_nanos() * u128::from(scale.denom) / u128::from(scale.numer);
        if let Ok(delta) = u64::try_from(ticks)
            && let Some(end) = now.checked_add(delta)
        {
            // SAFETY: end is an absolute deadline in Mach ticks.
            if unsafe { mach_wait_until(end) } == 0 {
                return;
            }
        }
    }
    std::thread::sleep(deadline.saturating_duration_since(Instant::now()));
}
