//! Linked stereo dynamics. The optional speech denoiser consumes 10 ms at 48 kHz.
use nnnoiseless::DenoiseState;
#[derive(Clone, Copy, Default, serde::Deserialize)]
pub struct Settings {
    pub denoise: bool,
    pub gate: Option<(f32, f32, u32)>,
    pub compressor: Option<(f32, f32, f32)>,
    pub limiter: Option<f32>,
}
impl Settings {
    /// Apply the same limits on startup and during live adjustments.
    pub fn normalized(self) -> Self {
        Self {
            denoise: self.denoise,
            gate: self.gate.map(|(o, c, h)| {
                let open = o.clamp(-60., 0.);
                (open, c.clamp(-60., open), h.min(1000))
            }),
            compressor: self
                .compressor
                .map(|(t, r, g)| (t.clamp(-60., 0.), r.clamp(1., 32.), g.clamp(-32., 32.))),
            limiter: self.limiter.map(|t| t.clamp(-60., 0.)),
        }
    }
}

#[test]
fn filter_limits_preserve_gate_hysteresis() {
    let settings = Settings {
        gate: Some((-35., -20., 2000)),
        compressor: Some((-90., 0., 40.)),
        limiter: Some(1.),
        ..Default::default()
    }
    .normalized();
    assert_eq!(settings.gate, Some((-35., -35., 1000)));
    assert_eq!(settings.compressor, Some((-60., 1., 32.)));
    assert_eq!(settings.limiter, Some(0.));
}

#[derive(Default)]
pub struct Chain {
    noise: Option<Box<Speech>>,
    envelope: f32,
    hold: u32,
    open: bool,
    gain: f32,
}
struct Speech {
    state: Box<DenoiseState<'static>>,
    input: [f32; 480],
    output: [f32; 480],
    pos: usize,
    block: usize,
    previous_input: f32,
    previous_output: f32,
}
fn amp(db: f32) -> f32 {
    10f32.powf(db / 20.)
}
// Both block sizes span exactly 10 ms. Use the previous sample at the
// boundary so interpolation never needs a future packet.
fn convert(input: &[f32], output: &mut [f32], previous: f32) {
    let scale = input.len() as f32 / output.len() as f32;
    for (i, sample) in output.iter_mut().enumerate() {
        let x = (i + 1) as f32 * scale;
        let end = (x.ceil() as usize).clamp(1, input.len());
        let a = if end == 1 { previous } else { input[end - 2] };
        *sample = a + (input[end - 1] - a) * (x - (end - 1) as f32);
    }
}
impl Speech {
    fn process(&mut self) {
        if self.block == 480 {
            self.state.process_frame(&mut self.output, &self.input);
        } else {
            let mut up = [0.; 480];
            let mut filtered = [0.; 480];
            convert(&self.input[..441], &mut up, self.previous_input);
            self.previous_input = self.input[440];
            self.state.process_frame(&mut filtered, &up);
            convert(&filtered, &mut self.output[..441], self.previous_output);
            self.previous_output = filtered[479];
        }
        self.pos = 0;
    }
}
impl Chain {
    pub fn process(&mut self, settings: Settings, rate: u32, data: &mut [[f32; 2]]) {
        if settings.denoise && matches!(rate, 44100 | 48000) {
            let block = rate as usize / 100;
            if self.noise.as_ref().is_some_and(|s| s.block != block) {
                self.noise = None;
            }
            let n = self.noise.get_or_insert_with(|| {
                Box::new(Speech {
                    state: DenoiseState::new(),
                    input: [0.; 480],
                    output: [0.; 480],
                    pos: 0,
                    block,
                    previous_input: 0.,
                    previous_output: 0.,
                })
            });
            for pair in data.iter_mut() {
                n.input[n.pos] = (pair[0] + pair[1]) * 16384.;
                *pair = [n.output[n.pos] / 32768.; 2];
                n.pos += 1;
                if n.pos == block {
                    n.process();
                }
            }
        } else {
            self.noise = None
        }
        let gate = settings
            .gate
            .map(|(o, c, h)| (amp(o), amp(c.min(o)), h * rate / 1000));
        let comp = settings
            .compressor
            .map(|(t, r, m)| (amp(t), 1. / r.max(1.) - 1., amp(m)));
        let limit = settings.limiter.map(amp);
        let release = (-1. / (rate as f32 * 0.08)).exp();
        let ramp = 1. - (-1. / (rate as f32 * 0.003)).exp();
        for pair in data {
            let peak = pair[0].abs().max(pair[1].abs());
            self.envelope = peak.max(self.envelope * release);
            if let Some((open, close, hold)) = gate {
                if peak >= open {
                    self.open = true
                }
                if peak >= close {
                    self.hold = hold
                } else if self.hold > 0 {
                    self.hold -= 1
                } else {
                    self.open = false
                }
                self.gain += (f32::from(self.open) - self.gain) * ramp;
            } else {
                self.gain = 1.;
                self.open = false;
                self.hold = 0
            }
            let mut gain = self.gain;
            if let Some((threshold, slope, makeup)) = comp {
                gain *= makeup * (self.envelope / threshold).max(1.).powf(slope)
            }
            if let Some(max) = limit {
                gain = gain.min(max / peak.max(1e-8))
            }
            for x in pair {
                *x *= gain
            }
        }
    }
}
#[test]
fn dynamics_and_bypass() {
    let mut fx = Chain::default();
    let mut samples = [[0.8, -0.4]; 64];
    fx.process(Settings::default(), 48000, &mut samples);
    assert_eq!(samples[0], [0.8, -0.4]);
    fx.process(
        Settings {
            compressor: Some((-18., 4., 0.)),
            limiter: Some(-12.),
            ..Default::default()
        },
        48000,
        &mut samples,
    );
    assert!(samples[0][0] < 0.25 && samples[0][0] > 0.1);
    assert_eq!(samples[0][1] * -2., samples[0][0]);
    let mut quiet = [[0.001; 2]; 2048];
    fx.process(
        Settings {
            gate: Some((-25., -35., 50)),
            ..Default::default()
        },
        48000,
        &mut quiet,
    );
    assert!(quiet[2047][0] < 1e-6);
}

#[test]
fn speech_handles_split_frames_and_resets_on_bypass() {
    let mut fx = Chain::default();
    let settings = Settings {
        denoise: true,
        ..Default::default()
    };
    let mut input = [[0.12, 0.08]; 1440];
    fx.process(settings, 48000, &mut input[..330]);
    fx.process(settings, 48000, &mut input[330..]);
    assert!(input.iter().all(|p| p[0].is_finite() && p[0] == p[1]));
    assert!(fx.noise.is_some());
    fx.process(settings, 44100, &mut input);
    assert_eq!(fx.noise.as_ref().unwrap().pos, 117);
    fx.process(settings, 32000, &mut input);
    assert!(fx.noise.is_none());
}

#[test]
fn usb_denoise_is_independent_of_capture_packet_size() {
    let settings = Settings {
        denoise: true,
        ..Default::default()
    };
    let mut whole: Vec<_> = (0..4410)
        .map(|i| [(i as f32 * 0.05).sin() * 0.1; 2])
        .collect();
    let mut split = whole.clone();
    Chain::default().process(settings, 44100, &mut whole);
    let mut chain = Chain::default();
    for packet in split.chunks_mut(512) {
        chain.process(settings, 44100, packet);
    }
    assert_eq!(whole, split);
    assert!(whole.iter().any(|frame| frame[0].abs() > 1e-7));
    assert_eq!(chain.noise.unwrap().pos, 0);
}
