// SPDX-License-Identifier: AGPL-3.0-or-later

mod app_files;
#[cfg(all(debug_assertions, target_os = "macos"))]
mod debug_snapshot;
#[cfg(target_os = "macos")]
mod frame_rate;
#[cfg(target_os = "macos")]
mod godot_view;
mod keep_awake;
mod media_drop;
mod media_pick;
mod media_place;
mod child_process;
mod process_run;
mod video_interpolate;
mod video_view;
mod window_frame;
mod ride_screenshot;
#[cfg(target_os = "macos")]
mod web_snapshot;
#[cfg(target_os = "macos")]
mod window_layers;

use ridrs_ble::commands as ble;
use ridrs_bridge::client as bridge;
use ridrs_media::commands as media;
use ridrs_media::protocol as media_protocol;
use ridrs_media::stream::{Settings as StreamSettings, Streams};
use ridrs_secrets::commands as secrets;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    ble::process_start();
    let builder = tauri::Builder::default();
    // Restores the main window's size and position from the last run; saves them on exit.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_window_state::Builder::default().build());
    builder
        // Registers the platform backends (incl. the Android Kotlin module) and initializes the
        // shared BLE handler that `ble.rs` drives. blec's own JS commands are not used.
        .plugin(tauri_plugin_blec::init())
        // Scoped to $APPDATA/recordings/** by capabilities/default.json.
        .plugin(tauri_plugin_fs::init())
        // The save dialog of `files.save` (ADR 0085); `dialog:allow-save` only, see capabilities/default.json.
        // The open dialog of `data.pick` (ADR 0090) runs from Rust (media_pick.rs) and needs no permission.
        .plugin(tauri_plugin_dialog::init())
        // intervals.icu (ADR 0049): HTTP from Rust, scoped to its API by capabilities/default.json;
        // the system browser for the sign-in, and the one-shot loopback server for its redirect.
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_oauth::init())
        // The relay of ridrs (ADR 0079): `ridrs://` links, and the socket of the mailbox.
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_websocket::init())
        // The media storage's files for the WebView, by range (ADR 0067): the video world reads
        // downloaded routes through it. Answered off the main thread; a request is at most 16 MB.
        // A path with a stream open is answered from the stream, waiting for its bytes (ADR 0178).
        .register_asynchronous_uri_scheme_protocol(media_protocol::SCHEME, |context, request, responder| {
            let app = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                // A path that is none is answered by the scheme itself, whatever the root.
                let path = media_protocol::media_path(&request).unwrap_or_default();
                let held = media::places(&app).and_then(|places| match places.hold(&path) {
                    Err(_) if !media_protocol::valid(&path) => Ok((places.device().to_path_buf(), None)),
                    held => held.map(|held| (held.root().to_path_buf(), Some(held))),
                });
                let response = match &held {
                    Ok((root, _held)) => media_protocol::respond(root, &request, &app.state::<Streams>()),
                    Err(error) => tauri::http::Response::builder()
                        .status(500)
                        .header("Access-Control-Allow-Origin", "*")
                        .body(error.clone().into_bytes())
                        .expect("a valid response"),
                };
                responder.respond(response);
            });
        })
        // The arrow keys work from the start (AGENTS.md rule 12): without keyboard focus in the
        // webview, macOS sends no key but Tab to the page until the rider clicks into it.
        // Desktop only: mobile webviews have the focus and no `set_focus`.
        .setup(|_app| {
            #[cfg(desktop)]
            if let Some(window) = _app.get_webview_window("main") {
                let webview: &tauri::Webview<_> = window.as_ref();
                webview.set_focus()?;
                // The pointer shows no plus over files the page does not take (ADR 0093).
                #[cfg(target_os = "macos")]
                media_drop::honour_refused_drags(&window)?;
                // Escape over a drag is heard: the system ends it without a leave (ADR 0093).
                #[cfg(target_os = "macos")]
                media_drop::tell_ended_drags(&window)?;
                // Rendering at the display's rate, not near 60 or 30 fps (plan video-streaming).
                #[cfg(target_os = "macos")]
                frame_rate::render_at_display_rate(&window)?;
            }
            Ok(())
        })
        .manage(keep_awake::KeepAwakeState::default())
        .manage(bridge::ClientState::default())
        .manage(media::MediaState::default())
        // The videos streamed into a cache (ADR 0178), opened through `storage.media`'s `stream`.
        .manage(Streams::new(
            Default::default(),
            tauri::async_runtime::handle().inner().clone(),
            StreamSettings::default(),
        ))
        .manage(media_pick::PickState::default())
        .manage(media_drop::DropState::default())
        .manage(process_run::Processes::default())
        .manage(video_interpolate::Interpolations::default())
        .manage(video_view::VideoView::default())
        .setup_godot_view()
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                #[cfg(target_os = "macos")]
                window_layers::destroyed(window);
                window.state::<video_view::VideoView>().close(window.label());
                #[cfg(target_os = "macos")]
                godot_view::window_destroyed(window.app_handle(), window.label());
                #[cfg(not(target_os = "macos"))]
                let _ = window;
            }
        })
        .invoke_handler(tauri::generate_handler![
            ble::ble_check_permissions,
            ble::ble_adapter_state,
            ble::ble_scan,
            ble::ble_stop_scan,
            ble::ble_connect,
            ble::ble_disconnect,
            ble::ble_subscribe,
            ble::ble_unsubscribe,
            ble::ble_write,
            ble::ble_read,
            bridge::bridge_browse,
            bridge::bridge_stop_browse,
            bridge::bridge_open,
            bridge::bridge_send_text,
            bridge::bridge_close,
            #[cfg(all(debug_assertions, target_os = "macos"))]
            debug_snapshot::debug_snapshot,
            keep_awake::keep_awake,
            ride_screenshot::ride_screenshot,
            app_files::app_file_replace,
            app_files::app_file_sync,
            secrets::secret_get,
            secrets::secret_set,
            secrets::secret_remove,
            media::media_root,
            media::media_exists,
            media::media_place,
            media::media_place_device,
            media::media_place_move,
            media::media_place_cancel,
            media::media_place_pause,
            media_place::media_place_choose,
            media::media_read,
            media::media_write,
            media::media_write_raw,
            media::media_move,
            media::media_remove,
            media::media_entries,
            media::media_fetch,
            media::media_fetch_active,
            media::media_fetch_attach,
            media::media_fetch_cancel,
            media::media_extract,
            media::media_stream_open,
            media::media_stream_probe,
            media::media_stream_renew,
            media::media_stream_state,
            media::media_stream_close,
            media::media_stream_save,
            media::media_stream_cached,
            media::media_stream_cache,
            media::media_stream_cache_limit,
            media::media_stream_cache_clear,
            media_pick::media_pick,
            media_pick::media_pick_copy,
            media_pick::media_pick_extract,
            media_pick::media_pick_peek,
            media_pick::media_pick_read,
            media_drop::media_drop_files,
            media_drop::media_drop_leave,
            media_drop::media_drop_peek,
            media_drop::media_drop_read,
            media_drop::media_drop_remove,
            process_run::process_run,
            process_run::process_attach,
            process_run::process_cancel,
            video_interpolate::video_interpolate,
            video_view::video_view_available,
            video_view::video_view_open,
            video_view::video_view_samples,
            video_view::video_view_timetable,
            video_view::video_view_flush,
            video_view::video_view_close,
            #[cfg(target_os = "macos")]
            godot_view::godot_view_available,
            #[cfg(target_os = "macos")]
            godot_view::godot_view_start,
            #[cfg(target_os = "macos")]
            godot_view::godot_view_status,
            #[cfg(target_os = "macos")]
            godot_view::godot_view_timetable,
            #[cfg(target_os = "macos")]
            godot_view::godot_view_stop,
            video_interpolate::video_interpolate_cancel,
            video_interpolate::video_interpolate_unchanged,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        // Programs do not outlive the app.
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<media::MediaState>().end_all();
                app.state::<Streams>().end_all();
                app.state::<process_run::Processes>().end_all();
                app.state::<video_interpolate::Interpolations>().end_all();
                #[cfg(target_os = "macos")]
                app.state::<godot_view::GodotView>().end_all();
            }
        });
}

/// Godot's scenes under the web view (ADR 0166) are a Mac matter: elsewhere the builder is as it was.
trait SetupGodotView {
    fn setup_godot_view(self) -> Self;
}

impl<R: tauri::Runtime> SetupGodotView for tauri::Builder<R> {
    fn setup_godot_view(self) -> Self {
        #[cfg(target_os = "macos")]
        return self.manage(godot_view::GodotView::default());
        #[cfg(not(target_os = "macos"))]
        return self;
    }
}
