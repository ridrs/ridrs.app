// SPDX-License-Identifier: AGPL-3.0-or-later

//! The choice of the folder for videos and music (ADR 0131), in the system's dialog opened from
//! Rust: the WebView, and so no plugin, can name a folder of the device.

use ridrs_media::commands::places;
use tauri::AppHandle;

/// Asks for a folder and makes it the place of videos and music, or says why it cannot be;
/// `false` when the rider cancelled. Moves nothing yet.
#[cfg(desktop)]
#[tauri::command]
pub async fn media_place_choose(app: AppHandle) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    // The dialog runs on the main thread; waiting for it blocks a thread of the blocking pool.
    tauri::async_runtime::spawn_blocking(move || {
        let Some(chosen) = app.dialog().file().blocking_pick_folder() else {
            return Ok(false);
        };
        let folder = chosen.into_path().map_err(|e| e.to_string())?;
        places(&app)?.choose(&folder)?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(mobile)]
#[tauri::command]
pub async fn media_place_choose(_app: AppHandle) -> Result<bool, String> {
    Err("This device cannot choose a folder".into())
}
