//! Windows notifications before events typed into Nook. A reminder outlives its
//! calendar entry, which is removed once it opens in Google Calendar.
use std::{thread, time::Duration};

use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt as _;

use crate::storage::{now_ms, Db};

const POLL_SECONDS: u64 = 10;
const MINUTE_MS: i64 = 60_000;
/// After sleep or a restart, a reminder this late is no longer useful.
const LATE_MS: i64 = 15 * MINUTE_MS;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub id: String,
    pub title: String,
    pub start_ms: i64,
}

pub fn set(
    db: &Connection,
    id: &str,
    title: &str,
    start: i64,
    minutes: u32,
    now: i64,
) -> rusqlite::Result<()> {
    if start <= now {
        return delete(db, id);
    }
    // Too close for the full notice: remind at the start instead of instantly.
    let early = start - i64::from(minutes) * MINUTE_MS;
    let notify_at = if early > now { early } else { start };
    db.execute(
        "INSERT INTO reminders (id,title,start_ms,notify_at_ms) VALUES (?1,?2,?3,?4)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, start_ms=excluded.start_ms,
             notify_at_ms=excluded.notify_at_ms",
        params![id, title, start, notify_at],
    )?;
    Ok(())
}

/// Apply a changed notice time to waiting reminders; None cancels them all.
pub fn reschedule(db: &Connection, minutes: Option<u32>, now: i64) -> rusqlite::Result<()> {
    let Some(minutes) = minutes else {
        db.execute("DELETE FROM reminders", [])?;
        return Ok(());
    };
    db.execute(
        "UPDATE reminders SET notify_at_ms =
             CASE WHEN start_ms-?1>?2 THEN start_ms-?1 ELSE start_ms END",
        [i64::from(minutes) * MINUTE_MS, now],
    )?;
    Ok(())
}

pub fn list(db: &Connection) -> rusqlite::Result<Vec<Reminder>> {
    query(db, i64::MAX)
}

pub fn delete(db: &Connection, id: &str) -> rusqlite::Result<()> {
    db.execute("DELETE FROM reminders WHERE id=?1", [id])?;
    Ok(())
}

fn query(db: &Connection, due_by: i64) -> rusqlite::Result<Vec<Reminder>> {
    let mut statement = db.prepare(
        "SELECT id,title,start_ms FROM reminders WHERE notify_at_ms<=?1 ORDER BY start_ms",
    )?;
    let rows = statement.query_map([due_by], |row| {
        Ok(Reminder {
            id: row.get(0)?,
            title: row.get(1)?,
            start_ms: row.get(2)?,
        })
    })?;
    rows.collect()
}

/// Remove what is due and return the reminders still worth showing.
fn take_due(db: &Connection, now: i64) -> rusqlite::Result<Vec<Reminder>> {
    let mut due = query(db, now)?;
    for reminder in &due {
        delete(db, &reminder.id)?;
    }
    due.retain(|reminder| now < reminder.start_ms + LATE_MS);
    Ok(due)
}

fn body(start: i64, now: i64) -> String {
    match (start - now + MINUTE_MS / 2) / MINUTE_MS {
        ..=0 => "Starting now".into(),
        1 => "Starts in 1 minute".into(),
        minutes => format!("Starts in {minutes} minutes"),
    }
}

pub fn init(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(POLL_SECONDS));
        let now = now_ms() as i64;
        let due = take_due(&app.state::<Db>().0.lock().unwrap(), now).unwrap_or_default();
        if due.is_empty() {
            continue;
        }
        for reminder in due {
            let shown = app
                .notification()
                .builder()
                .title(&reminder.title)
                .body(body(reminder.start_ms, now))
                .show();
            if let Err(error) = shown {
                eprintln!("reminder failed: {error}");
            }
        }
        let _ = app.emit("reminders:changed", ());
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reminders_fire_once_with_notice_and_skip_missed_events() {
        let db = Connection::open_in_memory().unwrap();
        crate::storage::init_schema(&db).unwrap();
        let at = |minutes: i64| minutes * MINUTE_MS;
        set(&db, "early", "Lunch", at(60), 10, 0).unwrap();
        set(&db, "soon", "Call", at(5), 10, 0).unwrap();
        set(&db, "past", "Gone", at(-1), 10, 0).unwrap();
        assert_eq!(list(&db).unwrap().len(), 2);
        assert!(take_due(&db, at(4)).unwrap().is_empty());
        assert_eq!(take_due(&db, at(5)).unwrap()[0].id, "soon");
        assert!(take_due(&db, at(49)).unwrap().is_empty());
        assert_eq!(take_due(&db, at(50)).unwrap()[0].id, "early");
        assert!(take_due(&db, at(50)).unwrap().is_empty());
        set(&db, "missed", "Old", at(60), 10, 0).unwrap();
        assert!(take_due(&db, at(300)).unwrap().is_empty());
        assert!(list(&db).unwrap().is_empty());
        set(&db, "later", "Moved", at(60), 10, 0).unwrap();
        reschedule(&db, Some(30), 0).unwrap();
        assert!(take_due(&db, at(29)).unwrap().is_empty());
        assert_eq!(take_due(&db, at(30)).unwrap().len(), 1);
        set(&db, "off", "Cancelled", at(60), 10, 0).unwrap();
        reschedule(&db, None, 0).unwrap();
        assert!(list(&db).unwrap().is_empty());
        assert_eq!(body(at(10), 0), "Starts in 10 minutes");
        assert_eq!(body(at(1), 0), "Starts in 1 minute");
        assert_eq!(body(0, 0), "Starting now");
    }
}
