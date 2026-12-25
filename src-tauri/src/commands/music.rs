use tauri::{AppHandle, Manager};
use windows::Media::Control::GlobalSystemMediaTransportControlsSession;

use crate::music::{self, volume, MusicState, PlaybackSnapshot, Player};

fn current_session(app: &AppHandle) -> Option<GlobalSystemMediaTransportControlsSession> {
    app.state::<MusicState>().session.lock().unwrap().clone()
}

#[tauri::command]
pub fn music_get_state(app: AppHandle) -> PlaybackSnapshot {
    let state = app.state::<MusicState>();
    let track = state.track.lock().unwrap().clone();
    let is_playing = *state.is_playing.lock().unwrap();
    let position_seconds = *state.position_seconds.lock().unwrap();
    let can_seek = *state.can_seek.lock().unwrap();
    PlaybackSnapshot {
        track,
        is_playing,
        position_seconds,
        can_seek,
    }
}

#[tauri::command]
pub async fn music_play_pause(app: AppHandle) {
    if let Some(session) = current_session(&app) {
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = session
                .TryTogglePlayPauseAsync()
                .and_then(|operation| operation.join())
            {
                eprintln!("play/pause failed: {error}");
            }
        });
    }
}

#[tauri::command]
pub async fn music_next(app: AppHandle) {
    if let Some(session) = current_session(&app) {
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = session
                .TrySkipNextAsync()
                .and_then(|operation| operation.join())
            {
                eprintln!("next track failed: {error}");
            }
        });
    }
}

#[tauri::command]
pub async fn music_previous(app: AppHandle) {
    if let Some(session) = current_session(&app) {
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = session
                .TrySkipPreviousAsync()
                .and_then(|operation| operation.join())
            {
                eprintln!("previous track failed: {error}");
            }
        });
    }
}

#[tauri::command(async)]
pub fn music_seek(app: AppHandle, seconds: f64) -> Result<(), String> {
    const FAILED: &str = "This player doesn’t allow seeking.";
    if !seconds.is_finite() || seconds < 0.0 {
        return Err(FAILED.into());
    }
    let session = current_session(&app).ok_or(FAILED)?;
    // Windows counts media time in 100-nanosecond ticks.
    let moved = session
        .TryChangePlaybackPositionAsync((seconds * 10_000_000.0) as i64)
        .and_then(|operation| operation.join())
        .unwrap_or(false);
    moved.then_some(()).ok_or_else(|| FAILED.into())
}

#[tauri::command(async)]
pub fn music_players(app: AppHandle) -> Vec<Player> {
    music::players(&app)
}

#[tauri::command(async)]
pub fn music_select_player(app: AppHandle, id: String) {
    music::select_player(&app, id);
}

#[tauri::command(async)]
pub fn volume_get() -> Result<f32, String> {
    volume::get().map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn volume_set(level: f32) -> Result<(), String> {
    volume::set(level.clamp(0.0, 1.0)).map_err(|e| e.to_string())
}
