//! Video frames and 800-sample audio blocks share a 48 kHz timeline.
use apple_cf::cm::CMTime;
use studio_engine::audio::{BLOCK, RATE};

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
#[serde(try_from = "f64")]
pub struct Rate {
    num: i32,
    den: i64,
}
impl TryFrom<f64> for Rate {
    type Error = &'static str;
    fn try_from(value: f64) -> Result<Self, Self::Error> {
        let num = match value {
            23.976 => 24000,
            29.97 => 30000,
            59.94 => 60000,
            n if (1.0..=120.0).contains(&n) && n.fract() == 0. => {
                return Ok(Self {
                    num: n as i32,
                    den: 1,
                });
            }
            _ => return Err("Unsupported frame rate"),
        };
        Ok(Self { num, den: 1001 })
    }
}
impl Rate {
    pub const DEFAULT: Self = Self { num: 60, den: 1 };
    pub fn value(self) -> f64 {
        f64::from(self.num) / self.den as f64
    }
    pub fn track_scale(self) -> i32 {
        if self.den == 1 {
            self.num * 1000
        } else {
            self.num
        }
    }
    pub fn time(self, index: i64) -> CMTime {
        CMTime::new(index * self.den, self.num)
    }
    pub fn slot(self, nanos: u128) -> u128 {
        nanos * self.num as u128 / (1_000_000_000 * self.den as u128)
    }
    pub fn nearest(self, delta: i64) -> i64 {
        let unit = RATE as i64 * self.den;
        (delta * i64::from(self.num) + unit / 2).div_euclid(unit)
    }
}
type Size = (u32, u32);
#[derive(Clone, Copy, serde::Deserialize)]
pub struct VideoProfile {
    pub width: u32,
    pub height: u32,
    pub recording: Option<Size>,
    pub fps: Rate,
    #[serde(default)]
    pub quality: bool,
}
impl Default for VideoProfile {
    fn default() -> Self {
        Self {
            width: 1920,
            height: 1080,
            recording: None,
            fps: Rate::DEFAULT,
            quality: false,
        }
    }
}
impl VideoProfile {
    pub fn validate(self) -> Result<Self, String> {
        for (w, h) in [self.stream_size(), self.file_size()] {
            if !(320..=3840).contains(&w)
                || !(180..=2160).contains(&h)
                || !w.is_multiple_of(2)
                || !h.is_multiple_of(2)
            {
                return Err("Use even dimensions between 320×180 and 3840×2160.".into());
            }
        }
        Ok(self)
    }
    pub fn stream_size(self) -> Size {
        (self.width, self.height)
    }
    pub fn file_size(self) -> Size {
        self.recording.unwrap_or(self.stream_size())
    }
    // Both encoders can attach later. Render once at the largest required scene
    // scale, with no embedded bars when the destinations have different aspects.
    pub fn size(self) -> Size {
        let a = self.stream_size();
        let b = self.file_size();
        if a == b {
            return a;
        }
        let units = |(w, h): (u32, u32)| w.div_ceil(32).min(h.div_ceil(18));
        let n = units(a).max(units(b));
        (32 * n, 18 * n)
    }
}

pub fn samples(frame: i64, fps: Rate) -> i64 {
    frame * RATE as i64 * fps.den / i64::from(fps.num)
}
pub fn blocks(frame: i64, fps: Rate) -> i64 {
    (samples(frame, fps) + BLOCK as i64 - 1) / BLOCK as i64
}
pub fn frames(samples: i64, fps: Rate) -> i64 {
    (samples * i64::from(fps.num)).div_euclid(RATE as i64 * fps.den)
}

#[test]
fn validates_each_output_and_selects_one_scene() {
    let p = VideoProfile::default();
    for bad in [
        VideoProfile { width: 1279, ..p },
        VideoProfile {
            recording: Some((720, 2162)),
            ..p
        },
        VideoProfile {
            recording: Some((641, 360)),
            ..p
        },
    ] {
        assert!(bad.validate().is_err())
    }
    for bad in [0., 121., 29.9, f64::NAN] {
        assert!(Rate::try_from(bad).is_err())
    }
    assert_eq!(
        VideoProfile {
            recording: Some((3840, 2160)),
            ..p
        }
        .size(),
        (3840, 2160)
    );
    assert_eq!(
        VideoProfile {
            recording: Some((720, 1280)),
            ..p
        }
        .size(),
        (1920, 1080)
    );
}
#[test]
fn separate_clock_rates_stay_aligned() {
    for value in [
        1., 23.976, 24., 25., 29., 29.97, 30., 48., 50., 59., 59.94, 60., 120.,
    ] {
        let fps = Rate::try_from(value).unwrap();
        let end = i64::from(fps.num) * 3600;
        let seconds = 3600 * fps.den;
        assert_eq!(samples(end, fps), seconds * 48000);
        assert_eq!(blocks(end, fps), seconds * 60);
        assert_eq!(frames(seconds * 48000, fps), end);
        for n in 0..1000 {
            let delta = blocks(n, fps) * BLOCK as i64 - samples(n, fps);
            assert!((0..BLOCK as i64).contains(&delta));
            assert_eq!(fps.nearest(samples(n, fps)), n);
        }
    }
}
#[test]
fn ntsc_uses_exact_1001_boundaries() {
    for (input, count) in [(23.976, 24000), (29.97, 30000), (59.94, 60000)] {
        let fps = Rate::try_from(input).unwrap();
        assert_eq!(samples(count, fps), 48000 * 1001);
        assert_eq!(fps.slot(1_001_000_000_000), count as u128);
    }
}
