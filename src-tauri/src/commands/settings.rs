use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_global_shortcut::GlobalShortcutExt as _;

use crate::clipboard::{self, ClipboardState};
use crate::settings::{Settings, SettingsState};
use crate::storage::{now_ms, Db};
use crate::{reminders, shortcut, system, watcher};

#[derive(Serialize)]
pub struct Loaded {
    settings: Settings,
    shortcut: String,
}

#[tauri::command]
pub fn settings_get(state: State<SettingsState>) -> Loaded {
    Loaded {
        settings: state.0.lock().unwrap().clone(),
        shortcut: shortcut::load(),
    }
}

#[tauri::command]
pub fn settings_set(
    app: AppHandle,
    state: State<SettingsState>,
    clips: State<ClipboardState>,
    db: State<Db>,
    settings: Settings,
) -> Result<Settings, String> {
    let next = settings.validated()?;
    // Never hold the settings lock while taking another one: saving a clip
    // reads settings while holding the capture lock.
    next.save(&db.0.lock().unwrap())?;
    let previous = state.0.lock().unwrap().clone();
    if previous.remind_minutes != next.remind_minutes {
        reminders::reschedule(&db.0.lock().unwrap(), next.remind_minutes, now_ms() as i64)
            .map_err(|e| e.to_string())?;
    }
    *state.0.lock().unwrap() = next.clone();
    // Same lock order as the monitor: history, then database.
    let mut history = clips.history.lock().unwrap();
    clipboard::trim_history(&mut history, &db.0.lock().unwrap(), next.history_limit);
    let _ = app.emit("reminders:changed", ());
    Ok(next)
}

/// Off the main thread: it waits for the watcher process to let go.
#[tauri::command(async)]
pub fn shortcut_set(app: AppHandle, value: String) -> Result<(), String> {
    if shortcut::parse(&value).is_none() {
        return Err("Use Ctrl or Alt with a letter, a number or F1 to F12.".into());
    }
    let previous = shortcut::load();
    watcher::stop();
    std::thread::sleep(Duration::from_millis(250));
    // Only this one: the pause shortcut is registered too.
    let _ = app.global_shortcut().unregister(previous.as_str());
    let result = system::register_shortcut(&app, &value)
        .map_err(|_| "Something else already uses that shortcut.".to_string())
        .and_then(|()| shortcut::save(&value));
    if result.is_err() {
        let _ = app.global_shortcut().unregister(value.as_str());
        let _ = system::register_shortcut(&app, &previous);
    }
    system::ensure_watcher();
    result
}
