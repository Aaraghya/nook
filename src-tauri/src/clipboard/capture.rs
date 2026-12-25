use crate::storage::Db;
use rusqlite::Connection;
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;

#[derive(Clone, Serialize)]
pub struct Status {
    pub paused: bool,
    shortcut: String,
    available: bool,
    revision: u64,
}

pub(super) struct Capture {
    status: Status,
    pub epoch: u64,
    last: u32,
}

impl Capture {
    fn load(db: &Connection, sequence: u32) -> rusqlite::Result<Self> {
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS capture_settings (
            id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL, shortcut TEXT NOT NULL);
            INSERT OR IGNORE INTO capture_settings VALUES (1,0,'Ctrl+Shift+P');",
        )?;
        db.query_row(
            "SELECT paused,shortcut FROM capture_settings WHERE id=1",
            [],
            |row| {
                Ok(Self {
                    status: Status {
                        paused: row.get(0)?,
                        shortcut: row.get(1)?,
                        available: false,
                        revision: 0,
                    },
                    epoch: 0,
                    last: sequence,
                })
            },
        )
    }

    pub fn active(&self, epoch: u64) -> bool {
        !self.status.paused && self.epoch == epoch
    }

    pub fn pending(&self, sequence: u32) -> bool {
        !self.status.paused && sequence != 0 && sequence != self.last
    }

    pub fn accept(&mut self, epoch: u64, sequence: u32) -> bool {
        if !self.active(epoch) || !self.pending(sequence) {
            return false;
        }
        self.last = sequence;
        true
    }

    fn toggle(&mut self, db: &Connection, sequence: impl FnOnce() -> u32) -> rusqlite::Result<()> {
        let paused = !self.status.paused;
        db.execute("UPDATE capture_settings SET paused=?1 WHERE id=1", [paused])?;
        // Every transition invalidates unfinished reads and image decoding.
        self.last = sequence();
        self.epoch += 1;
        self.status.paused = paused;
        self.status.revision += 1;
        Ok(())
    }
}

/// `summon` is the shortcut that opens Nook, which pausing can't take.
fn valid(key: &str, summon: &str) -> bool {
    if key.is_empty() {
        return true;
    }
    let Some((mods, letter)) = key.rsplit_once('+') else {
        return false;
    };
    matches!(mods, "Ctrl+Shift" | "Ctrl+Alt" | "Alt+Shift")
        && letter.len() == 1
        && letter.as_bytes()[0].is_ascii_uppercase()
        && key != summon
}

fn register(app: &AppHandle, key: &str) -> bool {
    valid(key, &crate::shortcut::load())
        && (key.is_empty()
            || app
                .global_shortcut()
                .on_shortcut(key, |app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_from_system(app);
                    }
                })
                .is_ok())
}

pub fn init(app: &AppHandle) -> rusqlite::Result<()> {
    let db = app.state::<Db>();
    let mut capture = Capture::load(&db.0.lock().unwrap(), unsafe {
        GetClipboardSequenceNumber()
    })?;
    capture.status.available = register(app, &capture.status.shortcut);
    app.manage(Mutex::new(capture));
    Ok(())
}

#[tauri::command]
pub fn capture_status(app: AppHandle) -> Status {
    app.state::<Mutex<Capture>>().lock().unwrap().status.clone()
}

fn publish(app: &AppHandle, status: Status) {
    crate::system::show_capture_state(app, status.paused);
    let _ = app.emit("capture:changed", status);
}

pub fn toggle_from_system(app: &AppHandle) {
    if let Err(error) = toggle_capture(app.clone()) {
        let _ = app.emit("capture:error", error);
        crate::system::show_main(app);
    }
}

#[tauri::command]
pub fn toggle_capture(app: AppHandle) -> Result<(), &'static str> {
    let state = app.state::<Mutex<Capture>>();
    let mut capture = state.lock().unwrap();
    capture
        .toggle(&app.state::<Db>().0.lock().unwrap(), || unsafe {
            GetClipboardSequenceNumber()
        })
        .map_err(|_| "Couldn’t save capture settings. Capture state unchanged.")?;
    let status = capture.status.clone();
    drop(capture);
    publish(&app, status);
    Ok(())
}

#[tauri::command]
pub fn set_capture_shortcut(app: AppHandle, key: String) -> Result<(), &'static str> {
    if !valid(&key, &crate::shortcut::load()) {
        return Err("Use Ctrl+Shift, Ctrl+Alt or Alt+Shift with a letter that doesn’t open Nook.");
    }
    let state = app.state::<Mutex<Capture>>();
    let old = state.lock().unwrap().status.clone();
    if old.available && old.shortcut == key {
        return Ok(());
    }
    replace_binding(
        &old,
        &key,
        |value| register(&app, value),
        |value| app.global_shortcut().unregister(value).is_ok(),
        |value| {
            app.state::<Db>()
                .0
                .lock()
                .unwrap()
                .execute(
                    "UPDATE capture_settings SET shortcut=?1 WHERE id=1",
                    [value],
                )
                .is_ok()
        },
    )?;
    let mut capture = state.lock().unwrap();
    capture.status.shortcut = key;
    capture.status.available = true;
    capture.status.revision += 1;
    let status = capture.status.clone();
    drop(capture);
    publish(&app, status);
    Ok(())
}

fn replace_binding(
    old: &Status,
    key: &str,
    register: impl Fn(&str) -> bool,
    unregister: impl Fn(&str) -> bool,
    save: impl Fn(&str) -> bool,
) -> Result<(), &'static str> {
    // Reserve first, so Windows conflicts never displace the previous binding.
    if !key.is_empty() && !register(key) {
        return Err("Shortcut unavailable. Choose another combination.");
    }
    if !save(key) {
        if !key.is_empty() {
            unregister(key);
        }
        return Err("Couldn’t save shortcut.");
    }
    if old.available && !old.shortcut.is_empty() && !unregister(&old.shortcut) {
        if !key.is_empty() {
            unregister(key);
        }
        save(&old.shortcut);
        return Err("Couldn’t release the previous shortcut.");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unavailable_shortcut_keeps_previous_binding_and_off_survives_restart() {
        let db = Connection::open_in_memory().unwrap();
        let mut old = Capture::load(&db, 0).unwrap().status;
        old.available = true;
        assert_eq!(old.shortcut, "Ctrl+Shift+P");
        assert!(
            replace_binding(&old, "Ctrl+Alt+T", |_| false, |_| panic!(), |_| panic!()).is_err()
        );
        let save = |key: &str| {
            db.execute("UPDATE capture_settings SET shortcut=?1", [key])
                .is_ok()
        };
        replace_binding(&old, "Alt+Shift+K", |_| true, |k| k == old.shortcut, save).unwrap();
        old = Capture::load(&db, 0).unwrap().status;
        assert_eq!(old.shortcut, "Alt+Shift+K");
        old.available = true;
        replace_binding(&old, "", |_| panic!(), |k| k == "Alt+Shift+K", save).unwrap();
        assert!(Capture::load(&db, 0).unwrap().status.shortcut.is_empty());
    }
    #[test]
    fn pause_blocks_new_and_in_flight_copies_and_resume_skips_paused_data() {
        let db = Connection::open_in_memory().unwrap();
        let mut c = Capture::load(&db, 1).unwrap();
        assert!(c.accept(0, 2));
        c.toggle(&db, || 2).unwrap();
        assert!(!c.pending(3));
        assert!(!c.accept(0, 3));
        assert!(!c.active(0));
        assert!(Capture::load(&db, 3).unwrap().status.paused);
        c.toggle(&db, || 4).unwrap();
        assert!(!c.accept(0, 3));
        assert!(!c.accept(2, 4));
        assert!(c.accept(2, 5));
        assert!(!c.accept(2, 5));
        assert!(!Capture::load(&db, 4).unwrap().pending(4));
    }
    #[test]
    fn shortcuts_allow_disable_but_reserve_summon_and_reject_bare_keys() {
        for key in ["", "Ctrl+Shift+P", "Ctrl+Alt+N", "Alt+Shift+Z"] {
            assert!(valid(key, "Ctrl+Shift+N"));
        }
        for key in [
            "Ctrl+Shift+N",
            "P",
            "Ctrl+P",
            "Ctrl+Shift+",
            "Ctrl+Alt+AB",
            "Alt+Shift+1",
        ] {
            assert!(!valid(key, "Ctrl+Shift+N"));
        }
    }
}
