use rusqlite::params;
use serde::Serialize;
use tauri::State;
use windows::Win32::Foundation::HWND;

use crate::clipboard::rich_text::Formats;
use crate::storage::Db;

const MAX_CHARS: usize = 100_000;

#[derive(Serialize)]
pub struct Snippet {
    id: i64,
    name: String,
    content: String,
}

#[tauri::command]
pub fn snippets_get(db: State<Db>) -> Result<Vec<Snippet>, String> {
    let db = db.0.lock().unwrap();
    let mut statement = db
        .prepare("SELECT id,name,content FROM saved_snippets ORDER BY name COLLATE NOCASE,id")
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([], |row| {
            Ok(Snippet {
                id: row.get(0)?,
                name: row.get(1)?,
                content: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

/// Update a snippet, or add one when `id` is missing.
#[tauri::command]
pub fn snippet_save(
    db: State<Db>,
    id: Option<i64>,
    name: String,
    content: String,
) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() || content.trim().is_empty() {
        return Err("Give the snippet a name and some text.".into());
    }
    if name.chars().count() > 80 || content.chars().count() > MAX_CHARS {
        return Err("That snippet is too long.".into());
    }
    let db = db.0.lock().unwrap();
    match id {
        Some(id) => db.execute(
            "UPDATE saved_snippets SET name=?1,content=?2 WHERE id=?3",
            params![name, content, id],
        ),
        None => db.execute(
            "INSERT INTO saved_snippets (name,content) VALUES (?1,?2)",
            params![name, content],
        ),
    }
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn snippet_delete(db: State<Db>, id: i64) -> Result<(), String> {
    db.0.lock()
        .unwrap()
        .execute("DELETE FROM saved_snippets WHERE id=?1", [id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn snippet_copy(window: tauri::WebviewWindow, db: State<Db>, id: i64) -> Result<(), String> {
    let content: String =
        db.0.lock()
            .unwrap()
            .query_row(
                "SELECT content FROM saved_snippets WHERE id=?1",
                [id],
                |row| row.get(0),
            )
            .map_err(|_| "snippet not found")?;
    let owner = window.hwnd().map_err(|e| e.to_string())?;
    Formats::default().write(HWND(owner.0), &content)
}
