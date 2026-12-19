//! Portable timing and calibration sources for StreamStudio.

#[path = "VideoProfile.rs"]
pub mod video_profile;

#[path = "TestSignal.rs"]
pub mod test_signal;

/// Converts a video frame boundary to an audio sample index without accumulating rounding errors.
#[derive(Clone, Copy)]
pub struct MediaClock {
    numerator: u32,
    denominator: u32,
    rate: u32,
}

impl MediaClock {
    /// Video frame rate is numerator / denominator. Audio rate is in Hz.
    pub fn new(numerator: u32, denominator: u32, rate: u32) -> Option<Self> {
        (numerator > 0 && denominator > 0 && rate > 0).then_some(Self {
            numerator,
            denominator,
            rate,
        })
    }

    /// Returns None if the target timestamp exceeds the 64-bit audio timeline.
    pub fn sample_at(self, frame: u64) -> Option<u64> {
        let ticks = u128::from(frame) * u128::from(self.denominator) * u128::from(self.rate);
        (ticks / u128::from(self.numerator)).try_into().ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_time_bases() {
        for (n, d, r) in [(0, 1, 48000), (30, 0, 48000), (60, 1, 0)] {
            assert!(MediaClock::new(n, d, r).is_none());
        }
    }
    #[test]
    fn fractional_fps_has_no_accumulated_drift() {
        let clock = MediaClock::new(30000, 1001, 48000).unwrap();
        assert_eq!(clock.sample_at(1), Some(1601));
        assert_eq!(clock.sample_at(2), Some(3203));
        assert_eq!(clock.sample_at(900000), Some(1_441_440_000));
    }
    #[test]
    fn rejects_overflow() {
        assert_eq!(
            MediaClock::new(1, u32::MAX, u32::MAX)
                .unwrap()
                .sample_at(u64::MAX),
            None
        );
    }
}

#[path = "LatestFrame.rs"]
mod latest_frame;
pub use latest_frame::LatestFrame;

#[path = "AudioEngine.rs"]
pub mod audio;

#[path = "Stream.rs"]
pub mod stream;

#[path = "Publish.rs"]
pub mod publish;

#[path = "Filters.rs"]
pub mod filters;

#[path = "Session.rs"]
pub mod session;
