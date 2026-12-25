//! Opt-in 2+2 benchmark. Generated inputs never open a camera or a display.
use super::*;
use crate::scene_renderer::{History, load_layers};
use apple_cf::{cm::CMClock, cv::CVPixelBufferPool};
use std::time::{Duration, Instant};

const MEASURE: u64 = 30;
const WARMUP: u64 = 2;

enum Feed {
    Display(History),
    Camera(Latest),
}
struct Pattern {
    pool: CVPixelBufferPool,
    feed: Feed,
    previous: Option<u64>,
    sent: u64,
}

impl Pattern {
    fn publish(&mut self, tick: u64, index: usize) -> Result<()> {
        let n = match self.feed {
            Feed::Display(_) => tick,
            Feed::Camera(_) => tick / 2,
        };
        if self.previous == Some(n) {
            return Ok(());
        }
        let frame = self
            .pool
            .create_pixel_buffer()
            .map_err(|_| "Pattern allocation failed")?;
        {
            let mut lock = frame.lock_read_write().map_err(|_| "Pattern lock failed")?;
            let stride = lock.bytes_per_row();
            let width = lock.width();
            let height = lock.height();
            // SAFETY: this new, packed BGRA surface is exclusively write-locked
            // until the complete frame has been painted and published.
            let bytes = unsafe { lock.as_slice_mut() }.ok_or("Missing pattern buffer")?;
            let row = &mut bytes[..stride];
            let x = (n as usize * (9 + index * 3)) % (width - 100);
            let base = [0xff204080_u32, 0xff207040, 0xff902030, 0xff806020][index];
            for (i, pixel) in row.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                let color = if (x..x + 100).contains(&i) {
                    0xffffffff
                } else {
                    base + ((i % 64) as u32 * 0x010101)
                };
                pixel.copy_from_slice(&color.to_ne_bytes());
            }
            let mut rows = 1;
            while rows < height {
                bytes.copy_within(..stride * rows.min(height - rows), rows * stride);
                rows *= 2;
            }
        }
        match &self.feed {
            Feed::Display(history) => history.push(frame),
            Feed::Camera(slot) => slot.publish(frame),
        }
        self.sent += 1;
        self.previous = Some(n);
        Ok(())
    }
}

fn generated(path: Option<PathBuf>, inputs: Inputs) -> Result<(Session, Vec<Pattern>)> {
    let ids = [
        "display-a",
        "display-b",
        "fixture-camera-a",
        "fixture-camera-b",
    ]
    .map(String::from);
    let mut screens = Screens::default();
    let mut patterns = Vec::new();
    for (i, id) in ids.iter().enumerate() {
        let (w, h, feed) = if i < 2 {
            let history = History::default();
            screens.insert(id.clone(), history.clone());
            (1920, 1080, Feed::Display(history))
        } else {
            (1280, 720, Feed::Camera(screens.camera_slot(id.clone())))
        };
        let pool = CVPixelBufferPool::create(w, h, u32::from_be_bytes(*b"BGRA"), 6)
            .map_err(|_| "Pattern pool unavailable")?;
        patterns.push(Pattern {
            pool,
            feed,
            previous: None,
            sent: 0,
        });
    }
    let (tx, errors) = mpsc::channel();
    let profile = inputs.profile;
    let (recording, video) = if path.is_some() || inputs.broadcast.is_some() {
        let (recorder, video) = Recording::create(None, path, profile.size(), inputs, tx.clone())?;
        (Some(recorder), Some(video))
    } else {
        (None, None)
    };
    let latest = Latest::default();
    let renderer = Renderer::spawn(
        load_layers(&ids),
        screens,
        latest.clone(),
        video,
        tx,
        profile,
    )?;
    Ok((
        Session {
            title: None,
            streams: vec![],
            renderer: Some(renderer),
            latest,
            recording,
            errors,
        },
        patterns,
    ))
}

fn devices() -> Result<[String; 4]> {
    let cams = crate::video_sources::cameras()?;
    let displays = displays()?;
    println!(
        "Available cameras={} displays={}",
        cams.len(),
        displays.len()
    );
    let ([a, b], [c, d]) = (displays.as_slice(), cams.as_slice()) else {
        return Err("Connect exactly two displays and two eligible cameras".into());
    };
    if a.id == b.id || c.id == d.id {
        return Err("Four separate devices required".into());
    }
    Ok([
        a.id.to_string(),
        b.id.to_string(),
        c.id.clone(),
        d.id.clone(),
    ])
}

#[test]
#[ignore = "Explicit local load test via Scripts/CheckLiveInputs.ts"]
fn four_live_inputs() -> Result<()> {
    let mode = std::env::var("STUDIO_LOAD_MODE")?;
    if mode == "inventory" {
        devices()?;
        return Ok(());
    }
    let hardware = match std::env::var("STUDIO_LOAD_SOURCE")?.as_str() {
        "hardware" => true,
        "generated" => false,
        _ => return Err("Select hardware or generated inputs".into()),
    };
    let (record, stream) = match mode.as_str() {
        "preview" => (false, false),
        "record" => (true, false),
        "stream" => (false, true),
        "dual" => (true, true),
        _ => return Err("Unknown load mode".into()),
    };
    let path = if record {
        Some(PathBuf::from(std::env::var("STUDIO_LOAD_FILE")?))
    } else {
        None
    };
    let port: u16 = std::env::var("STREAMSTUDIO_RTMP_TEST_PORT")?.parse()?;
    let inputs = Inputs {
        studio: true,
        recording_kbps: Some(12000),
        broadcast: stream.then(|| studio_engine::publish::Options {
            url: format!("rtmp://127.0.0.1:{port}/live"),
            key: "fixture".into(),
            bitrate: 4000,
            audio: 160,
            dynamic: false,
            key_seconds: 2,
            retries: 0,
            delay: 1,
        }),
        ..Default::default()
    };
    let (session, mut patterns) = if hardware {
        let layers = load_layers(&devices()?);
        (
            Session::start(Target::Studio, path.clone(), inputs, layers)?,
            vec![],
        )
    } else {
        generated(path.clone(), inputs)?
    };
    let clock = CMClock::host_time_clock();
    let start = Instant::now();
    let mut ready = None;
    let mut previews = 0;
    let mut previous = None;
    let mut gap = Duration::ZERO;
    let mut tick = 0;
    let (stop, shutdown) = mpsc::channel::<()>();
    let generator = (!patterns.is_empty()).then(|| {
        std::thread::spawn(move || {
            let mut tick = 0;
            while matches!(shutdown.try_recv(), Err(mpsc::TryRecvError::Empty)) {
                for (i, p) in patterns.iter_mut().enumerate() {
                    p.publish(tick, i).map_err(|e| e.to_string())?;
                }
                tick = (tick + 1).max((start.elapsed().as_secs_f64() * 60.) as u64);
                crate::timings::wait_until(start + Duration::from_secs_f64(tick as f64 / 60.));
            }
            Ok::<_, String>(patterns.into_iter().map(|p| p.sent).collect::<Vec<_>>())
        })
    });
    let result = (|| -> Result<()> {
        loop {
            if generator
                .as_ref()
                .is_some_and(|worker| worker.is_finished())
            {
                return Err("Pattern generator stopped early".into());
            }
            if let Ok(error) = session.errors.try_recv() {
                return Err(error.into());
            }
            let now = Instant::now();
            let live = !stream || session.recording.as_ref().unwrap().network.state() == "Live";
            let allowed = session
                .recording
                .as_ref()
                .is_none_or(|r| r.budget.allow(clock.time().convert_scale(48000).value));
            if allowed && session.latest.take().is_some() && live {
                let first = *ready.get_or_insert(now);
                if now.duration_since(first) >= Duration::from_secs(WARMUP)
                    && now.duration_since(first) < Duration::from_secs(WARMUP + MEASURE)
                {
                    if let Some(last) = previous {
                        gap = gap.max(now.duration_since(last));
                    }
                    previous = Some(now);
                    previews += 1;
                }
            }
            if let Some(first) = ready {
                if !live {
                    return Err("Lost local RTMP connection".into());
                }
                if now.duration_since(first) >= Duration::from_secs(WARMUP + MEASURE) {
                    break;
                }
            } else if start.elapsed() > Duration::from_secs(12) {
                return Err("No preview or local RTMP startup".into());
            }
            tick = (tick + 1).max((start.elapsed().as_secs_f64() * 60.) as u64);
            crate::timings::wait_until(start + Duration::from_secs_f64(tick as f64 / 60.));
        }
        Ok(())
    })();
    drop(stop);
    let output = session.stop()?;
    let sent = match generator {
        Some(worker) => worker.join().map_err(|_| "Pattern worker panicked")??,
        None => vec![],
    };
    result?;
    assert_eq!(output, path);
    if let Some(file) = output {
        println!("Live preview: {}", file.display());
    }
    if !record && !stream {
        crate::timings::report(previews);
    }
    println!(
        "Load {mode} preview_fps={:.2} max_gap_ms={:.1} feeds={:?}",
        previews as f64 / MEASURE as f64,
        gap.as_secs_f64() * 1000.,
        sent
    );
    assert!(previews > 0);
    Ok(())
}
