//! Linked stereo dynamics. The optional speech denoiser consumes 10 ms at 48 kHz.
use nnnoiseless::DenoiseState;
#[derive(Clone, Copy, Default)]
pub struct Settings {
    pub denoise: bool,
    pub gate: Option<(f32, f32, u32)>,
    pub compressor: Option<(f32, f32, f32)>,
    pub limiter: Option<f32>,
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
}
fn amp(db: f32) -> f32 {
    10f32.powf(db / 20.)
}
impl Chain {
    pub fn process(&mut self, settings: Settings, rate: u32, data: &mut [[f32; 2]]) {
        if settings.denoise && rate == 48000 {
            let n = self.noise.get_or_insert_with(|| {
                Box::new(Speech {
                    state: DenoiseState::new(),
                    input: [0.; 480],
                    output: [0.; 480],
                    pos: 0,
                })
            });
            for pair in data.iter_mut() {
                n.input[n.pos] = (pair[0] + pair[1]) * 16384.;
                *pair = [n.output[n.pos] / 32768.; 2];
                n.pos += 1;
                if n.pos == 480 {
                    n.state.process_frame(&mut n.output, &n.input);
                    n.pos = 0;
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
    assert!(fx.noise.is_none());
}
