use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use rusqlite::{Connection, Row};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::System::DataExchange::{
    CloseClipboard, GetClipboardSequenceNumber, OpenClipboard,
};
use windows::Win32::System::Threading::GetCurrentProcessId;

use crate::settings::SettingsState;
use crate::storage::Db;
use rich_text::{Formats, Snapshot};

#[cfg(test)]
mod rich_tests;
pub(crate) mod rich_text;
mod rtf;

pub(crate) mod capture;
mod image_source;
pub(crate) mod images;
pub(crate) mod ocr;
mod pixels;
pub(crate) mod win32;

const CLIPBOARD_EVENT: &str = "clipboard:new";
const MAX_ENTRY_CHARS: usize = 100_000;
const POLL_INTERVAL_MS: u64 = 500;
const OPEN_ATTEMPTS: u32 = 3;
const OPEN_RETRY_DELAY_MS: u64 = 50;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardEntry {
    pub id: String,
    pub content: String,
    pub captured_at_ms: u64,
    pub pinned: bool,
}

pub struct ClipboardState {
    pub(crate) history: Mutex<Vec<ClipboardEntry>>,
}

fn row_to_entry(row: &Row) -> rusqlite::Result<ClipboardEntry> {
    Ok(ClipboardEntry {
        id: row.get::<_, i64>(0)?.to_string(),
        content: row.get(1)?,
        captured_at_ms: row.get::<_, i64>(2)?.max(0) as u64,
        pinned: row.get::<_, i64>(3)? != 0,
    })
}

pub(crate) fn sort_history(entries: &mut [ClipboardEntry]) {
    entries.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b.captured_at_ms.cmp(&a.captured_at_ms))
            .then_with(|| {
                let a_id = a.id.parse::<i64>().unwrap_or(0);
                let b_id = b.id.parse::<i64>().unwrap_or(0);
                b_id.cmp(&a_id)
            })
    });
}

pub fn load_entries(connection: &Connection) -> Result<Vec<ClipboardEntry>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, content, captured_at_ms, pinned
             FROM clipboard_entries
             ORDER BY pinned DESC, captured_at_ms DESC, id DESC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], row_to_entry)
        .map_err(|error| error.to_string())?;
    let mut entries = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    sort_history(&mut entries);
    Ok(entries)
}

#[cfg(test)]
fn insert_entry(connection: &Connection, content: &str, at: u64) -> Result<ClipboardEntry, String> {
    store_text(connection, content, at, &Formats::default())
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "clip already stored".into())
}

// Keep text as the history identity. A second copy with different formatting
// must not leave the old representation attached to the next paste.
fn store_text(
    connection: &Connection,
    content: &str,
    at: u64,
    formats: &Formats,
) -> rusqlite::Result<Option<ClipboardEntry>> {
    use rusqlite::{params, OptionalExtension};
    let tx = connection.unchecked_transaction()?;
    let existing: Option<(i64,bool)> = tx.query_row(
        "SELECT id,pinned FROM clipboard_entries WHERE content=?1 ORDER BY pinned DESC,id DESC LIMIT 1",
        [content],|row|Ok((row.get(0)?,row.get(1)?))).optional()?;
    if let Some((id, pinned)) = existing {
        // Never demote a pin or drop its formatting on a plain-text re-copy.
        if pinned && formats == &Formats::default() {
            return Ok(None);
        }
        let latest = pinned || tx.query_row(
            "SELECT id=?1 FROM clipboard_entries WHERE pinned=0 ORDER BY captured_at_ms DESC,id DESC LIMIT 1",
            [id],|row|row.get::<_,bool>(0))?;
        tx.execute("UPDATE clipboard_entries SET html=?1,rtf=?2 WHERE id=?3 AND (html IS NOT ?1 OR rtf IS NOT ?2)",
                params![formats.html,formats.rtf,id])?;
        if latest {
            tx.commit()?;
            return Ok(None);
        }
        tx.execute(
            "UPDATE clipboard_entries SET captured_at_ms=?1 WHERE id=?2",
            params![at as i64, id],
        )?;
    } else {
        tx.execute(
            "INSERT INTO clipboard_entries (content,captured_at_ms,html,rtf)
                    VALUES (?1,?2,?3,?4)",
            params![content, at as i64, formats.html, formats.rtf],
        )?;
    }
    let id = existing
        .map(|(id, _)| id)
        .unwrap_or_else(|| tx.last_insert_rowid());
    tx.commit()?;
    Ok(Some(ClipboardEntry {
        id: id.to_string(),
        content: content.to_owned(),
        captured_at_ms: at,
        pinned: false,
    }))
}

pub fn set_entry_pinned(connection: &Connection, id: &str, pinned: bool) -> Result<(), String> {
    let numeric_id = id
        .parse::<i64>()
        .map_err(|_| "invalid clip id".to_string())?;
    connection
        .execute(
            "UPDATE clipboard_entries SET pinned = ?1 WHERE id = ?2",
            rusqlite::params![if pinned { 1 } else { 0 }, numeric_id],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn delete_stored_entry(connection: &Connection, id: &str) -> Result<(), String> {
    let numeric_id = id
        .parse::<i64>()
        .map_err(|_| "invalid clip id".to_string())?;
    connection
        .execute(
            "DELETE FROM clipboard_entries WHERE id = ?1",
            rusqlite::params![numeric_id],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn clear_stored_entries(connection: &Connection) -> Result<(), String> {
    connection
        .execute("DELETE FROM clipboard_entries", [])
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn init(app: &AppHandle) {
    let initial_history = {
        let db = app.state::<Db>();
        let connection = db.0.lock().unwrap();
        load_entries(&connection).unwrap_or_default()
    };
    app.manage(ClipboardState {
        history: Mutex::new(initial_history),
    });
    let handle = app.clone();
    thread::spawn(move || monitor(handle));
}

fn monitor(handle: AppHandle) {
    let state = handle.state::<Mutex<capture::Capture>>();
    let mut focus = image_source::Focus::default();
    let mut observed = None;
    loop {
        thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
        let gate = state.lock().unwrap();
        let epoch = gate.epoch;
        if observed != Some(epoch) {
            focus = image_source::Focus::default();
            observed = Some(epoch);
        }
        if !gate.active(epoch) {
            continue;
        }
        focus.observe();
        let sequence = unsafe { GetClipboardSequenceNumber() };
        if !gate.pending(sequence) {
            continue;
        }
        drop(gate);
        let settings = handle.state::<SettingsState>().0.lock().unwrap().clone();
        let Some(clip) = read_if_active(
            true,
            || state.lock().unwrap().active(epoch),
            |pid| settings.ignores(win32::source(pid).as_deref()),
        ) else {
            continue;
        };
        let mut gate = state.lock().unwrap();
        if !gate.accept(epoch, sequence) {
            continue;
        }
        drop(gate);
        if let Some((text, formats)) = clip.text.and_then(Snapshot::resolve) {
            let gate = state.lock().unwrap();
            if !gate.active(epoch) {
                continue;
            }
            capture_clipboard_text(&handle, text, formats);
        }
        if let Some((format, data, pid)) = clip.image {
            if !state.lock().unwrap().active(epoch) {
                continue;
            }
            let (source, app_name) = focus.label(pid);
            let at = crate::storage::now_ms();
            if let Some(image) = images::Capture::prepare(format, data) {
                let gate = state.lock().unwrap();
                if !gate.active(epoch) {
                    continue;
                }
                let db = handle.state::<Db>();
                let result = image.save(
                    &mut db.0.lock().unwrap(),
                    source.as_deref(),
                    app_name.as_deref(),
                    at,
                );
                if matches!(result, Ok(true)) {
                    let _ = handle.emit("clipboard:images", ());
                }
            }
        }
    }
}

pub(crate) fn capture_clipboard_text(app: &AppHandle, text: String, formats: Formats) {
    let limit = app.state::<SettingsState>().0.lock().unwrap().history_limit;
    let state = app.state::<ClipboardState>();
    let mut history = state.history.lock().unwrap();
    let db = app.state::<Db>();
    let connection = db.0.lock().unwrap();
    let Ok(Some(entry)) = store_text(&connection, &text, crate::storage::now_ms(), &formats) else {
        return;
    };
    history.retain(|existing| existing.pinned || existing.content != text);
    history.push(entry.clone());
    sort_history(&mut history);
    trim_history(&mut history, &connection, limit);
    drop(connection);
    drop(history);
    let _ = app.emit(CLIPBOARD_EVENT, &entry);
}

/// Drop the oldest unpinned clips over `limit`. Pins are never evicted.
pub(crate) fn trim_history(
    history: &mut Vec<ClipboardEntry>,
    connection: &Connection,
    limit: usize,
) {
    while history.len() > limit {
        let Some(index) = history.iter().rposition(|item| !item.pinned) else {
            break;
        };
        let evicted = history.remove(index);
        let _ = delete_stored_entry(connection, &evicted.id);
    }
}

struct Clip {
    text: Option<Snapshot>,
    image: Option<(images::Format, Vec<u8>, u32)>,
}

#[cfg(test)]
fn read_clipboard(include_image: bool) -> Option<Clip> {
    read_if_active(include_image, || true, |_| false)
}

fn read_if_active(
    include_image: bool,
    active: impl Fn() -> bool,
    ignored: impl Fn(u32) -> bool,
) -> Option<Clip> {
    for _ in 0..OPEN_ATTEMPTS {
        if unsafe { OpenClipboard(None) }.is_ok() {
            // Pause may have happened while another process held the clipboard.
            if !active() {
                let _ = unsafe { CloseClipboard() };
                return None;
            }
            let owner =
                win32::capture_owner(unsafe { GetCurrentProcessId() }).filter(|pid| !ignored(*pid));
            let clip = Clip {
                text: owner.map(|_| Snapshot::read_open()),
                image: owner.filter(|_| include_image).and_then(win32::read_image),
            };
            let _ = unsafe { CloseClipboard() };
            return Some(clip);
        }
        thread::sleep(Duration::from_millis(OPEN_RETRY_DELAY_MS));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::storage::init_schema(&conn).unwrap();
        conn
    }

    #[test]
    fn pinned_entries_sort_above_unpinned_and_persist_in_sqlite() {
        let conn = setup_db();
        let e1 = insert_entry(&conn, "oldest", 1000).unwrap();
        let e2 = insert_entry(&conn, "middle", 2000).unwrap();
        let _e3 = insert_entry(&conn, "newest", 3000).unwrap();

        set_entry_pinned(&conn, &e1.id, true).unwrap();
        set_entry_pinned(&conn, &e2.id, true).unwrap();

        let loaded = load_entries(&conn).unwrap();
        let contents: Vec<&str> = loaded.iter().map(|e| e.content.as_str()).collect();
        assert_eq!(contents, vec!["middle", "oldest", "newest"]);

        let _e4 = insert_entry(&conn, "newer", 4000).unwrap();
        let reloaded = load_entries(&conn).unwrap();
        let reloaded_contents: Vec<&str> = reloaded.iter().map(|e| e.content.as_str()).collect();
        assert_eq!(
            reloaded_contents,
            vec!["middle", "oldest", "newer", "newest"]
        );

        set_entry_pinned(&conn, &e2.id, false).unwrap();
        let after_unpin = load_entries(&conn).unwrap();
        let after_unpin_contents: Vec<&str> =
            after_unpin.iter().map(|e| e.content.as_str()).collect();
        assert_eq!(
            after_unpin_contents,
            vec!["oldest", "newer", "newest", "middle"]
        );
    }

    #[test]
    fn lowering_the_limit_keeps_pins_and_the_newest_clips() {
        let conn = setup_db();
        let old = insert_entry(&conn, "pinned", 1).unwrap();
        set_entry_pinned(&conn, &old.id, true).unwrap();
        for (at, text) in [(2, "a"), (3, "b"), (4, "c")] {
            insert_entry(&conn, text, at).unwrap();
        }
        let mut history = load_entries(&conn).unwrap();
        trim_history(&mut history, &conn, 2);
        let kept: Vec<_> = history.iter().map(|e| e.content.as_str()).collect();
        assert_eq!(kept, ["pinned", "c"]);
        assert_eq!(load_entries(&conn).unwrap(), history);
    }
}
