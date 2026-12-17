//! Timestamped stereo mixer. All positions are relative to the first video PTS.
pub const RATE: usize = 48_000;
pub const BLOCK: usize = RATE / 60;
type Stereo = [f32; 2];

/// Three seconds of preallocated stereo accumulation. Late samples cannot overwrite future slots.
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
            ring: vec![[0.; 2]; RATE * 3].into_boxed_slice(),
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
        let count = (input.len() * RATE + rate as usize / 2) / rate as usize;
        self.place(pts, count, gain, input)
    }
    fn place(&mut self, pts: i64, count: usize, gain: f32, input: &[Stereo]) {
        let gain = gain.clamp(0., 2.);
        for i in 0..count {
            let time = pts.saturating_add(i as i64);
            if time < self.cursor {
                self.late += 1;
                continue;
            }
            if time >= self.cursor + self.ring.len() as i64 {
                self.early += 1;
                continue;
            }
            let phase = i * input.len();
            let index = (phase / count).min(input.len() - 1);
            let f = (phase % count) as f32 / count as f32;
            let left = input[index];
            let right = input[(index + 1).min(input.len() - 1)];
            let idx = time as usize % self.ring.len();
            let slot = &mut self.ring[idx];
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

    /// Transfer an interval to a second bus before final clipping or quantization.
    pub fn drain(&mut self, samples: &mut [Stereo]) {
        for pair in samples {
            let idx = self.cursor as usize % self.ring.len();
            *pair = std::mem::take(&mut self.ring[idx]);
            self.cursor += 1;
        }
    }

    /// Convert one video interval to interleaved little-endian PCM16 and clear consumed slots.
    pub fn render(&mut self, bytes: &mut [u8; BLOCK * 4]) -> i64 {
        let start = self.cursor;
        for channels in bytes.as_chunks_mut::<4>().0 {
            let idx = self.cursor as usize % self.ring.len();
            let value = std::mem::take(&mut self.ring[idx]);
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
        m.mix(144000, 48000, 1., &[[1.; 2]]);
        assert_eq!(m.early, 1);
        let mut out = [0; BLOCK * 4];
        m.render(&mut out);
        assert!(
            out.as_chunks::<2>()
                .0
                .iter()
                .all(|v| i16::from_le_bytes(*v) == 16384)
        );
        for n in 1..=180 {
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

/// Track each input independently against the common 48 kHz video timeline.
/// Stretch or shorten packets by one output sample to absorb slow clock drift.
/// Preserve discontinuities larger than 2 ms rather than stretching across a gap.
#[derive(Default)]
pub struct InputClock {
    next: Option<i64>,
}
impl InputClock {
    fn align(&mut self, pts: i64, frames: usize, rate: u32) -> (i64, usize) {
        let start = self.next.filter(|n| n.abs_diff(pts) <= 96).unwrap_or(pts);
        let len = (frames * RATE + rate as usize / 2) / rate as usize;
        let error = pts - start;
        let count = if error.abs() <= 1 || len < 2 {
            len
        } else {
            len.saturating_add_signed(error.signum() as isize)
        };
        self.next = Some(start.saturating_add(count as i64));
        (start, count)
    }
    pub fn mix(&mut self, mixer: &mut Mixer, pts: i64, rate: u32, gain: f32, input: &[Stereo]) {
        if input.is_empty() || !(8000..=192000).contains(&rate) || !gain.is_finite() {
            return;
        }
        let (start, count) = self.align(pts, input.len(), rate);
        mixer.place(start, count, gain, input)
    }
}

/// Post-fader peak and RMS in dBFS, combining both channels.
pub fn levels(samples: &[Stereo], gain: f32) -> [f32; 2] {
    let mut peak = 0f32;
    let mut sum = 0.;
    for sample in samples.iter().flatten() {
        let x = sample * gain;
        if x.is_finite() {
            peak = peak.max(x.abs());
            sum += x * x;
        }
    }
    [peak, (sum / (samples.len().max(1) * 2) as f32).sqrt()]
        .map(|x| 20. * x.clamp(1e-5, 10.).log10())
}

#[cfg(test)]
mod input_tests {
    use super::*;
    #[test]
    fn aligns_independent_packets_without_hiding_discontinuities() {
        let mut a = InputClock::default();
        let mut b = InputClock::default();
        assert_eq!(a.align(-480, 441, 44100), (-480, 480));
        assert_eq!(b.align(100, 480, 48000), (100, 480));
        assert_eq!(a.align(1, 441, 44100), (0, 480));
        assert_eq!(b.align(579, 480, 48000), (580, 480));
        assert_eq!(a.align(960, 441, 44100), (960, 480));
    }
    #[test]
    fn tracks_two_drifting_inputs_for_one_hour() {
        for direction in [-1, 1] {
            let mut clock = InputClock::default();
            let mut next = 0;
            for packet in 0..360000 {
                let pts = packet * 480 + direction * (packet / 20);
                let (start, count) = clock.align(pts, 441, 44100);
                assert_eq!(start, next);
                assert!(start.abs_diff(pts) <= 2);
                next = start + count as i64;
            }
        }
    }
    #[test]
    fn places_two_delayed_sources_on_the_same_output_sample() {
        let mut mixer = Mixer::default();
        let mut mic = InputClock::default();
        let mut desktop = InputClock::default();
        desktop.mix(&mut mixer, 96000, 48000, 1., &[[0.25, 0.]; 32]);
        mic.mix(&mut mixer, 96000, 44100, 0.5, &[[0., 0.5]; 32]);
        let mut bytes = [0; BLOCK * 4];
        for _ in 0..120 {
            mixer.render(&mut bytes);
            assert!(bytes.iter().all(|v| *v == 0));
        }
        mixer.render(&mut bytes);
        assert_eq!(&bytes[..4], &[0, 32, 0, 32]);
    }
    #[test]
    fn meters_show_silence_peak_and_power() {
        assert_eq!(levels(&[[1.; 2]], 0.), [-100.; 2]);
        let [peak, rms] = levels(&[[1., 0.]], 0.5);
        assert!((peak + 6.02).abs() < 0.01 && (rms + 9.03).abs() < 0.01);
    }
}

/// Post-fader headphone bus. Bit 0 selects desktop, bit 1 selects microphone.
/// The main mix is passed through separately when no solo route is requested.
#[derive(Default)]
pub struct MonitorMix {
    mask: u8,
    mixer: Mixer,
    clocks: [InputClock; 2],
}
impl MonitorMix {
    pub fn select(&mut self, mask: u8, position: i64) {
        if self.mask != mask {
            self.mask = mask;
            self.mixer.ring.fill([0.; 2]);
            self.mixer.cursor = position;
            self.clocks = Default::default();
        }
    }
    pub fn input(&mut self, index: usize, pts: i64, rate: u32, gain: f32, samples: &[Stereo]) {
        if index < 2 && self.mask & (1 << index) != 0 {
            self.clocks[index].mix(&mut self.mixer, pts, rate, gain, samples);
        }
    }
    pub fn render(&mut self, pcm: &mut [u8; BLOCK * 4]) {
        self.mixer.render(pcm);
    }
}

#[test]
fn monitor_routes_only_selected_inputs_and_discards_queued_samples_on_switch() {
    let mut bus = MonitorMix::default();
    let mut pcm = [0; BLOCK * 4];
    bus.select(1, 96000);
    bus.input(0, 96000, 48000, 0.5, &[[1., 0.]; BLOCK * 2]);
    bus.input(1, 96000, 48000, 1., &[[0., 1.]; BLOCK]);
    bus.render(&mut pcm);
    assert_eq!(&pcm[..4], &[0, 64, 0, 0]);
    bus.select(2, 96000 + BLOCK as i64);
    bus.input(1, 96000 + BLOCK as i64, 48000, 1., &[[0., 1.]; BLOCK]);
    bus.render(&mut pcm);
    assert_eq!(&pcm[..4], &[0, 0, 255, 127]);
}
