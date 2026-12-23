use crate::{capture, live_recorder, metal_preview, scene_renderer};
use std::path::PathBuf;
use studio_engine::{
    filters::Settings as FilterSettings, publish::Options, session::Session, video_profile,
};
type Result<T> = std::result::Result<T, String>;
pub type Active = Session<capture::Session>;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLevels {
    levels: [[f32; 2]; 2],
    microphone_disconnected: bool,
}

pub fn audio_levels(state: &Active) -> Result<AudioLevels> {
    let guard = state.lock()?;
    let recording = guard.as_ref().and_then(|s| s.recording.as_ref());
    Ok(AudioLevels {
        levels: recording.map_or([[-100.; 2]; 2], live_recorder::Recording::meters),
        microphone_disconnected: recording
            .is_some_and(live_recorder::Recording::microphone_disconnected),
    })
}
pub fn adjust_audio(state: &Active, index: usize, gain: f32, delay: u32) -> Result<()> {
    let guard = state.lock()?;
    guard
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .ok_or("Recording inactive")?
        .adjust(index, gain, delay)
}
pub fn monitor_pcm(state: &Active, enabled: bool, inputs: Option<u8>) -> Result<Vec<u8>> {
    let slot = state.lock()?;
    let recording = slot
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .ok_or("Recording inactive")?;
    // Route 4 is the full program; bits 0 and 1 select individual inputs.
    let route = if enabled { inputs.unwrap_or(4) } else { 0 };
    if route > 4 {
        return Err("Invalid headphone route".into());
    }
    recording
        .listening
        .store(route, std::sync::atomic::Ordering::Release);
    let mut bytes = Vec::new();
    for (source, block) in recording.monitor.try_iter().take(6) {
        if enabled && source == route {
            bytes.extend_from_slice(&block)
        }
    }
    Ok(bytes)
}
pub fn stream_failed(state: &Active) -> Result<bool> {
    Ok(state
        .lock()?
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .is_some_and(|r| r.stream_failed.load(std::sync::atomic::Ordering::Acquire)))
}
pub fn move_layer(
    state: &Active,
    name: String,
    rect: scene_renderer::Rect,
    effects: Option<scene_renderer::Effects>,
) -> Result<()> {
    state
        .lock()?
        .as_ref()
        .and_then(|s| s.renderer.as_ref())
        .ok_or("Scene inactive")?
        .move_layer(name, rect, effects)
}
pub fn set_filters(state: &Active, filters: [FilterSettings; 2]) -> Result<()> {
    let slot = state.lock()?;
    let recording = slot
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .ok_or("Recording inactive")?;
    *recording
        .filters
        .lock()
        .map_err(|_| "Filters unavailable")? = filters.map(FilterSettings::normalized);
    Ok(())
}
pub fn broadcast_status(state: &Active) -> Result<(&'static str, u32, u32, u32)> {
    let slot = state.lock()?;
    let status = &slot
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .ok_or("Recording inactive")?
        .network;
    Ok((
        status.state(),
        status.rate.load(std::sync::atomic::Ordering::Acquire),
        status.attempts.load(std::sync::atomic::Ordering::Acquire),
        status.limit.load(std::sync::atomic::Ordering::Acquire),
    ))
}
pub fn frame(state: &Active) -> Result<Vec<u8>> {
    let slot = state.lock()?;
    let session = slot.as_ref().ok_or("Capture inactive")?;
    session.frame().map_err(|e| e.to_string())
}
pub fn scene_action(
    state: &Active,
    action: scene_renderer::Action,
) -> Result<std::sync::mpsc::Receiver<Result<()>>> {
    let response = state
        .lock()?
        .as_ref()
        .and_then(|s| s.renderer.as_ref())
        .ok_or("Scene inactive")?
        .action(action)?;
    Ok(response)
}
pub fn gpu_frame(
    state: &Active,
    view: &objc2_app_kit::NSView,
    bounds: metal_preview::Bounds,
) -> Result<bool> {
    let Some(slot) = state.try_lock()? else {
        return Ok(false);
    };
    slot.as_ref()
        .ok_or("Capture inactive")?
        .gpu_frame(view, bounds)
        .map_err(|e| e.to_string())
}
#[derive(serde::Deserialize)]
pub struct OutputSettings {
    #[serde(default)]
    pub profile: video_profile::VideoProfile,
    pub mic_device: Option<String>,
    pub recording_folder: Option<String>,
    pub recording_kbps: Option<u32>,
    pub record: bool,
    pub port: Option<u16>,
    pub broadcast: Option<Options>,
    pub filters: Option<[FilterSettings; 2]>,
}
#[derive(serde::Deserialize)]
pub enum OutputAction {
    Record(u32),
    Finish,
    Publish(Options),
    Disconnect,
}
pub fn change_output(
    state: &Active,
    action: OutputAction,
    record_path: impl FnOnce() -> Result<PathBuf>,
) -> Result<std::sync::mpsc::Receiver<live_recorder::control::Reply>> {
    use live_recorder::control::Command;
    let (reply, rx) = std::sync::mpsc::channel();
    {
        let mut slot = state.lock()?;
        let recording = slot
            .as_mut()
            .and_then(|s| s.recording.as_mut())
            .ok_or("Output inactive")?;
        let command = match action {
            OutputAction::Record(kbps) => {
                let path = record_path()?;
                Command::Record(path, kbps)
            }
            OutputAction::Finish => Command::Finish,
            OutputAction::Publish(opts) => {
                opts.target()?;
                recording.network = Default::default();
                Command::Publish(opts, recording.network.clone())
            }
            OutputAction::Disconnect => Command::Disconnect,
        };
        recording
            .commands
            .send((command, reply))
            .map_err(|_| "Encoder stopped")?;
    }
    Ok(rx)
}
pub struct Start {
    pub target: capture::Target,
    pub output: OutputSettings,
    pub gains: [Option<f32>; 2],
    pub delays: [u32; 2],
    pub layers: Vec<scene_renderer::Layer>,
    pub trace_errors: bool,
}
pub fn start(
    state: &Active,
    request: Start,
    record_path: impl FnOnce(Option<&str>) -> Result<PathBuf>,
) -> Result<()> {
    let Start {
        target,
        output,
        gains,
        delays,
        layers,
        trace_errors,
    } = request;
    let OutputSettings {
        profile,
        recording_folder,
        mic_device,
        recording_kbps,
        record,
        port,
        broadcast,
        filters,
    } = output;
    if let Some(b) = &broadcast {
        b.target()?;
    }
    if port.is_some_and(|p| p < 1024 || !record) {
        return Err("Use a local recording port from 1024 to 65535".into());
    }
    state.start(|| {
        let path = if record {
            Some(record_path(recording_folder.as_deref())?)
        } else {
            None
        };
        capture::Session::start(
            target,
            path,
            live_recorder::Inputs {
                trace_errors,
                profile: profile.validate()?,
                recording_kbps,
                port,
                broadcast,
                filters: filters
                    .map(|f| f.map(FilterSettings::normalized))
                    .unwrap_or_default(),
                system: gains[0],
                mic: gains[1],
                mic_device,
                delays,
                ..Default::default()
            },
            layers,
        )
        .map_err(|e| e.to_string())
    })
}
pub fn finish(state: &Active) -> Result<Option<PathBuf>> {
    state.stop(|session| session.stop().map_err(|e| e.to_string()))
}
