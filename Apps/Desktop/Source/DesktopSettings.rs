use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    AppHandle, Manager,
    ipc::Channel,
    tray::{MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[derive(Default)]
pub struct Preferences {
    confirm: AtomicBool,
}

#[derive(serde::Deserialize)]
pub struct Binding {
    action: String,
    accelerator: String,
}

fn shortcut(combo: &str) -> Option<Shortcut> {
    let (prefix, key) = combo.rsplit_once('+').unwrap_or(("", combo));
    // Never intercept ordinary typing when other applications have focus.
    if prefix.is_empty()
        && !key
            .strip_prefix('F')?
            .parse::<u8>()
            .is_ok_and(|n| (1..=24).contains(&n))
    {
        return None;
    }
    let mut parts = Vec::new();
    if !prefix.is_empty() {
        for modifier in prefix.split('+') {
            let name = match modifier {
                "Meta" => "Super",
                "Ctrl" | "Alt" | "Shift" => modifier,
                _ => return None,
            };
            if parts.contains(&name) {
                return None;
            }
            parts.push(name);
        }
    }
    parts.push(if key == " " { "Space" } else { key });
    parts.join("+").parse().ok()
}

#[tauri::command]
pub fn set_global_hotkeys(
    app: AppHandle,
    bindings: Vec<Binding>,
    events: Channel<String>,
) -> Result<Vec<String>, String> {
    let manager = app.global_shortcut();
    manager.unregister_all().map_err(|e| e.to_string())?;
    let mut failed = Vec::new();
    for Binding {
        action,
        accelerator,
    } in bindings
    {
        let Some(key) = shortcut(&accelerator) else {
            failed.push(action);
            continue;
        };
        let tx = events.clone();
        let name = action.clone();
        if manager.is_registered(key)
            || manager
                .on_shortcut(key, move |_, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        let _ = tx.send(name.clone());
                    }
                })
                .is_err()
        {
            failed.push(action)
        }
    }
    Ok(failed)
}

#[tauri::command]
pub fn set_app_preferences(
    app: AppHandle,
    confirm_exit: bool,
    show_tray_icon: bool,
    process_priority: String,
) -> Result<(), String> {
    crate::live_recorder::set_media_priority(&process_priority)?;
    app.state::<Preferences>()
        .confirm
        .store(confirm_exit, Ordering::Relaxed);
    const ID: &str = "studio";
    if !show_tray_icon {
        app.remove_tray_by_id(ID);
    } else if app.tray_by_id(ID).is_none() {
        let icon = app
            .default_window_icon()
            .ok_or("Missing application icon")?
            .clone();
        TrayIconBuilder::with_id(ID)
            .icon(icon)
            .tooltip("StreamStudio")
            .on_tray_icon_event(|tray, event| {
                if matches!(
                    event,
                    TrayIconEvent::Click {
                        button_state: MouseButtonState::Up,
                        ..
                    }
                ) && let Some(window) = tray.app_handle().get_webview_window("main")
                {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            })
            .build(&app)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn should_confirm(app: &AppHandle) -> bool {
    app.state::<Preferences>().confirm.load(Ordering::Relaxed)
}

pub fn approved() -> bool {
    use objc2_app_kit::{NSAlert, NSAlertSecondButtonReturn};
    use objc2_foundation::NSString;
    let Some(main) = objc2::MainThreadMarker::new() else {
        return false;
    };
    let alert = NSAlert::new(main);
    alert.setMessageText(&NSString::from_str("Quit StreamStudio?"));
    alert.setInformativeText(&NSString::from_str(
        "This will stop any active stream and finish the recording.",
    ));
    alert.addButtonWithTitle(&NSString::from_str("Cancel"));
    alert.addButtonWithTitle(&NSString::from_str("Quit"));
    alert.runModal() == NSAlertSecondButtonReturn
}

#[tauri::command]
pub fn test_preferences(app: AppHandle) -> Result<[bool; 3], String> {
    if !super::ui_test_mode() {
        return Err("Only available in UI tests".into());
    }
    let key = shortcut("Ctrl+Shift+Meta+F8").ok_or("Invalid test shortcut")?;
    Ok([
        app.global_shortcut().is_registered(key),
        app.tray_by_id("studio").is_some(),
        should_confirm(&app),
    ])
}

#[test]
fn shortcuts_keep_command_and_control_distinct() {
    assert_ne!(shortcut("Meta+M"), shortcut("Ctrl+M"));
    for combo in ["F9", "Ctrl+ ", "Alt+ArrowLeft", "Shift+Meta+K"] {
        assert!(shortcut(combo).is_some(), "{combo}")
    }
    for combo in ["M", "Shift+Shift+K", "Ctrl+", "F99", "Unknown+A"] {
        assert!(shortcut(combo).is_none(), "{combo}")
    }
}
