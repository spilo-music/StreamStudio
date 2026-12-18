//! Video frames and 800-sample audio blocks share a 48 kHz timeline.
use studio_engine::audio::{BLOCK, RATE};

#[derive(Clone, Copy, serde::Deserialize)]
pub struct VideoProfile {
    pub width: u32,
    pub height: u32,
    pub fps: i32,
    #[serde(default)]
    pub quality: bool,
}
impl Default for VideoProfile {
    fn default() -> Self {
        Self {
            width: 1920,
            height: 1080,
            fps: 60,
            quality: false,
        }
    }
}
impl VideoProfile {
    pub fn validate(self) -> Result<Self, String> {
        if !(320..=3840).contains(&self.width)
            || !(180..=2160).contains(&self.height)
            || !self.width.is_multiple_of(2)
            || !self.height.is_multiple_of(2)
            || !(1..=120).contains(&self.fps)
        {
            return Err("Use even dimensions between 320×180 and 3840×2160 and 1–120 FPS.".into());
        }
        Ok(self)
    }
    pub fn size(self) -> (u32, u32) {
        (self.width, self.height)
    }
}

/// Use absolute frame numbers so that fractional audio block boundaries do not drift.
pub fn samples(frame: i64, fps: i32) -> i64 {
    frame * RATE as i64 / i64::from(fps)
}
pub fn blocks(frame: i64, fps: i32) -> i64 {
    (samples(frame, fps) + BLOCK as i64 - 1) / BLOCK as i64
}
pub fn frames(samples: i64, fps: i32) -> i64 {
    (samples * i64::from(fps)).div_euclid(RATE as i64)
}

#[test]
fn rejects_invalid_profiles() {
    let valid = VideoProfile::default();
    for invalid in [
        VideoProfile { fps: 0, ..valid },
        VideoProfile {
            width: 1279,
            ..valid
        },
        VideoProfile {
            height: 2162,
            ..valid
        },
    ] {
        assert!(invalid.validate().is_err())
    }
}

#[test]
fn separate_clock_rates_stay_aligned() {
    for fps in [1, 24, 25, 29, 30, 48, 50, 59, 60, 120] {
        let end = 3600 * i64::from(fps);
        assert_eq!(samples(end, fps), 3600 * 48000);
        assert_eq!(blocks(end, fps), 3600 * 60);
        assert_eq!(frames(3600 * 48000, fps), end);
        for n in 0..1000 {
            let delta = blocks(n, fps) * BLOCK as i64 - samples(n, fps);
            assert!((0..BLOCK as i64).contains(&delta));
        }
    }
}
