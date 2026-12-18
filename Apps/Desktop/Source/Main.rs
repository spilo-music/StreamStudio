#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/Aac.rs"]
mod aac;
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/ColorEffects.rs"]
mod color_effects;
#[path = "DesktopSettings.rs"]
mod desktop_settings;
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/MovieAudio.rs"]
mod movie_audio;
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/NetworkOutput.rs"]
mod network_output;
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/SceneRenderer.rs"]
mod scene_renderer;
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/FrameTimings.rs"]
mod timings;
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/VideoSources.rs"]
mod video_sources;
#[tauri::command]
async fn microphones() -> Vec<(String, String)> {
    screencapturekit::audio_devices::AudioInputDevice::list()
        .into_iter()
        .map(|d| (d.id, d.name))
        .collect()
}
#[tauri::command]
async fn cameras() -> Result<Vec<video_sources::CameraInfo>> {
    video_sources::cameras()
}
#[tauri::command]
fn pick_movie() -> Result<Option<String>> {
    if ui_test_mode() {
        return Ok(std::env::var_os("STREAMSTUDIO_UI_DIR").map(|dir| {
            std::path::PathBuf::from(dir)
                .join("Fixture.mov")
                .to_string_lossy()
                .into_owned()
        }));
    }
    video_sources::pick_movie()
}
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/MetalCompositor.rs"]
mod compositor;
#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/LiveRecorder.rs"]
mod live_recorder;
#[path = "../../../Platforms/MacOS/VideoProfile.rs"]
mod video_profile;

#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/MetalPreview.rs"]
mod metal_preview;

#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/Calibration.rs"]
mod calibration;

#[cfg(target_os = "macos")]
#[path = "../../../Platforms/MacOS/ScreenCapture.rs"]
mod capture;

#[cfg(not(target_os = "macos"))]
compile_error!("The first capture adapter requires macOS 15 or newer.");

use std::{
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, State};

type Active = Mutex<Option<capture::Session>>;
type Result<T> = std::result::Result<T, String>;

#[tauri::command]
fn copy_diagnostics(state: State<'_, Active>) -> Result<usize> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let active = state.lock().map_err(|_| "Capture unavailable")?.is_some();
    let report = format!(
        "StreamStudio {}\nOS: {}\nArchitecture: {}\nCapture active: {active}\n",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH
    );
    let mut child = Command::new("/usr/bin/pbcopy")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let result = child
        .stdin
        .take()
        .ok_or("Clipboard unavailable")?
        .write_all(report.as_bytes());
    let status = child.wait().map_err(|e| e.to_string())?;
    if result.is_err() || !status.success() {
        return Err("Cannot copy report".into());
    }
    Ok(report.len())
}

fn recording_folder(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty()
        || name.starts_with('.')
        || name.contains(['/', '\\', ':'])
        || name.chars().any(char::is_control)
    {
        return Err("Choose a folder name inside Movies.".into());
    }
    Ok(name)
}
#[test]
fn restrict_recording_folder() {
    assert_eq!(recording_folder(" My Clips ").unwrap(), "My Clips");
    for name in ["", "..", "/tmp", "../Clips", "D:\\Test", "A/B"] {
        assert!(recording_folder(name).is_err());
    }
}
fn output_path(
    app: &tauri::AppHandle,
    prefix: &str,
    folder: Option<&str>,
) -> Result<std::path::PathBuf> {
    let dir = if ui_test_mode() {
        std::path::PathBuf::from(
            std::env::var_os("STREAMSTUDIO_UI_DIR").ok_or("Missing test directory")?,
        )
    } else {
        app.path().video_dir().map_err(|e| e.to_string())?
    };
    let dir = dir.join(recording_folder(folder.unwrap_or("StreamStudio"))?);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    Ok(dir.join(format!("{prefix}-{timestamp}.mp4")))
}

#[tauri::command]
fn gpu_frame(
    window: tauri::WebviewWindow,
    state: State<'_, Active>,
    bounds: metal_preview::Bounds,
) -> Result<bool> {
    let slot = match state.try_lock() {
        Ok(slot) => slot,
        Err(std::sync::TryLockError::WouldBlock) => return Ok(false),
        Err(_) => return Err("Capture unavailable".into()),
    };
    slot.as_ref()
        .ok_or("Capture inactive")?
        .gpu_frame(&window, bounds)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_preview() -> u32 {
    metal_preview::clear()
}

#[tauri::command]
fn audio_levels(state: State<'_, Active>) -> Result<[[f32; 2]; 2]> {
    let guard = state.lock().map_err(|_| "Capture unavailable")?;
    Ok(guard
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .map_or([[-100.; 2]; 2], live_recorder::Recording::meters))
}
#[tauri::command]
fn adjust_audio(state: State<'_, Active>, index: usize, gain: f32, delay: u32) -> Result<()> {
    let guard = state.lock().map_err(|_| "Capture unavailable")?;
    guard
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .ok_or("Recording inactive")?
        .adjust(index, gain, delay)
}

#[tauri::command]
fn protect_window(window: tauri::WebviewWindow, enabled: bool) -> Result<()> {
    window
        .set_content_protected(enabled)
        .map_err(|e| e.to_string())
}

fn probe_mode() -> bool {
    cfg!(debug_assertions)
        && std::env::args().any(|a| {
            matches!(
                a.as_str(),
                "--live-layer-test"
                    | "--live-preview-test"
                    | "--live-display-test"
                    | "--live-sync-test"
            )
        })
}

#[tauri::command]
async fn layer_fixture() -> Result<Option<std::path::PathBuf>> {
    if !layer_probe() {
        return Ok(None);
    }
    let cameras = video_sources::cameras()?;
    println!("Available cameras: {}", cameras.len());
    if video_sources::Camera::open("").is_ok() {
        return Err("Empty camera accepted".into());
    }
    let path = std::env::temp_dir().join(format!("StudioFixture-{}.mp4", std::process::id()));
    calibration::write(&path).map_err(|e| e.to_string())?;
    Ok(Some(path))
}
fn stream_only_probe() -> bool {
    layer_probe() && std::env::var_os("STREAMSTUDIO_STREAM_ONLY").is_some()
}
fn screen_layer_probe() -> bool {
    layer_probe() && std::env::var_os("STREAMSTUDIO_SCREEN_LAYER").is_some()
}
fn layer_probe() -> bool {
    cfg!(debug_assertions) && std::env::args().any(|a| a == "--live-layer-test")
}
#[tauri::command]
fn studio_probe_port() -> Option<u16> {
    if layer_probe() {
        std::env::var("STREAMSTUDIO_TEST_PORT").ok()?.parse().ok()
    } else {
        None
    }
}
#[tauri::command]
fn rtmp_probe_port() -> Option<u16> {
    if layer_probe() {
        std::env::var("STREAMSTUDIO_RTMP_TEST_PORT")
            .ok()?
            .parse()
            .ok()
    } else {
        None
    }
}
#[tauri::command]
fn live_probe() -> u32 {
    if !probe_mode() {
        return 0;
    }
    std::env::var("STREAMSTUDIO_TEST_SECONDS")
        .ok()
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(4)
        .clamp(4, if layer_probe() { 28800 } else { 120 })
        * 1000
}

#[tauri::command]
fn probe_done(
    app: tauri::AppHandle,
    frames: u32,
    presented: u32,
    readings: u32,
    success: bool,
    message: String,
) {
    if probe_mode() {
        println!("Studio meter readings: {readings}");
        println!("Live preview: {frames} Metal submissions, {presented} presented. {message}");
        app.exit(
            if success
                && presented > 0
                && (readings > 0 || !std::env::args().any(|a| a == "--live-sync-test"))
                && (message.ends_with(".mp4") || stream_only_probe())
            {
                0
            } else {
                1
            },
        );
    }
}

#[tauri::command]
async fn start_probe(
    app: tauri::AppHandle,
    state: State<'_, Active>,
    title: Option<Vec<u8>>,
) -> Result<()> {
    let mut slot = state.lock().map_err(|_| "Capture unavailable")?;
    if slot.is_some() {
        return Err("Capture already running".into());
    }
    let id = app
        .state::<TestWindow>()
        .0
        .ok_or("Test window unavailable")?;
    let path = std::env::temp_dir().join(format!(
        "StreamStudioLive-{}-{}.mp4",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_millis()
    ));
    *slot = Some(
        capture::Session::test_window(
            id,
            path,
            std::env::args()
                .any(|a| matches!(a.as_str(), "--live-display-test" | "--live-sync-test")),
            title,
        )
        .map_err(|e| e.to_string())?,
    );
    Ok(())
}

struct TestWindow(Option<u32>);

#[tauri::command]
async fn calibration_clip(app: tauri::AppHandle) -> Result<std::path::PathBuf> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Active>();
        let guard = state.try_lock().map_err(|_| "Capture busy")?;
        if guard.is_some() {
            return Err("Stop capture before running the test".to_string());
        }
        let path = output_path(&app, "Calibration", None)?;
        calibration::write(&path).map_err(|e| e.to_string())?;
        Ok(path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn capture_windows() -> Result<Vec<capture::WindowChoice>> {
    capture::windows().map_err(|e| e.to_string())
}

#[tauri::command]
async fn displays() -> Result<Vec<capture::Display>> {
    capture::displays().map_err(|e| e.to_string())
}

#[tauri::command]
async fn scene_action(state: State<'_, Active>, action: scene_renderer::Action) -> Result<()> {
    let response = state
        .lock()
        .map_err(|_| "Capture unavailable")?
        .as_ref()
        .and_then(|s| s.renderer.as_ref())
        .ok_or("Scene inactive")?
        .action(action)?;
    tauri::async_runtime::spawn_blocking(move || {
        response
            .recv()
            .map_err(|_| "Renderer stopped".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn monitor_pcm(
    state: State<'_, Active>,
    enabled: bool,
    inputs: Option<u8>,
) -> Result<tauri::ipc::Response> {
    let slot = state.lock().map_err(|_| "Capture unavailable")?;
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
    Ok(tauri::ipc::Response::new(bytes))
}
#[tauri::command]
fn stream_failed(state: State<'_, Active>) -> Result<bool> {
    Ok(state
        .lock()
        .map_err(|_| "Capture unavailable")?
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .is_some_and(|r| r.stream_failed.load(std::sync::atomic::Ordering::Acquire)))
}
#[tauri::command]
async fn move_layer(
    state: State<'_, Active>,
    name: String,
    rect: scene_renderer::Rect,
    effects: Option<scene_renderer::Effects>,
) -> Result<()> {
    state
        .lock()
        .map_err(|_| "Capture unavailable")?
        .as_ref()
        .and_then(|s| s.renderer.as_ref())
        .ok_or("Scene inactive")?
        .move_layer(name, rect, effects)
}
#[derive(serde::Deserialize)]
struct OutputSettings {
    #[serde(default)]
    profile: video_profile::VideoProfile,
    mic_device: Option<String>,
    recording_folder: Option<String>,
    recording_kbps: Option<u32>,
    record: bool,
    port: Option<u16>,
    broadcast: Option<network_output::Options>,
    filters: Option<[FilterSettings; 2]>,
}
#[derive(serde::Deserialize)]
struct FilterSettings {
    denoise: bool,
    gate: Option<(f32, f32, u32)>,
    compressor: Option<(f32, f32, f32)>,
    limiter: Option<f32>,
}
impl FilterSettings {
    fn settings(self) -> studio_engine::filters::Settings {
        studio_engine::filters::Settings {
            denoise: self.denoise,
            gate: self
                .gate
                .map(|(o, c, h)| (o.clamp(-60., 0.), c.clamp(-60., 0.), h.min(1000))),
            compressor: self
                .compressor
                .map(|(t, r, g)| (t.clamp(-60., 0.), r.clamp(1., 32.), g.clamp(-32., 32.))),
            limiter: self.limiter.map(|t| t.clamp(-60., 0.)),
        }
    }
}
#[tauri::command]
fn set_filters(state: State<'_, Active>, filters: [FilterSettings; 2]) -> Result<()> {
    let slot = state.lock().map_err(|_| "Capture unavailable")?;
    let recording = slot
        .as_ref()
        .and_then(|s| s.recording.as_ref())
        .ok_or("Recording inactive")?;
    *recording
        .filters
        .lock()
        .map_err(|_| "Filters unavailable")? = filters.map(FilterSettings::settings);
    Ok(())
}
#[derive(serde::Deserialize)]
enum OutputAction {
    Record(u32),
    Finish,
    Publish(network_output::Options),
    Disconnect,
}

#[tauri::command]
async fn change_output(
    app: tauri::AppHandle,
    state: State<'_, Active>,
    action: OutputAction,
    recording_folder: Option<String>,
) -> live_recorder::control::Reply {
    use live_recorder::control::Command;
    let (reply, rx) = std::sync::mpsc::channel();
    {
        let mut slot = state.lock().map_err(|_| "Capture unavailable")?;
        let recording = slot
            .as_mut()
            .and_then(|s| s.recording.as_mut())
            .ok_or("Output inactive")?;
        let command = match action {
            OutputAction::Record(kbps) => {
                let path = if layer_probe() {
                    std::env::temp_dir().join(format!(
                        "StudioSegment-{}-{}.mp4",
                        std::process::id(),
                        SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .map_err(|e| e.to_string())?
                            .as_millis()
                    ))
                } else {
                    output_path(&app, "StreamStudio", recording_folder.as_deref())?
                };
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
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv().map_err(|_| "Encoder stopped".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn split_probe() -> bool {
    layer_probe() && std::env::var_os("STREAMSTUDIO_SPLIT_TEST").is_some()
}
#[tauri::command]
fn broadcast_status(state: State<'_, Active>) -> Result<(&'static str, u32, u32, u32)> {
    let slot = state.lock().map_err(|_| "Capture unavailable")?;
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
#[tauri::command]
async fn start(
    app: tauri::AppHandle,
    state: State<'_, Active>,
    target: capture::Target,
    output: OutputSettings,
    gains: [Option<f32>; 2],
    delays: [u32; 2],
    layers: Vec<scene_renderer::Layer>,
) -> Result<()> {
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
    if stream_only_probe() && broadcast.is_none() {
        return Err("Stream-only probe requires a local RTMP listener".into());
    }
    let record = record && !stream_only_probe();
    let mut broadcast = broadcast;
    if layer_probe()
        && std::env::var_os("STREAMSTUDIO_MATCH_PROFILES").is_some()
        && let Some(b) = &mut broadcast
    {
        b.bitrate = recording_kbps.unwrap_or(12000);
        b.dynamic = false;
        b.key_seconds = 2;
    }
    if let Some(b) = &broadcast {
        b.target()?;
    }
    if port.is_some_and(|p| p < 1024 || !record) {
        return Err("Use a local recording port from 1024 to 65535".into());
    }
    let mut slot = state.lock().map_err(|_| "Capture unavailable")?;
    if slot.is_some() {
        return Err("Stop the current capture first".into());
    }
    let mut layers = layers;
    let target = if screen_layer_probe() {
        let id = app.state::<TestWindow>().0.ok_or("Missing test pattern")?;
        let base = layers
            .iter_mut()
            .find(|l| l.name == "Base")
            .ok_or("Missing base layer")?;
        base.kind = scene_renderer::Kind::Screen;
        base.value.clear();
        capture::Target::TestDisplay(id)
    } else {
        target
    };
    let path = if record && layer_probe() {
        Some(std::env::temp_dir().join(format!("StudioLayers-{}.mp4", std::process::id())))
    } else if record {
        Some(output_path(
            &app,
            "StreamStudio",
            recording_folder.as_deref(),
        )?)
    } else {
        None
    };
    *slot = Some(
        capture::Session::start(
            target,
            path,
            live_recorder::Inputs {
                profile: profile.validate()?,
                recording_kbps,
                port,
                broadcast,
                filters: filters
                    .map(|f| f.map(FilterSettings::settings))
                    .unwrap_or_default(),
                system: gains[0],
                mic: gains[1],
                mic_device,
                delays,
                ..Default::default()
            },
            layers,
        )
        .map_err(|e| e.to_string())?,
    );
    Ok(())
}

#[tauri::command]
async fn frame(state: State<'_, Active>) -> Result<tauri::ipc::Response> {
    let slot = state.lock().map_err(|_| "Capture unavailable")?;
    let session = slot.as_ref().ok_or("Capture inactive")?;
    session
        .frame()
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn stop(state: State<'_, Active>) -> Result<Option<std::path::PathBuf>> {
    finish(&state)
}

fn finish(state: &Active) -> Result<Option<std::path::PathBuf>> {
    let mut guard = state.lock().map_err(|_| "Capture unavailable")?;
    match guard.take() {
        Some(session) => session.stop().map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

fn ui_test_mode() -> bool {
    cfg!(debug_assertions) && std::env::args().any(|arg| arg == "--ui-test")
}

#[tauri::command]
fn ui_test_done(app: tauri::AppHandle, failure: Option<String>) {
    if ui_test_mode() {
        if let Some(reason) = failure {
            eprintln!("UI test failed: {reason}");
            app.exit(1);
        } else {
            println!("StreamStudio UI checks passed");
            app.exit(0);
        }
    }
}

fn main() -> tauri::Result<()> {
    let context = tauri::generate_context!();
    let builder = tauri::Builder::default();
    #[cfg(debug_assertions)]
    let (builder, context) = if ui_test_mode() {
        let mut context = context;
        for window in &mut context.config_mut().app.windows {
            window.incognito = true;
        }
        let port = std::env::var("STREAMSTUDIO_UI_PORT")
            .ok()
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or_default();
        let record_first = std::env::var_os("STREAMSTUDIO_RECORD_FIRST").is_some();
        let tls = std::env::var_os("STREAMSTUDIO_UI_TLS").is_some();
        let outage = std::env::var_os("STREAMSTUDIO_UI_OUTAGE").is_some();
        // Only numbers are embedded in the isolated test WebView.
        let profile: Vec<u32> = std::env::var("STREAMSTUDIO_UI_PROFILE")
            .unwrap_or_default()
            .split(',')
            .filter_map(|s| s.parse().ok())
            .collect();
        let script = format!(
            "window.uiOutputs = {{port:{port}, recordFirst:{record_first}, tls:{tls},outage:{outage},profile:{profile:?}}};\n{}",
            include_str!("UiChecks.js")
        );
        let plugin = tauri::plugin::Builder::<tauri::Wry>::new("ui-test")
            .js_init_script(script)
            .build();
        (builder.plugin(plugin), context)
    } else {
        (builder, context)
    };
    let app = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(desktop_settings::Preferences::default())
        .on_window_event(|window, event| {
            if window.label() == "main"
                && let tauri::WindowEvent::CloseRequested { api, .. } = event
                && desktop_settings::should_confirm(window.app_handle())
            {
                api.prevent_close();
                if desktop_settings::approved() {
                    window.app_handle().exit(0)
                }
            }
        })
        .manage(Active::default())
        .setup(|app| {
            if cfg!(debug_assertions)
                && let Some(name) = std::env::args()
                    .find_map(|s| s.strip_prefix("--camera-test=").map(str::to_owned))
            {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    let result = objc2::rc::autoreleasepool(|_| video_sources::probe_camera(&name));
                    if let Err(e) = &result {
                        eprintln!("Camera test: {e}")
                    }
                    handle.exit(i32::from(result.is_err()));
                });
            }
            let mut id = None;
            if probe_mode() {
                let main = app
                    .get_webview_window("main")
                    .ok_or("Missing preview window")?;
                if live_probe() <= 120000 {
                    main.set_always_on_top(true)?;
                    main.set_focus()?;
                }
                // A suspended WebView cannot deliver the test timer. Bound debug
                // recordings even if the UI never sends probe_done.
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(
                        u64::from(live_probe()) + 20000,
                    ));
                    eprintln!("Debug capture timed out");
                    handle.exit(1);
                });
            }
            if probe_mode() && (!layer_probe() || screen_layer_probe()) {
                let window = tauri::WebviewWindowBuilder::new(
                    app,
                    "pattern",
                    tauri::WebviewUrl::App("Pattern.html".into()),
                )
                .title("StreamStudio Test Pattern")
                .decorations(false)
                .shadow(false)
                .focused(false)
                .always_on_top(true)
                .inner_size(640., 360.)
                .position(30., 60.)
                .resizable(false)
                .build()?;
                // SAFETY: setup runs on AppKit's main thread and the window is alive.
                let native = unsafe { &*window.ns_window()?.cast::<objc2_app_kit::NSWindow>() };
                id = Some(native.windowNumber().try_into()?);
            }
            app.manage(TestWindow(id));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop_settings::test_preferences,
            desktop_settings::set_global_hotkeys,
            desktop_settings::set_app_preferences,
            ui_test_done,
            copy_diagnostics,
            protect_window,
            audio_levels,
            adjust_audio,
            gpu_frame,
            clear_preview,
            live_probe,
            studio_probe_port,
            rtmp_probe_port,
            layer_fixture,
            probe_done,
            start_probe,
            calibration_clip,
            microphones,
            cameras,
            pick_movie,
            capture_windows,
            displays,
            start,
            move_layer,
            scene_action,
            monitor_pcm,
            stream_failed,
            set_filters,
            change_output,
            split_probe,
            broadcast_status,
            frame,
            stop
        ])
        .build(context)?;
    app.run(|app, event| {
        if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
            if code.is_none()
                && desktop_settings::should_confirm(app)
                && !desktop_settings::approved()
            {
                api.prevent_exit();
                return;
            }
            let state = app.state::<Active>();
            if !matches!(state.try_lock(),Ok(slot) if slot.is_none()) {
                api.prevent_exit();
                let handle = app.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    if let Err(error) = finish(&handle.state::<Active>()) {
                        eprintln!("{error}")
                    }
                    handle.exit(0);
                });
            }
        }
    });
    Ok(())
}
