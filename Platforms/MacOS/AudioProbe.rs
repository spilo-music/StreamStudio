//! Opt-in hardware check. Only the generated reference is written to disk.
use super::*;
use std::process::Command;

const NOTES: [usize; 3] = [1200, 1800, 1400];

fn reference() -> Vec<u8> {
    let mut pcm = Vec::new();
    for hz in NOTES {
        for i in 0..RATE / 2 {
            let phase = std::f32::consts::TAU * (i * hz) as f32 / RATE as f32;
            let ramp = i.min(4800usize.saturating_sub(i)).min(240) as f32 / 240.;
            pcm.extend_from_slice(&((phase.sin() * ramp * 400.) as i16).to_le_bytes());
        }
    }
    let size = pcm.len() as u32;
    let mut file = b"RIFF".to_vec();
    file.extend((size + 36).to_le_bytes());
    file.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    file.extend((RATE as u32).to_le_bytes());
    file.extend((RATE as u32 * 2).to_le_bytes());
    file.extend(b"\x02\0\x10\0data");
    file.extend(size.to_le_bytes());
    file.extend(pcm);
    file
}

#[derive(Default)]
struct Track {
    peak: f32,
    count: usize,
    rate: u32,
    first: i64,
    end: i64,
    hits: [Option<i64>; 3],
    candidates: [Vec<i64>; 3],
}
impl Track {
    fn observe(&mut self, pts: i64, rate: u32, frames: &[[f32; 2]]) {
        if self.count == 0 {
            self.first = pts;
        }
        self.peak = self.peak.max(levels(frames, 1.)[0] + 100.);
        self.count += 1;
        self.rate = rate;
        self.end = pts + (frames.len() * RATE / rate as usize) as i64;
        for (k, hz) in NOTES.iter().enumerate() {
            let step = std::f32::consts::TAU * *hz as f32 / rate as f32;
            let (mut re, mut im, mut energy) = (0., 0., 0.);
            for (i, pair) in frames.iter().enumerate() {
                let x = (pair[0] + pair[1]) * 0.5;
                let (s, c) = (i as f32 * step).sin_cos();
                re += x * c;
                im += x * s;
                energy += x * x;
            }
            let n = frames.len() as f32;
            if energy > n * 1e-10 && 2. * (re * re + im * im) > 0.20 * energy * n {
                self.candidates[k].push(pts);
            }
        }
    }
    // Locate the midpoint of a sustained 100 ms note. Ignore isolated spectral peaks.
    fn finish(&mut self) {
        for (i, times) in self.candidates.iter().enumerate() {
            self.hits[i] = times
                .chunk_by(|a, b| b - a <= 15 * 48)
                .filter(|run| {
                    (65 * 48..=125 * 48).contains(&(run[run.len() - 1] - run[0])) && run.len() >= 10
                })
                .max_by_key(|run| run.len())
                .map(|run| (run[0] + run[run.len() - 1]) / 2);
        }
    }
}
#[test]
fn rejects_short_tonal_noise() {
    let mut track = Track::default();
    track.candidates[0] = vec![0, 240];
    track.candidates[0].extend((0..20).map(|i| 48000 + i * 240));
    track.finish();
    assert_eq!(track.hits, [Some(50280), None, None]);
}
#[test]
#[ignore = "uses the default microphone and system output for three seconds"]
fn live_audio_inputs() -> Result<()> {
    let content = SCShareableContent::get()?;
    let display = content.displays().into_iter().next().ok_or("No display")?;
    let filter = SCContentFilter::create()
        .with_display(&display)
        .with_excluding_applications(&[], &[])
        .build()?;
    let config = SCStreamConfiguration::new()
        .with_width(16)
        .with_height(16)
        .with_fps(1)
        .with_sample_rate(48000)
        .with_channel_count(2)
        .with_captures_audio(true)
        .with_captures_microphone(true)?;
    let config = match std::env::var("STREAMSTUDIO_TEST_MIC") {
        Ok(id) => config.with_microphone_capture_device_id(&id)?,
        Err(_) => config,
    };
    let mut stream = SCStream::new(&filter, &config)?;
    let (tx, rx) = mpsc::sync_channel(64);
    let drops = Arc::<AtomicU64>::default();
    for (index, kind) in [SCStreamOutputType::Audio, SCStreamOutputType::Microphone]
        .into_iter()
        .enumerate()
    {
        stream.add_output_handler(
            SoundHandler {
                tx: tx.clone(),
                index,
                drops: drops.clone(),
            },
            kind,
        )?;
    }
    let path = std::env::temp_dir().join(format!("StudioTone-{}.wav", std::process::id()));
    use std::io::Write;
    stream.start_capture()?;
    std::fs::File::create_new(&path)?.write_all(&reference())?;
    let player = thread::spawn(move || {
        thread::sleep(Duration::from_millis(650));
        let result = Command::new("/usr/bin/afplay").arg(&path).status();
        let _ = std::fs::remove_file(path);
        result
    });
    let mut delays: [Vec<i64>; 2] = Default::default();
    let mut tracks = [Track::default(), Track::default()];
    let mut bus = Bus {
        filters: Default::default(),
        chains: Default::default(),
        channels: Default::default(),
        clocks: Default::default(),
    };
    for channel in bus.channels.iter() {
        channel.set(1., 0)
    }
    let mut mixer = Mixer::default();
    let mut scratch = Vec::new();
    let start = Instant::now();
    let base = ticks(CMClock::host_time_clock().time())?;
    let mut cursor = 0;
    while start.elapsed() < Duration::from_secs(3) {
        if let Ok(packet) = rx.recv_timeout(Duration::from_millis(20)) {
            let index = packet.1;
            let pts = ticks(packet.0.presentation_timestamp())? - base;
            delays[index].push(ticks(CMClock::host_time_clock().time())? - base - pts);
            let rate = packet
                .0
                .format_description()
                .and_then(|d| d.audio_sample_rate())
                .ok_or("No sample rate")? as u32;
            mix_packet(&mut bus, &mut mixer, None, packet, base, &mut scratch)?;
            let now = ticks(CMClock::host_time_clock().time())? - base;
            while cursor + TICKS <= now - DELAY * TICKS {
                mixer.render(&mut [0; BLOCK * 4]);
                cursor += TICKS;
            }
            let width = rate as usize / 200;
            for (i, slice) in scratch.chunks_exact(width).enumerate() {
                tracks[index].observe(pts + (i * width * RATE / rate as usize) as i64, rate, slice);
            }
        }
    }
    stream.stop_capture()?;
    assert!(player.join().map_err(|_| "Playback failed")??.success());
    for (i, values) in delays.iter_mut().enumerate() {
        values.sort_unstable();
        if let Some(peak) = values.last() {
            println!(
                "input={i} packets={} lag_ms p50={} p99={} max={}",
                values.len(),
                values[values.len() / 2] / 48,
                values[values.len() * 99 / 100] / 48,
                peak / 48
            );
        }
    }
    for track in &mut tracks {
        track.finish()
    }
    let [a, b] = tracks;
    for (name, t) in [("system", &a), ("mic", &b)] {
        println!("peak_db={}", t.peak - 100.);
        println!(
            "{name} windows={} rate={} range_ms={}..{} markers_ms={:?}",
            t.count,
            t.rate,
            t.first / 48,
            t.end / 48,
            t.hits.map(|v| v.map(|p| p / 48))
        );
    }
    let overlap = a.end.min(b.end) - a.first.max(b.first);
    println!(
        "overlap_ms={} queue_drops={}",
        overlap / 48,
        drops.load(Ordering::Relaxed)
    );
    assert!(
        overlap > 96000,
        "Missing two seconds of overlapping input timestamps"
    );
    assert_eq!(drops.load(Ordering::Relaxed), 0);
    assert_eq!(mixer.early, 0);
    let offsets: Vec<_> = a
        .hits
        .into_iter()
        .zip(b.hits)
        .filter_map(|(x, y)| Some((y? - x?) as f64 / 48.))
        .collect();
    println!("acoustic offsets_ms={offsets:?}");
    assert!(
        a.hits.iter().all(Option::is_some),
        "System reference missing"
    );
    if offsets.len() != 3 {
        println!("Acoustic offset unavailable. The microphone did not detect all markers.");
        if std::env::var_os("STREAMSTUDIO_REQUIRE_LOOPBACK").is_some() {
            return Err("Incomplete acoustic loopback".into());
        }
    } else {
        assert!(
            offsets.iter().all(|v| v.abs() < 20.),
            "Acoustic offset exceeds 20 ms"
        );
    }
    Ok(())
}

#[test]
#[ignore = "uses the default microphone without playback or saving audio"]
fn live_microphone_filters() -> Result<()> {
    let display = SCShareableContent::get()?
        .displays()
        .into_iter()
        .next()
        .ok_or("No display")?;
    let filter = SCContentFilter::create()
        .with_display(&display)
        .with_excluding_applications(&[], &[])
        .build()?;
    let config = SCStreamConfiguration::new()
        .with_width(16)
        .with_height(16)
        .with_fps(1)
        .with_captures_audio(false)
        .with_captures_microphone(true)?;
    let mut stream = SCStream::new(&filter, &config)?;
    let (tx, rx) = mpsc::sync_channel(64);
    let drops = Arc::<AtomicU64>::default();
    stream.add_output_handler(
        SoundHandler {
            tx,
            index: 1,
            drops: drops.clone(),
        },
        SCStreamOutputType::Microphone,
    )?;
    let mut bus = Bus {
        filters: Default::default(),
        chains: Default::default(),
        channels: Default::default(),
        clocks: Default::default(),
    };
    let mut mixer = Mixer::default();
    let mut scratch = Vec::new();
    let mut fx = Chain::default();
    let mut noise = Chain::default();
    let mut suppressed = 0;
    let mut signal = 0f32;
    let settings = Settings {
        denoise: true,
        gate: Some((-30., -38., 150)),
        compressor: Some((-18., 4., 4.)),
        limiter: Some(-3.),
    };
    let mut frames = 0;
    let mut rate = 0;
    let mut dry = 0f32;
    let mut wet = 0f32;
    let mut changed = 0;
    stream.start_capture()?;
    let start = Instant::now();
    let base = ticks(CMClock::host_time_clock().time())?;
    let speech_test = std::env::var_os("STREAMSTUDIO_SPEECH_TEST").is_some();
    let seconds = if speech_test { 15 } else { 6 };
    while start.elapsed() < Duration::from_secs(seconds) {
        if let Ok(packet) = rx.recv_timeout(Duration::from_millis(40)) {
            rate = packet
                .0
                .format_description()
                .and_then(|d| d.audio_sample_rate())
                .ok_or("Missing rate")? as u32;
            mix_packet(&mut bus, &mut mixer, None, packet, base, &mut scratch)?;
            frames += scratch.len();
            let original = scratch.clone();
            let mut speech = original.clone();
            noise.process(
                Settings {
                    denoise: true,
                    ..Default::default()
                },
                rate,
                &mut speech,
            );
            for (a, b) in original.iter().zip(speech) {
                assert!(b[0].is_finite());
                signal = signal.max(b[0].abs());
                suppressed += usize::from(*a != b);
            }
            fx.process(settings, rate, &mut scratch);
            for (a, b) in original.iter().zip(&scratch) {
                dry = dry.max(a[0].abs());
                wet = wet.max(b[0].abs());
                changed += usize::from(a != b);
                assert!(b.iter().all(|v| v.is_finite() && v.abs() <= 0.708));
            }
        }
    }
    stream.stop_capture()?;
    println!("rnnoise changed={suppressed} peak={signal:.6}");
    assert!(suppressed > 0 && signal > 0.);
    println!(
        "mic rate={rate} frames={frames} changed={changed} peak_in={dry:.6} peak_out={wet:.6} drops={}",
        drops.load(Ordering::Relaxed)
    );
    assert!(
        matches!(rate, 44100 | 48000)
            && frames > rate as usize * (seconds as usize - 1)
            && changed > 0
    );
    if speech_test {
        assert!(wet > 0., "Speech did not open the gate");
    }
    assert_eq!(drops.load(Ordering::Relaxed), 0);
    Ok(())
}
