use tauri::State;

use crate::clipboard::{
    clear_stored_entries, delete_stored_entry, set_entry_pinned, sort_history, ClipboardEntry,
    ClipboardState,
};
use crate::clipboard::{images, rich_text::Formats, win32};
use crate::storage::Db;

#[tauri::command]
pub fn clipboard_get_entries(state: State<ClipboardState>) -> Vec<ClipboardEntry> {
    let mut history = state.history.lock().unwrap();
    sort_history(&mut history);
    history.clone()
}

#[tauri::command]
pub fn clipboard_copy(
    window: tauri::WebviewWindow,
    db: State<Db>,
    state: State<ClipboardState>,
    id: String,
) -> Result<(), String> {
    let entry = state
        .history
        .lock()
        .unwrap()
        .iter()
        .find(|entry| entry.id == id)
        .cloned();
    let Some(entry) = entry else {
        return Err("clip not found".to_string());
    };
    let formats = Formats::load(&db.0.lock().unwrap(), &id).map_err(|e| e.to_string())?;
    let owner = window.hwnd().map_err(|e| e.to_string())?;
    formats.write(windows::Win32::Foundation::HWND(owner.0), &entry.content)
}

/// Close Nook and paste what the last copy command put on the clipboard.
#[tauri::command]
pub fn clipboard_paste(app: tauri::AppHandle) {
    crate::system::hide_main(&app, true);
}

#[tauri::command]
pub fn clipboard_open_link(url: String) -> Result<(), String> {
    let url = tauri::Url::parse(&url).map_err(|_| "That link isn’t valid.")?;
    // Copied text is untrusted: never launch files or other apps' protocols.
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only web links can be opened.".into());
    }
    crate::calendar::open_in_browser(url.as_str())
}

/// Read the words in an image, copy them, and add them to the text history.
#[tauri::command(async)]
pub fn clipboard_image_text(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    db: State<Db>,
    id: i64,
) -> Result<(), String> {
    let owner = window.hwnd().map_err(|e| e.to_string())?;
    let png = images::original(&db.0.lock().unwrap(), id).map_err(|_| "Image unavailable.")?;
    let text = crate::clipboard::ocr::read(&png)?;
    Formats::default().write(windows::Win32::Foundation::HWND(owner.0), &text)?;
    if !crate::clipboard::capture::capture_status(app.clone()).paused {
        crate::clipboard::capture_clipboard_text(&app, text, Formats::default());
    }
    Ok(())
}

#[tauri::command]
pub fn clipboard_toggle_pin(
    state: State<ClipboardState>,
    db: State<Db>,
    id: String,
) -> Result<(), String> {
    let mut history = state.history.lock().unwrap();
    let Some(entry) = history.iter_mut().find(|entry| entry.id == id) else {
        return Err("clip not found".to_string());
    };
    let next_pinned = !entry.pinned;
    let connection = db.0.lock().unwrap();
    set_entry_pinned(&connection, &id, next_pinned)?;
    entry.pinned = next_pinned;
    sort_history(&mut history);
    Ok(())
}

#[tauri::command]
pub fn clipboard_delete(
    state: State<ClipboardState>,
    db: State<Db>,
    id: String,
) -> Result<(), String> {
    let mut history = state.history.lock().unwrap();
    let original_len = history.len();
    history.retain(|entry| entry.id != id);
    if history.len() == original_len {
        Err("clip not found".to_string())
    } else {
        let connection = db.0.lock().unwrap();
        let _ = delete_stored_entry(&connection, &id);
        Ok(())
    }
}

#[tauri::command]
pub fn clipboard_clear(state: State<ClipboardState>, db: State<Db>) {
    state.history.lock().unwrap().clear();
    let connection = db.0.lock().unwrap();
    let _ = clear_stored_entries(&connection);
}

#[tauri::command]
pub async fn clipboard_images(db: State<'_, Db>) -> Result<Vec<images::ImageEntry>, String> {
    images::list(&db.0.lock().unwrap()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clipboard_preview_image(
    db: State<'_, Db>,
    id: i64,
) -> Result<tauri::ipc::Response, String> {
    images::original(&db.0.lock().unwrap(), id)
        .map(tauri::ipc::Response::new)
        .map_err(|_| "Image unavailable.".to_string())
}

#[tauri::command]
pub async fn clipboard_copy_image(
    window: tauri::WebviewWindow,
    db: State<'_, Db>,
    id: i64,
) -> Result<(), String> {
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let png = images::original(&db.0.lock().unwrap(), id).map_err(|_| "Image unavailable.")?;
    tauri::async_runtime::spawn_blocking(move || {
        win32::write(windows::Win32::Foundation::HWND(owner as _), png)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn clipboard_pin_image(db: State<Db>, id: i64) -> Result<(), String> {
    images::pin(&db.0.lock().unwrap(), id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clipboard_delete_image(db: State<Db>, id: i64) -> Result<(), String> {
    images::delete(&db.0.lock().unwrap(), id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clipboard_clear_images(db: State<Db>) -> Result<(), String> {
    images::clear(&db.0.lock().unwrap()).map_err(|e| e.to_string())
}
