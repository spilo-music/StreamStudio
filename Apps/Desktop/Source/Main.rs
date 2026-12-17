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

fn output_path(app: &tauri::AppHandle, prefix: &str) -> Result<std::path::PathBuf> {
    let dir = app
        .path()
        .video_dir()
        .map_err(|e| e.to_string())?
        .join("StreamStudio");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    Ok(dir.join(format!("{prefix}-{timestamp}.mp4")))
}

#[tauri::command]
async fn calibration_clip(app: tauri::AppHandle) -> Result<std::path::PathBuf> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Active>();
        let guard = state.try_lock().map_err(|_| "Capture busy")?;
        if guard.is_some() {
            return Err("Stop capture before running the test".to_string());
        }
        let path = output_path(&app, "Calibration")?;
        calibration::write(&path).map_err(|e| e.to_string())?;
        Ok(path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn displays() -> Result<Vec<capture::Display>> {
    capture::displays().map_err(|e| e.to_string())
}

#[tauri::command]
async fn start(
    app: tauri::AppHandle,
    state: State<'_, Active>,
    id: u32,
    record: bool,
    audio: bool,
    microphone: bool,
) -> Result<()> {
    let mut slot = state.lock().map_err(|_| "Capture unavailable")?;
    if slot.is_some() {
        return Err("Stop the current capture first".into());
    }
    let path = if record {
        Some(output_path(&app, "StreamStudio")?)
    } else {
        None
    };
    *slot = Some(capture::Session::start(id, path, audio, microphone).map_err(|e| e.to_string())?);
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

fn main() -> tauri::Result<()> {
    let app = tauri::Builder::default()
        .manage(Active::default())
        .invoke_handler(tauri::generate_handler![
            calibration_clip,
            displays,
            start,
            frame,
            stop
        ])
        .build(tauri::generate_context!())?;
    app.run(|app, event| {
        if let tauri::RunEvent::ExitRequested { api, .. } = event {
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
