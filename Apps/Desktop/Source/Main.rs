use studio_engine::filters::Settings as FilterSettings;
use studio_macos::{
    calibration, capture, live_recorder, metal_preview, scene_renderer, video_sources,
};
#[path = "DesktopSettings.rs"]
mod desktop_settings;
#[tauri::command]
async fn microphones() -> Vec<(String, String)> {
    capture::microphones()
}
#[tauri::command]
async fn cameras() -> Result<Vec<video_sources::CameraInfo>> {
    video_sources::cameras()
}
// Keep the isolated WebView test away from the user's file dialogs.
#[cfg(debug_assertions)]
static TEST_PROFILE: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
#[tauri::command]
fn export_profile(data: String) -> Result<bool> {
    #[cfg(debug_assertions)]
    if ui_test_mode() {
        *TEST_PROFILE.lock().map_err(|_| "Profile unavailable")? = Some(data);
        return Ok(true);
    }
    studio_macos::profile_files::export(&data)
}
#[tauri::command]
fn import_profile() -> Result<Option<String>> {
    #[cfg(debug_assertions)]
    if ui_test_mode() {
        return Ok(TEST_PROFILE
            .lock()
            .map_err(|_| "Profile unavailable")?
            .clone());
    }
    studio_macos::profile_files::import()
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

#[cfg(not(target_os = "macos"))]
compile_error!("The first capture adapter requires macOS 15 or newer.");

use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Manager, State};

use studio_macos::session_control::{self, Active, OutputAction, OutputSettings, finish};
type Result<T> = std::result::Result<T, String>;

#[tauri::command]
fn copy_diagnostics(state: State<'_, Active>) -> Result<usize> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let active = state.is_active()?;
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
#[tauri::command]
async fn recover_recordings(
    app: tauri::AppHandle,
    folder: String,
    inspect_only: bool,
) -> Result<studio_macos::recovery::Report> {
    if ui_test_mode() {
        return Ok(Default::default());
    }
    let dir = app
        .path()
        .video_dir()
        .map_err(|e| e.to_string())?
        .join(recording_folder(&folder)?);
    if dir.is_symlink() {
        return Err("Use a local recording folder".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        studio_macos::recovery::recover(&dir, inspect_only).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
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
    let _main = objc2::MainThreadMarker::new().ok_or("Preview requires main thread")?;
    let ptr = window.ns_view().map_err(|_| "No native view")?;
    // SAFETY: the live WebView owns this NSView for the synchronous main-thread call.
    let view =
        unsafe { ptr.cast::<objc2_app_kit::NSView>().as_ref() }.ok_or("Missing native view")?;
    session_control::gpu_frame(&state, view, bounds)
}

#[tauri::command]
fn clear_preview() -> u32 {
    metal_preview::clear()
}

#[tauri::command]
fn audio_levels(state: State<'_, Active>) -> Result<session_control::AudioLevels> {
    session_control::audio_levels(&state)
}
#[tauri::command]
fn adjust_audio(state: State<'_, Active>, index: usize, gain: f32, delay: u32) -> Result<()> {
    session_control::adjust_audio(&state, index, gain, delay)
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
    state.start(|| {
        capture::Session::test_window(
            id,
            path,
            std::env::args()
                .any(|a| matches!(a.as_str(), "--live-display-test" | "--live-sync-test")),
            title,
        )
        .map_err(|e| e.to_string())
    })
}

struct TestWindow(Option<u32>);

#[tauri::command]
async fn calibration_clip(app: tauri::AppHandle) -> Result<std::path::PathBuf> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Active>();
        state.while_idle(|| {
            let path = output_path(&app, "Calibration", None)?;
            calibration::write(&path).map_err(|e| e.to_string())?;
            Ok(path)
        })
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
    let response = session_control::scene_action(&state, action)?;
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
    session_control::monitor_pcm(&state, enabled, inputs).map(tauri::ipc::Response::new)
}
#[tauri::command]
fn stream_failed(state: State<'_, Active>) -> Result<bool> {
    session_control::stream_failed(&state)
}
#[tauri::command]
async fn move_layer(
    state: State<'_, Active>,
    name: String,
    rect: scene_renderer::Rect,
    effects: Option<scene_renderer::Effects>,
) -> Result<()> {
    session_control::move_layer(&state, name, rect, effects)
}

#[tauri::command]
fn set_filters(state: State<'_, Active>, filters: [FilterSettings; 2]) -> Result<()> {
    session_control::set_filters(&state, filters)
}

#[tauri::command]
async fn change_output(
    app: tauri::AppHandle,
    state: State<'_, Active>,
    action: OutputAction,
    recording_folder: Option<String>,
) -> live_recorder::control::Reply {
    let rx = session_control::change_output(&state, action, || {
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
        Ok(path)
    })?;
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
    session_control::broadcast_status(&state)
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
    let mut output = output;
    if stream_only_probe() && output.broadcast.is_none() {
        return Err("Stream-only probe requires a local RTMP listener".into());
    }
    output.record = output.record && !stream_only_probe();

    if layer_probe()
        && std::env::var_os("STREAMSTUDIO_MATCH_PROFILES").is_some()
        && let Some(b) = &mut output.broadcast
    {
        b.bitrate = output.recording_kbps.unwrap_or(12000);
        b.dynamic = false;
        b.key_seconds = 2;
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
    session_control::start(
        &state,
        session_control::Start {
            target,
            output,
            gains,
            delays,
            layers,
            trace_errors: layer_probe(),
        },
        |folder| {
            if layer_probe() {
                Ok(std::env::temp_dir().join(format!("StudioLayers-{}.mp4", std::process::id())))
            } else {
                output_path(&app, "StreamStudio", folder)
            }
        },
    )
}

#[tauri::command]
async fn frame(state: State<'_, Active>) -> Result<tauri::ipc::Response> {
    session_control::frame(&state).map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn stop(state: State<'_, Active>) -> Result<Option<std::path::PathBuf>> {
    finish(&state)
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
            export_profile,
            recover_recordings,
            import_profile,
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
            if !state.idle() {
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
