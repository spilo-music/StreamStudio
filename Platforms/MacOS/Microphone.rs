//! Keep microphone failures out of the screen and system audio stream.
use super::{Channel, Result, SoundHandler};
use screencapturekit::prelude::*;
use std::{
    sync::{Arc, atomic::Ordering, mpsc},
    thread,
    time::Duration,
};

struct Delegate(Arc<[Channel; 2]>);
impl SCStreamDelegateTrait for Delegate {
    fn did_stop_with_error(&self, _: screencapturekit::error::SCError) {
        self.0[1].disconnected.store(true, Ordering::Release);
    }
}

fn select(devices: Vec<AudioInputDevice>, requested: Option<&str>) -> Result<String> {
    devices
        .into_iter()
        .find(|d| requested.map_or(d.is_default, |id| id == d.id))
        .map(|d| d.id)
        .ok_or_else(|| {
            "Selected microphone unavailable. Select another device or mute the microphone.".into()
        })
}

pub(super) struct Microphone {
    stop: mpsc::Sender<()>,
    worker: Option<thread::JoinHandle<()>>,
}

impl Microphone {
    pub(super) fn start(
        requested: Option<&str>,
        handler: SoundHandler,
        channels: Arc<[Channel; 2]>,
    ) -> Result<Self> {
        // Resolve even the system default once. Never follow a change of input mid-session.
        let id = select(AudioInputDevice::list(), requested)?;
        let filter = crate::capture::Session::microphone_filter()?;
        let config = SCStreamConfiguration::new()
            .with_width(16)
            .with_height(16)
            .with_fps(1)
            .with_captures_audio(false)
            .with_captures_microphone(true)?
            .with_microphone_capture_device_id(&id)?;
        let mut stream = SCStream::new_with_delegate(&filter, &config, Delegate(channels.clone()))?;
        stream.add_output_handler(handler, SCStreamOutputType::Microphone)?;
        let (stop, shutdown) = mpsc::channel();
        let (ready, started) = mpsc::channel();
        let worker = thread::Builder::new()
            .name("StudioMicrophone".into())
            .spawn(move || {
                let result = stream.start_capture().map_err(|e| e.to_string());
                let running = result.is_ok();
                let _ = ready.send(result);
                if running {
                    watch(&channels[1], &id, shutdown, AudioInputDevice::list);
                    let _ = stream.stop_capture();
                }
            })?;
        let mic = Self {
            stop,
            worker: Some(worker),
        };
        started.recv()??;
        Ok(mic)
    }
}

impl Drop for Microphone {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

// ScreenCaptureKit can stop delivering packets without a delegate error.
// Silence is valid audio. Only device removal or a stream error latches the mute.
fn watch(
    channel: &Channel,
    id: &str,
    shutdown: mpsc::Receiver<()>,
    mut devices: impl FnMut() -> Vec<AudioInputDevice>,
) {
    while matches!(
        shutdown.recv_timeout(Duration::from_millis(500)),
        Err(mpsc::RecvTimeoutError::Timeout)
    ) {
        if channel.disconnected.load(Ordering::Acquire) || !devices().iter().any(|d| d.id == id) {
            channel.disconnected.store(true, Ordering::Release);
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn device(id: &str, is_default: bool) -> AudioInputDevice {
        AudioInputDevice {
            id: id.into(),
            name: "Same name".into(),
            is_default,
        }
    }

    #[test]
    fn pins_default_and_never_substitutes_a_missing_device() {
        let list = vec![device("usb", false), device("built-in", true)];
        assert_eq!(select(list.clone(), None).unwrap(), "built-in");
        assert_eq!(select(list.clone(), Some("usb")).unwrap(), "usb");
        assert!(select(list, Some("other")).is_err());
        assert!(select(vec![], None).is_err());
    }

    #[test]
    fn removal_latches_only_the_microphone_until_next_session() {
        let channels = Arc::<[Channel; 2]>::default();
        for channel in channels.iter() {
            channel.measure(&[[0.5; 2]; 32], 1.);
        }
        let (_stop, shutdown) = mpsc::channel();
        let mut polls = 0;
        watch(&channels[1], "usb", shutdown, || {
            polls += 1;
            match polls {
                1 => vec![device("usb", false), device("built-in", true)],
                2 => vec![device("built-in", true)],
                _ => panic!("must not reconnect automatically"),
            }
        });
        assert_eq!(polls, 2);
        assert!(channels[0].read()[0] > -100.);
        assert_eq!(channels[1].read(), [-100.; 2]);
        assert!(channels[1].disconnected.load(Ordering::Acquire));
        for _ in 0..2 {
            let next = Channel::default();
            let (stop, shutdown) = mpsc::channel();
            stop.send(()).unwrap();
            watch(&next, "usb", shutdown, || panic!("stopped session"));
            assert!(!next.disconnected.load(Ordering::Acquire));
        }
    }

    #[test]
    #[ignore = "Requires a local RTMP listener, Metal and microphone access at zero gain"]
    fn microphone_failure_during_dual_output() -> Result<()> {
        use crate::{
            capture::{Session, Target},
            live_recorder::Inputs,
            scene_renderer::test_movies,
        };
        let port: u16 = std::env::var("STREAMSTUDIO_RTMP_TEST_PORT")?.parse()?;
        let dir = std::env::temp_dir().join(format!("StudioMicFailure-{}", std::process::id()));
        std::fs::create_dir(&dir)?;
        let path = dir.join("Dual.mp4");
        let session = Session::start(
            Target::Studio,
            Some(path.clone()),
            Inputs {
                mic: Some(0.0),
                broadcast: Some(studio_engine::publish::Options {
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
            },
            test_movies(&dir)?,
        )?;
        let recording = session.recording.as_ref().unwrap();
        for _ in 0..100 {
            if recording.network.state() == "Live" {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        assert_eq!(recording.network.state(), "Live");
        thread::sleep(Duration::from_secs(2));
        assert!(!recording.microphone_disconnected());
        let before = path.metadata()?.len();
        Delegate(recording.channels.clone()).did_stop_with_error(
            screencapturekit::error::SCError::internal_error("Simulated microphone loss"),
        );
        thread::sleep(Duration::from_secs(4));
        assert!(recording.microphone_disconnected());
        assert_eq!(recording.meters()[1], [-100.; 2]);
        assert_eq!(recording.network.state(), "Live");
        assert!(path.metadata()?.len() > before);
        session.frame()?;
        assert_eq!(session.stop()?, Some(path.clone()));
        assert!(!path.with_extension("mp4.pending").exists());
        println!("Dual output {}", path.display());
        Ok(())
    }
}
