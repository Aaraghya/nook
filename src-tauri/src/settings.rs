use std::sync::Mutex;

use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

const CALENDAR_PREFIX: &str = "https://calendar.google.com/calendar/ical/";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub history_limit: usize,
    pub ignored_apps: Vec<String>,
    /// Minutes of notice before an event. None turns reminders off.
    pub remind_minutes: Option<u32>,
    /// Google's secret iCal address. Anyone holding it can read the calendar,
    /// so never log it or put it in an error message.
    pub calendar_url: Option<String>,
    pub cover_colors: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            history_limit: 100,
            ignored_apps: Vec::new(),
            remind_minutes: Some(10),
            calendar_url: None,
            cover_colors: true,
        }
    }
}

pub struct SettingsState(pub Mutex<Settings>);

impl Settings {
    pub fn load(db: &Connection) -> Self {
        db.query_row("SELECT value FROM settings WHERE key='app'", [], |row| {
            row.get::<_, String>(0)
        })
        .optional()
        .ok()
        .flatten()
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default()
    }

    pub fn save(&self, db: &Connection) -> Result<(), String> {
        let json = serde_json::to_string(self).map_err(|e| e.to_string())?;
        db.execute(
            "INSERT INTO settings (key,value) VALUES ('app',?1)
             ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            [json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Clean up what the settings screen sent, or say what is wrong with it.
    pub fn validated(mut self) -> Result<Self, String> {
        self.history_limit = self.history_limit.clamp(10, 1000);
        self.ignored_apps = self
            .ignored_apps
            .iter()
            .map(|name| name.trim().trim_end_matches(".exe").trim().to_owned())
            .filter(|name| !name.is_empty())
            .collect();
        self.calendar_url = self
            .calendar_url
            .map(|url| url.trim().to_owned())
            .filter(|url| !url.is_empty());
        if let Some(url) = &self.calendar_url {
            if !url.starts_with(CALENDAR_PREFIX) || !url.ends_with(".ics") {
                return Err("That isn’t a Google Calendar iCal address. It starts with https://calendar.google.com/calendar/ical/ and ends in .ics".into());
            }
        }
        Ok(self)
    }

    pub fn ignores(&self, app: Option<&str>) -> bool {
        app.is_some_and(|app| {
            self.ignored_apps
                .iter()
                .any(|name| name.to_lowercase() == app.to_lowercase())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_survive_a_restart_and_missing_fields_use_defaults() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            .unwrap();
        assert_eq!(Settings::load(&db), Settings::default());
        let saved = Settings {
            history_limit: 250,
            remind_minutes: None,
            ..Settings::default()
        };
        saved.save(&db).unwrap();
        saved.save(&db).unwrap();
        assert_eq!(Settings::load(&db), saved);
        db.execute("UPDATE settings SET value='{\"coverColors\":false}'", [])
            .unwrap();
        assert_eq!(Settings::load(&db).history_limit, 100);
    }

    #[test]
    fn ignored_apps_and_calendar_addresses_are_checked() {
        let settings = Settings {
            ignored_apps: vec![" KeePass.exe ".into(), " ".into()],
            calendar_url: Some(" ".into()),
            ..Settings::default()
        }
        .validated()
        .unwrap();
        assert!(settings.ignores(Some("keepass")));
        assert!(!settings.ignores(Some("Chrome")));
        assert!(!settings.ignores(None));
        assert_eq!(settings.calendar_url, None);
        for bad in [
            "http://calendar.google.com/calendar/ical/a/basic.ics",
            "https://calendar.google.com.evil.example/calendar/ical/a.ics",
            "https://evil.example/a.ics",
        ] {
            let settings = Settings {
                calendar_url: Some(bad.into()),
                ..Settings::default()
            };
            assert!(settings.validated().is_err());
        }
    }
}
