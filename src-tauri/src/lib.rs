//! Nook application entry point.
//!
//! Modules mirror the product's feature boundaries. Each module is
//! deliberately empty until its milestone lands, so later integration is
//! additive — no architectural rewrites:
//!
//! - `commands`  — Tauri command handlers, one file per feature area
//! - `music`     — GSMTC media session integration (Milestone 3)
//! - `clipboard` — clipboard monitoring + history (Milestone 4)
//! - `system`    — tray, single instance, global shortcuts (Milestone 2)
//! - `storage`   — SQLite pool management + migrations
//! - `state`     — shared application state containers

use tauri::Manager;

mod calendar;
mod clipboard;
mod commands;
mod music;
mod reminders;
mod settings;
mod shortcut;
mod state;
mod storage;
mod system;
pub mod watcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if argv.iter().any(|arg| arg == "--toggle") {
                system::toggle_from_shortcut(app);
            } else {
                system::show_main(app);
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(commands::updates::PendingUpdate::default())
        .on_window_event(system::handle_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::updates::check_for_update,
            commands::updates::install_update,
            commands::music::music_get_state,
            commands::music::music_play_pause,
            commands::music::music_next,
            commands::music::music_previous,
            commands::music::music_seek,
            commands::music::music_players,
            commands::music::music_select_player,
            commands::music::volume_get,
            commands::music::volume_set,
            commands::settings::settings_get,
            commands::settings::settings_set,
            commands::settings::shortcut_set,
            commands::snippets::snippets_get,
            commands::snippets::snippet_save,
            commands::snippets::snippet_delete,
            commands::snippets::snippet_copy,
            commands::clipboard::clipboard_paste,
            commands::clipboard::clipboard_open_link,
            commands::clipboard::clipboard_image_text,
            commands::calendar::calendar_feed,
            commands::calendar::reminders_get,
            commands::calendar::reminder_set,
            commands::calendar::reminder_delete,
            clipboard::capture::capture_status,
            clipboard::capture::toggle_capture,
            clipboard::capture::set_capture_shortcut,
            commands::clipboard::clipboard_get_entries,
            commands::clipboard::clipboard_copy,
            commands::clipboard::clipboard_toggle_pin,
            commands::clipboard::clipboard_delete,
            commands::clipboard::clipboard_clear,
            commands::clipboard::clipboard_images,
            commands::clipboard::clipboard_preview_image,
            commands::clipboard::clipboard_copy_image,
            commands::clipboard::clipboard_pin_image,
            commands::clipboard::clipboard_delete_image,
            commands::clipboard::clipboard_clear_images,
            commands::calendar::calendar_open_event,
            commands::calendar::calendar_get_entries,
            commands::calendar::calendar_save_entry,
            commands::calendar::calendar_delete_entry,
            commands::calendar::calendar_clear_entries,
        ])
        .setup(|app| {
            let connection = storage::init(app.handle())?;
            app.manage(settings::SettingsState(std::sync::Mutex::new(
                settings::Settings::load(&connection),
            )));
            app.manage(storage::Db(std::sync::Mutex::new(connection)));
            clipboard::capture::init(app.handle())?;
            system::setup(app)?;
            music::init(app.handle());
            clipboard::init(app.handle());
            reminders::init(app.handle());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
