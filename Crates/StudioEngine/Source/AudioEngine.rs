//! Timestamped stereo mixer. All positions are relative to the first video PTS.
pub const RATE: usize = 48_000;
pub const BLOCK: usize = RATE / 60;
type Stereo = [f32; 2];

/// One second of preallocated stereo accumulation. Late samples cannot overwrite future slots.
pub struct Mixer {
    ring: Box<[Stereo]>,
    cursor: i64,
    pub late: u64,
    pub early: u64,
    pub peak: f32,
}

impl Default for Mixer {
    fn default() -> Self {
        Self {
            ring: vec![[0.; 2]; RATE].into_boxed_slice(),
            cursor: 0,
            late: 0,
            early: 0,
            peak: 0.,
        }
    }
}
impl Mixer {
    /// Place one mono or stereo packet on the output clock. Linear interpolation
    /// converts its native rate to 48 kHz. Input timestamps re-anchor every packet.
    pub fn mix(&mut self, pts: i64, rate: u32, gain: f32, input: &[Stereo]) {
        if input.is_empty() || !(8000..=192000).contains(&rate) || !gain.is_finite() {
            return;
        }
        let gain = gain.clamp(0., 2.);
        let count = (input.len() * RATE + rate as usize / 2) / rate as usize;
        for i in 0..count {
            let time = pts.saturating_add(i as i64);
            if time < self.cursor {
                self.late += 1;
                continue;
            }
            if time >= self.cursor + RATE as i64 {
                self.early += 1;
                continue;
            }
            let phase = i * rate as usize;
            let index = (phase / RATE).min(input.len() - 1);
            let f = (phase % RATE) as f32 / RATE as f32;
            let left = input[index];
            let right = input[(index + 1).min(input.len() - 1)];
            let slot = &mut self.ring[time as usize % RATE];
            for channel in 0..2 {
                let x = if f == 0. {
                    left[channel]
                } else {
                    left[channel] + (right[channel] - left[channel]) * f
                };
                if x.is_finite() {
                    slot[channel] += gain * x
                }
            }
        }
    }

    /// Convert one video interval to interleaved little-endian PCM16 and clear consumed slots.
    pub fn render(&mut self, bytes: &mut [u8; BLOCK * 4]) -> i64 {
        let start = self.cursor;
        for channels in bytes.as_chunks_mut::<4>().0 {
            let value = std::mem::take(&mut self.ring[self.cursor as usize % RATE]);
            for (dest, sample) in channels.as_chunks_mut::<2>().0.iter_mut().zip(value) {
                let limited = sample.clamp(-1., 1.);
                self.peak = self.peak.max(limited.abs());
                *dest = ((limited * 32767.).round() as i16).to_le_bytes();
            }
            self.cursor += 1;
        }
        start
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn aligns_overlapping_stereo_tracks_and_limits_clipping() {
        let mut m = Mixer::default();
        m.mix(-1, 48000, 1., &[[0.8, -0.8]; 3]);
        m.mix(1, 48000, 0.5, &[[0.8, 0.8]]);
        let mut out = [0; BLOCK * 4];
        assert_eq!(m.render(&mut out), 0);
        let pcm: Vec<_> = out
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| i16::from_le_bytes(*b))
            .collect();
        assert_eq!(&pcm[..6], &[26214, -26214, 32767, -13107, 0, 0]);
        assert_eq!(m.late, 1);
        assert_eq!(m.peak, 1.);
    }
    #[test]
    fn resamples_44100_and_does_not_replay_stale_audio() {
        let mut m = Mixer::default();
        m.mix(0, 44100, 1., &[[0.5; 2]; 735]);
        m.mix(48000, 48000, 1., &[[1.; 2]]);
        assert_eq!(m.early, 1);
        let mut out = [0; BLOCK * 4];
        m.render(&mut out);
        assert!(
            out.as_chunks::<2>()
                .0
                .iter()
                .all(|v| i16::from_le_bytes(*v) == 16384)
        );
        for n in 1..=60 {
            assert_eq!(m.render(&mut out), n * 800);
            assert!(out.iter().all(|v| *v == 0));
        }
    }
    #[test]
    fn linear_interpolation_and_muting_are_deterministic() {
        let mut m = Mixer::default();
        m.mix(0, 24000, 1., &[[0.; 2], [1.; 2]]);
        m.mix(0, 48000, 0., &[[1.; 2]; 8]);
        m.mix(0, 48000, 1., &[[f32::NAN; 2]]);
        let mut out = [0; BLOCK * 4];
        m.render(&mut out);
        assert_eq!(i16::from_le_bytes([out[4], out[5]]), 16384);
        assert_eq!(out[16], 0);
    }
}
