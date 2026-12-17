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
    Queue,
    Convert,
    FileEncode,
    FileWrite,
    Audio,
    StreamEncode,
    Repeat,
    Overflow,
    LateWake,
}
use Stage::*;
const STAGES: [Stage; 13] = [
    Screen,
    ScreenReuse,
    Sources,
    Render,
    Queue,
    Convert,
    FileEncode,
    FileWrite,
    Audio,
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
fn enabled() -> bool {
    static ACTIVE: OnceLock<bool> = OnceLock::new();
    cfg!(debug_assertions)
        && *ACTIVE.get_or_init(|| std::env::var_os("STREAMSTUDIO_FRAME_TIMINGS").is_some())
}
impl Stage {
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
