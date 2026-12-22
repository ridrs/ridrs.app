// SPDX-License-Identifier: AGPL-3.0-or-later

//! The provider side of `world.godot-view` (ADR 0166, after ADR 0100; plugins/world-godot-tauri): a
//! scene of ridrs's Godot project (`apps/godot-route`), rendered natively by Godot under the web
//! view of a window, on the Mac: the route's road and terrain in the main window, and in the road
//! window (ADR 0162). One Godot per window.
//!
//! Godot runs as its own process with its embedded display driver (`--embedded`, only in Godot
//! builds with tools, such as the editor binary): it renders into a Core Animation context and sends
//! the context's id over its debugger connection, which this module accepts. A `CALayerHost` with
//! that id, inserted below the `WKWebView`'s layer and below the native video layer (ADR 0144),
//! shows Godot's picture inside the window, as the Godot editor shows a running game. `CAContext`
//! and `CALayerHost` are private QuartzCore API. The web view stops drawing its background, so the
//! page shows through where it is transparent. Godot reads the route's files itself; the page
//! sends the rider's distance over the display's time (`ridrs:timetable`) and where its picture
//! goes.

use std::collections::HashMap;

mod protocol;
mod session;
mod snapshot;
#[cfg(test)]
mod tests;
mod transport;
mod window;
use protocol::Value;
use ridrs_media::commands as media;
use ridrs_media::protocol as media_protocol;
use session::Inner;
use std::path::PathBuf;
use std::{
    net::TcpListener,
    process::Command,
    sync::{Arc, Mutex},
};
use tauri::Manager;
use transport::{accept, read_messages, send};
use window::place_host;

/// What runs, per window (its label): Godot's process, its connection and the layer that shows it.
#[derive(Default)]
pub struct GodotView {
    exiting: std::sync::atomic::AtomicBool,
    views: Mutex<HashMap<String, Arc<Mutex<Inner>>>>,
}

impl GodotView {
    pub fn end_all(&self) {
        self.exiting
            .store(true, std::sync::atomic::Ordering::Release);
        let views = std::mem::take(&mut *self.views.lock().unwrap_or_else(|e| e.into_inner()));
        for shared in views.into_values() {
            shared.lock().unwrap_or_else(|e| e.into_inner()).shutdown();
        }
    }

    fn of(&self, window: &tauri::WebviewWindow) -> Arc<Mutex<Inner>> {
        self.views
            .lock()
            .unwrap()
            .entry(window.label().to_string())
            .or_default()
            .clone()
    }
}
/// How long Godot may take to show a stable picture. Its scripts that fail to compile leave it
/// running without one (ADR 0166).
const SHOWN_WITHIN: std::time::Duration = std::time::Duration::from_secs(30);

use crate::window_frame::Frame;

#[derive(serde::Deserialize)]
pub struct Segment {
    from: f64,
    distance: f64,
    rate: f64,
}

/// Where Godot's package lies in the media storage: the Godot app and ridrs's project.
const PACKAGE: &str = "godot/macos";

/// Godot's binary and ridrs's project: RIDRS_GODOT and RIDRS_GODOT_PROJECT when set, else the
/// package in the media storage, else (debug builds) Godot beside the checkout and the project in it.
fn paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let packaged = app
        .path()
        .app_data_dir()
        .map(|data| data.join("media").join(PACKAGE))
        .map_err(|e| e.to_string())?;
    let candidates = std::iter::once((
        packaged.join("Godot.app/Contents/MacOS/Godot"),
        packaged.join("route"),
    ));
    #[cfg(debug_assertions)]
    let candidates = {
        let repository = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let project = repository.join("apps/godot-route");
        // Godot lies in tools/ beside the checkout, or beside the worktrees' folder.
        candidates.chain(["..", "../.."].map(|up| {
            let binary = repository
                .join(up)
                .join("tools/godot/Godot.app/Contents/MacOS/Godot");
            (binary, project.clone())
        }))
    };
    let binary = std::env::var_os("RIDRS_GODOT").map(PathBuf::from);
    let project = std::env::var_os("RIDRS_GODOT_PROJECT").map(PathBuf::from);
    candidates
        .map(|(b, p)| (binary.clone().unwrap_or(b), project.clone().unwrap_or(p)))
        .find(usable)
        .ok_or_else(|| format!("Godot is not on this device ({})", packaged.display()))
}

fn usable((binary, project): &(PathBuf, PathBuf)) -> bool {
    binary.is_file() && project.join("project.godot").is_file()
}

/// The file a media URL of the page names (`media://localhost/<path>`), with its place held.
fn media_file(
    app: &tauri::AppHandle,
    url: &str,
) -> Result<(PathBuf, ridrs_media::place::Held), String> {
    let request = tauri::http::Request::builder()
        .uri(url)
        .body(Vec::new())
        .map_err(|e| format!("{url}: {e}"))?;
    let path =
        media_protocol::media_path(&request).ok_or_else(|| format!("{url} names no media file"))?;
    let held = media::hold(app, &path)?;
    let file = ridrs_media::paths::resolve(held.root(), &path)?;
    Ok((file, held))
}

/// Whether Godot can run here; the reason when not.
#[tauri::command]
pub fn godot_view_available(app: tauri::AppHandle) -> Result<(), String> {
    paths(&app).map(|_| ())
}

/// Starts Godot with `scene` and the files it reads (their media URLs, by name: `route`,
/// `terrain`); answers once Godot is started. Its picture appears once it sent its context.
///
/// Async, like `timetable` and `stop`: a command without `async` runs on the main thread, and these
/// dispatch main-thread work of their own (a layer that moves while a lock is held hung the app).
#[tauri::command]
pub async fn godot_view_start(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, GodotView>,
    scene: String,
    files: HashMap<String, String>,
) -> Result<(), String> {
    let shared = state.of(&window);
    let generation = stop(&shared);
    let (binary, project) = paths(window.app_handle())?;
    let mut args = vec![format!("--scene={scene}")];
    let mut held = Vec::new();
    let mut names: Vec<_> = files.keys().cloned().collect();
    names.sort();
    for name in names {
        let (file, place) = media_file(window.app_handle(), &files[&name])?;
        args.push(format!("--{name}={}", file.display()));
        held.push(place);
    }
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let size = window.inner_size().map_err(|e| e.to_string())?;
    {
        let mut inner = shared.lock().unwrap();
        if !inner.active(generation) || state.exiting.load(std::sync::atomic::Ordering::Acquire) {
            return Err("Godot start cancelled".into());
        }
        let child = Command::new(&binary)
            .arg("--path")
            .arg(&project)
            .args([
                "--embedded",
                "--display-driver",
                "embedded",
                "--remote-debug",
            ])
            .arg(format!("tcp://127.0.0.1:{port}"))
            .arg("--resolution")
            .arg(format!("{}x{}", size.width, size.height))
            .arg("--")
            .args(&args)
            .spawn()
            .map_err(|e| format!("Godot could not start: {e}"))?;
        inner.child = Some(child);
        inner.size = (size.width, size.height);
        inner.held = held;
        inner.started = Some(std::time::Instant::now());
    }
    std::thread::spawn(move || match accept(&listener, &shared, generation) {
        Ok(Some(stream)) => {
            drop(listener);
            read_messages(stream, shared.clone(), window, generation);
            shared
                .lock()
                .unwrap()
                .fail(generation, "Godot disconnected".into());
        }
        Ok(None) => {}
        Err(error) => shared.lock().unwrap().fail(generation, error.to_string()),
    });
    Ok(())
}

/// What the view is doing, for the state `world.godot-view`.
#[derive(serde::Serialize)]
pub struct Status {
    state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}

/// `idle` without Godot, `failed` once its process ended, `shown` once its picture is in the window
/// and Godot said it is stable, else `starting`.
#[tauri::command]
pub async fn godot_view_status(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, GodotView>,
) -> Result<Status, String> {
    let shared = state.of(&window);
    let mut inner = shared.lock().unwrap();

    Ok(session::status(&mut inner))
}
/// The rider's distance over the display's time (epoch ms) and where the picture goes: Godot
/// gets the timetable, and a new place or size moves its layer and tells it its pixels.
#[tauri::command]
pub async fn godot_view_timetable(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, GodotView>,
    segments: Vec<Segment>,
    to: f64,
    frame: Frame,
) -> Result<(), String> {
    let shared = state.of(&window);
    let scale = window.scale_factor().unwrap_or(2.0);
    let moved = {
        let mut inner = shared.lock().unwrap();
        let moved = frame != inner.frame && frame.width > 0.0 && frame.height > 0.0;
        if moved {
            inner.frame = frame;
            let size = (
                (frame.width * scale).round() as u32,
                (frame.height * scale).round() as u32,
            );
            if size != inner.size && inner.host.is_some() {
                inner.size = size;
                send(
                    &mut inner,
                    "embed:window_size",
                    &[Value::Vector2i(size.0 as i32, size.1 as i32)],
                );
            }
        }
        send(
            &mut inner,
            "ridrs:timetable",
            &[Value::Float(to), Value::Floats(timetable_floats(&segments))],
        );
        moved
    };
    // The lock is free again before main-thread work is queued.
    if moved {
        let target = window.clone();
        let _ = window.run_on_main_thread(move || place_host(&target, &shared));
    }
    Ok(())
}

/// The segments as Godot reads them: `from`, `distance`, `rate` after one another.
fn timetable_floats(segments: &[Segment]) -> Vec<f64> {
    segments
        .iter()
        .flat_map(|s| [s.from, s.distance, s.rate])
        .collect()
}

#[tauri::command]
pub async fn godot_view_stop(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, GodotView>,
) -> Result<(), String> {
    stop(&state.of(&window));
    Ok(())
}
fn stop(shared: &Mutex<Inner>) -> u64 {
    let mut inner = shared.lock().unwrap();
    inner.shutdown();
    inner.generation
}
/// Godot ends with its window: a closed window's process is killed and forgotten.
pub fn window_destroyed(app: &tauri::AppHandle, label: &str) {
    let Some(state) = app.try_state::<GodotView>() else {
        return;
    };
    state.close(label);
}

impl GodotView {
    fn close(&self, label: &str) {
        let removed = self.views.lock().unwrap().remove(label);
        if let Some(shared) = removed {
            shared.lock().unwrap().shutdown();
        }
    }
}

impl Drop for GodotView {
    fn drop(&mut self) {
        self.end_all();
    }
}
