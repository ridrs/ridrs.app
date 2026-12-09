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
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};

use objc2::msg_send;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject};
use objc2_foundation::{NSNumber, NSPoint, NSString};
use ridrs_media::commands as media;
use ridrs_media::protocol as media_protocol;
use tauri::Manager;

/// What runs, per window (its label): Godot's process, its connection and the layer that shows it.
#[derive(Default)]
pub struct GodotView {
    views: Mutex<HashMap<String, Arc<Mutex<Inner>>>>,
}

impl GodotView {
    fn of(&self, window: &tauri::WebviewWindow) -> Arc<Mutex<Inner>> {
        self.views.lock().unwrap().entry(window.label().to_string()).or_default().clone()
    }
}

#[derive(Default)]
struct Inner {
    child: Option<Child>,
    stream: Option<TcpStream>,
    /// Godot drops messages for a thread it does not know: its main thread's id, from its messages.
    thread: i64,
    /// The `CALayerHost` once Godot sent its context (main thread only).
    host: Option<SendLayer>,
    /// Where the picture goes in the window, CSS px (points) from its top left.
    frame: Frame,
    /// Physical pixels last told to Godot.
    size: (u32, u32),
    /// Godot said its picture is stable (`ridrs:ready`, apps/godot-route/route.gd).
    ready: bool,
    /// The media places the scene's files lie in, held while Godot reads them.
    held: Vec<ridrs_media::place::Held>,
    /// When Godot was started: a picture not shown by `SHOWN_WITHIN` after it counts as failed.
    started: Option<std::time::Instant>,
}

/// How long Godot may take to show a stable picture. Its scripts that fail to compile leave it
/// running without one (ADR 0166).
const SHOWN_WITHIN: std::time::Duration = std::time::Duration::from_secs(30);

#[derive(Clone, Copy, Default, PartialEq, serde::Deserialize)]
pub struct Frame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(serde::Deserialize)]
pub struct Segment {
    from: f64,
    distance: f64,
    rate: f64,
}

struct SendLayer(Retained<AnyObject>);
// SAFETY: the layer is only touched on the main thread (`run_on_main_thread`).
unsafe impl Send for SendLayer {}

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
    let mut candidates = vec![(packaged.join("Godot.app/Contents/MacOS/Godot"), packaged.join("route"))];
    #[cfg(debug_assertions)]
    {
        let repository = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let project = repository.join("apps/godot-route");
        // Godot lies in tools/ beside the checkout, or beside the worktrees' folder.
        for up in ["..", "../.."] {
            candidates.push((repository.join(up).join("tools/godot/Godot.app/Contents/MacOS/Godot"), project.clone()));
        }
    }
    let binary = std::env::var_os("RIDRS_GODOT").map(PathBuf::from);
    let project = std::env::var_os("RIDRS_GODOT_PROJECT").map(PathBuf::from);
    candidates
        .into_iter()
        .map(|(b, p)| (binary.clone().unwrap_or(b), project.clone().unwrap_or(p)))
        .find(usable)
        .ok_or_else(|| format!("Godot is not on this device ({})", packaged.display()))
}

fn usable((binary, project): &(PathBuf, PathBuf)) -> bool {
    binary.is_file() && project.join("project.godot").is_file()
}

/// The file a media URL of the page names (`media://localhost/<path>`), with its place held.
fn media_file(app: &tauri::AppHandle, url: &str) -> Result<(PathBuf, ridrs_media::place::Held), String> {
    let request = tauri::http::Request::builder().uri(url).body(Vec::new()).map_err(|e| format!("{url}: {e}"))?;
    let path = media_protocol::media_path(&request).ok_or_else(|| format!("{url} names no media file"))?;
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
    stop(&window, &shared);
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
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let size = window.inner_size().map_err(|e| e.to_string())?;
    let child = Command::new(&binary)
        .arg("--path")
        .arg(&project)
        .args(["--embedded", "--display-driver", "embedded", "--remote-debug"])
        .arg(format!("tcp://127.0.0.1:{port}"))
        .arg("--resolution")
        .arg(format!("{}x{}", size.width, size.height))
        .arg("--")
        .args(&args)
        .spawn()
        .map_err(|e| format!("Godot could not start: {e}"))?;
    {
        let mut inner = shared.lock().unwrap();
        inner.child = Some(child);
        inner.size = (size.width, size.height);
        inner.held = held;
        inner.started = Some(std::time::Instant::now());
    }
    std::thread::spawn(move || {
        let Ok((stream, _)) = listener.accept() else { return };
        let _ = stream.set_nodelay(true);
        // A timetable that cannot go out at once is dropped: the next one follows 50 ms later.
        let _ = stream.set_write_timeout(Some(std::time::Duration::from_millis(20)));
        shared.lock().unwrap().stream = stream.try_clone().ok();
        read_messages(stream, shared, window);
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
pub fn godot_view_status(window: tauri::WebviewWindow, state: tauri::State<'_, GodotView>) -> Status {
    let shared = state.of(&window);
    let mut inner = shared.lock().unwrap();
    let shown = inner.host.is_some() && inner.ready;
    let late = inner.started.is_some_and(|at| at.elapsed() > SHOWN_WITHIN);
    let Some(child) = inner.child.as_mut() else {
        return Status { state: "idle", reason: None };
    };
    match child.try_wait() {
        Ok(Some(exit)) => Status { state: "failed", reason: Some(format!("Godot stopped ({exit})")) },
        Err(error) => Status { state: "failed", reason: Some(error.to_string()) },
        Ok(None) if shown => Status { state: "shown", reason: None },
        Ok(None) if late => {
            Status { state: "failed", reason: Some(format!("Godot showed no picture within {} s", SHOWN_WITHIN.as_secs())) }
        }
        Ok(None) => Status { state: "starting", reason: None },
    }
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
            let size = ((frame.width * scale).round() as u32, (frame.height * scale).round() as u32);
            if size != inner.size && inner.host.is_some() {
                inner.size = size;
                send(&mut inner, "embed:window_size", &[Value::Vector2i(size.0 as i32, size.1 as i32)]);
            }
        }
        send(&mut inner, "ridrs:timetable", &[Value::Float(to), Value::Floats(timetable_floats(&segments))]);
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
    segments.iter().flat_map(|s| [s.from, s.distance, s.rate]).collect()
}

#[tauri::command]
pub async fn godot_view_stop(window: tauri::WebviewWindow, state: tauri::State<'_, GodotView>) -> Result<(), String> {
    stop(&window, &state.of(&window));
    Ok(())
}

fn stop(window: &tauri::WebviewWindow, shared: &Arc<Mutex<Inner>>) {
    let (child, host) = {
        let mut inner = shared.lock().unwrap();
        inner.stream = None;
        inner.thread = 0;
        inner.ready = false;
        inner.held.clear();
        inner.frame = Frame::default();
        inner.started = None;
        (inner.child.take(), inner.host.take())
    };
    if let Some(mut child) = child {
        let _ = child.kill();
        let _ = child.wait();
    }
    if let Some(host) = host {
        let _ = window.run_on_main_thread(move || {
            let host = host;
            let _: () = unsafe { msg_send![&*host.0, removeFromSuperlayer] };
        });
        let _ = window.with_webview(|webview| set_draws_background(webview.inner() as *mut AnyObject, true));
    }
}

fn read_messages(mut stream: TcpStream, shared: Arc<Mutex<Inner>>, window: tauri::WebviewWindow) {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 65536];
    loop {
        let Ok(n) = stream.read(&mut chunk) else { return };
        if n == 0 {
            return;
        }
        buffer.extend_from_slice(&chunk[..n]);
        while buffer.len() >= 4 {
            let length = u32::from_le_bytes([buffer[0], buffer[1], buffer[2], buffer[3]]) as usize;
            if buffer.len() < 4 + length {
                break;
            }
            let body: Vec<u8> = buffer.drain(..4 + length).skip(4).collect();
            let mut at = 0;
            let Some(Value::Array(message)) = decode(&body, &mut at) else { continue };
            let (Some(Value::String(name)), Some(Value::Int(thread))) = (message.first(), message.get(1)) else { continue };
            {
                let mut inner = shared.lock().unwrap();
                if inner.thread == 0 {
                    inner.thread = *thread;
                }
            }
            match (name.as_str(), message.get(2)) {
                ("game_view:set_context_id", Some(Value::Array(data))) => {
                    if let Some(Value::Int(context)) = data.first() {
                        let context = *context as u32;
                        let target = window.clone();
                        let shared = shared.clone();
                        let _ = window.run_on_main_thread(move || attach(&target, &shared, context));
                    }
                }
                ("ridrs:ready", _) => shared.lock().unwrap().ready = true,
                ("output", Some(Value::Array(data))) => {
                    for part in data {
                        if let Value::Array(lines) = part {
                            for line in lines {
                                if let Value::String(line) = line {
                                    println!("godot: {line}");
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

/// Shows Godot's context below the web view and below the native video layer (main thread).
fn attach(window: &tauri::WebviewWindow, shared: &Arc<Mutex<Inner>>, context: u32) {
    let Some(class) = AnyClass::get(c"CALayerHost") else {
        eprintln!("godot view: this macOS has no CALayerHost");
        return;
    };
    let host: Retained<AnyObject> = unsafe { msg_send![class, new] };
    unsafe {
        let _: () = msg_send![&*host, setContextId: context];
        // Behind every other sublayer: the video layer, inserted later at index 0 too, stays above.
        let _: () = msg_send![&*host, setZPosition: -1.0f64];
    }
    let shared_for_view = shared.clone();
    let host_for_view = SendLayer(host);
    let _ = window.with_webview(move |webview| {
        let host_for_view = host_for_view;
        let view = webview.inner() as *mut AnyObject;
        let Some(view) = (unsafe { view.as_ref() }) else { return };
        let superview: Option<Retained<AnyObject>> = unsafe { msg_send![view, superview] };
        let Some(superview) = superview else { return };
        unsafe {
            let _: () = msg_send![&*superview, setWantsLayer: true];
            let layer: Option<Retained<AnyObject>> = msg_send![&*superview, layer];
            let Some(layer) = layer else { return };
            let _: () = msg_send![&*layer, insertSublayer: &*host_for_view.0, atIndex: 0u32];
        }
        set_draws_background(view as *const AnyObject as *mut AnyObject, false);
        shared_for_view.lock().unwrap().host = Some(host_for_view);
    });
    // Godot renders at the area's size once it is known.
    {
        let mut inner = shared.lock().unwrap();
        let frame = inner.frame;
        if frame.width > 0.0 && frame.height > 0.0 {
            let scale = window.scale_factor().unwrap_or(2.0);
            let size = ((frame.width * scale).round() as u32, (frame.height * scale).round() as u32);
            inner.size = size;
            send(&mut inner, "embed:window_size", &[Value::Vector2i(size.0 as i32, size.1 as i32)]);
        }
    }
    place_host(window, shared);
}

/// Puts the host layer at the top left of the area the page gave (the whole window before it
/// gave one), at the screen's scale, as the Godot editor places an embedded game.
fn place_host(window: &tauri::WebviewWindow, shared: &Arc<Mutex<Inner>>) {
    let (host, frame) = {
        let inner = shared.lock().unwrap();
        match &inner.host {
            Some(host) => (SendLayer(host.0.clone()), inner.frame),
            None => return,
        }
    };
    let scale = window.scale_factor().unwrap_or(2.0);
    let _ = window.with_webview(move |webview| {
        let host = host;
        let view = webview.inner() as *mut AnyObject;
        let Some(view) = (unsafe { view.as_ref() }) else { return };
        let superview: Option<Retained<AnyObject>> = unsafe { msg_send![view, superview] };
        let Some(superview) = superview else { return };
        let bounds: objc2_foundation::NSRect = unsafe { msg_send![&*superview, frame] };
        // Core Animation's y grows upwards here: the area's top is the window's height less its y.
        let (x, top) = (frame.x, bounds.size.height - frame.y);
        unsafe {
            let _: () = msg_send![&*host.0, setContentsScale: scale];
            let _: () = msg_send![&*host.0, setPosition: NSPoint::new(x, top)];
        }
    });
}

fn set_draws_background(view: *mut AnyObject, draws: bool) {
    let Some(view) = (unsafe { view.as_ref() }) else { return };
    let key = NSString::from_str("drawsBackground");
    let value = NSNumber::new_bool(draws);
    unsafe {
        let _: () = msg_send![view, setValue: &*value, forKey: &*key];
    }
}

// --- Godot's Variant encoding (core/io/marshalls.cpp): the few types the messages use ---------------

#[derive(Debug, PartialEq)]
enum Value {
    String(String),
    Int(i64),
    Float(f64),
    Vector2i(i32, i32),
    /// A `PackedFloat64Array`.
    Floats(Vec<f64>),
    Array(Vec<Value>),
    Other,
}

fn send(inner: &mut Inner, name: &str, data: &[Value]) {
    let thread = inner.thread;
    let Some(stream) = inner.stream.as_mut() else { return };
    if thread == 0 {
        return;
    }
    let _ = stream.write_all(&packet(name, thread, data));
}

/// A message to Godot: its length, then the Variant array `[name, thread id, data]`.
fn packet(name: &str, thread: i64, data: &[Value]) -> Vec<u8> {
    let mut body = Vec::new();
    encode_array(
        &mut body,
        |out| {
            encode(out, &Value::String(name.into()));
            encode(out, &Value::Int(thread));
            encode_array(out, |out| data.iter().for_each(|value| encode(out, value)), data.len());
        },
        3,
    );
    let mut packet = (body.len() as u32).to_le_bytes().to_vec();
    packet.extend_from_slice(&body);
    packet
}

fn encode_array(out: &mut Vec<u8>, items: impl FnOnce(&mut Vec<u8>), count: usize) {
    out.extend_from_slice(&28u32.to_le_bytes());
    out.extend_from_slice(&(count as u32).to_le_bytes());
    items(out);
}

fn encode(out: &mut Vec<u8>, value: &Value) {
    match value {
        Value::String(text) => {
            out.extend_from_slice(&4u32.to_le_bytes());
            out.extend_from_slice(&(text.len() as u32).to_le_bytes());
            out.extend_from_slice(text.as_bytes());
            while out.len() % 4 != 0 {
                out.push(0);
            }
        }
        Value::Int(number) => {
            out.extend_from_slice(&(2u32 | 1 << 16).to_le_bytes());
            out.extend_from_slice(&number.to_le_bytes());
        }
        Value::Float(number) => {
            out.extend_from_slice(&(3u32 | 1 << 16).to_le_bytes());
            out.extend_from_slice(&number.to_le_bytes());
        }
        Value::Vector2i(x, y) => {
            out.extend_from_slice(&6u32.to_le_bytes());
            out.extend_from_slice(&x.to_le_bytes());
            out.extend_from_slice(&y.to_le_bytes());
        }
        Value::Floats(numbers) => {
            out.extend_from_slice(&33u32.to_le_bytes());
            out.extend_from_slice(&(numbers.len() as u32).to_le_bytes());
            numbers.iter().for_each(|number| out.extend_from_slice(&number.to_le_bytes()));
        }
        Value::Array(items) => encode_array(out, |out| items.iter().for_each(|item| encode(out, item)), items.len()),
        Value::Other => {}
    }
}

fn read_u32(data: &[u8], at: &mut usize) -> Option<u32> {
    let bytes = data.get(*at..*at + 4)?;
    *at += 4;
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

fn read_text(data: &[u8], at: &mut usize) -> Option<String> {
    let length = read_u32(data, at)? as usize;
    let bytes = data.get(*at..*at + length)?;
    *at += length;
    while *at % 4 != 0 {
        *at += 1;
    }
    Some(String::from_utf8_lossy(bytes).into_owned())
}

/// Decodes what it knows and stops at the first other type: a packet's length frames it anyway.
fn decode(data: &[u8], at: &mut usize) -> Option<Value> {
    let header = read_u32(data, at)?;
    let wide = header & (1 << 16) != 0;
    match header & 0xFF {
        2 if wide => {
            let bytes = data.get(*at..*at + 8)?;
            *at += 8;
            Some(Value::Int(i64::from_le_bytes(bytes.try_into().ok()?)))
        }
        2 => Some(Value::Int(read_u32(data, at)? as i32 as i64)),
        4 => Some(Value::String(read_text(data, at)?)),
        28 => {
            let count = read_u32(data, at)? & 0x7FFF_FFFF;
            let mut items = Vec::new();
            for _ in 0..count {
                match decode(data, at) {
                    Some(item) => items.push(item),
                    None => {
                        items.push(Value::Other);
                        break;
                    }
                }
            }
            Some(Value::Array(items))
        }
        33 => {
            let count = read_u32(data, at)? as usize;
            let mut numbers = Vec::with_capacity(count);
            for _ in 0..count {
                let bytes = data.get(*at..*at + 8)?;
                *at += 8;
                numbers.push(f64::from_le_bytes(bytes.try_into().ok()?));
            }
            Some(Value::Floats(numbers))
        }
        34 => {
            let count = read_u32(data, at)?;
            let mut items = Vec::new();
            for _ in 0..count {
                items.push(Value::String(read_text(data, at)?));
            }
            Some(Value::Array(items))
        }
        _ => None,
    }
}

/// Godot ends with its window: a closed window's process is killed and forgotten.
pub fn window_destroyed(app: &tauri::AppHandle, label: &str) {
    let Some(state) = app.try_state::<GodotView>() else { return };
    let removed = state.views.lock().unwrap().remove(label);
    if let Some(shared) = removed {
        let mut inner = shared.lock().unwrap();
        inner.stream = None;
        inner.held.clear();
        if let Some(mut child) = inner.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// Godot ends with the app.
impl Drop for GodotView {
    fn drop(&mut self) {
        if let Ok(views) = self.views.lock() {
            for shared in views.values() {
                if let Ok(mut inner) = shared.lock() {
                    if let Some(mut child) = inner.child.take() {
                        let _ = child.kill();
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_timetable_decodes_as_godot_reads_it() {
        let segments = [Segment { from: 1000.0, distance: 450.5, rate: 8.0 }, Segment { from: 1050.0, distance: 450.9, rate: 8.2 }];
        let bytes = packet("ridrs:timetable", 42, &[Value::Float(1150.0), Value::Floats(timetable_floats(&segments))]);
        assert_eq!(u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize, bytes.len() - 4);
        let mut at = 0;
        // Floats alone are not decoded (Godot never sends them to us): the array stops there.
        let Some(Value::Array(message)) = decode(&bytes[4..], &mut at) else { panic!("not an array") };
        assert_eq!(message[0], Value::String("ridrs:timetable".into()));
        assert_eq!(message[1], Value::Int(42));
        // The packed array after the float, as Godot lays it out: type 33, count, doubles.
        let floats_at = bytes.len() - 4 - (4 + 4 + 6 * 8);
        let mut at = floats_at;
        assert_eq!(decode(&bytes[4..], &mut at), Some(Value::Floats(vec![1000.0, 450.5, 8.0, 1050.0, 450.9, 8.2])));
        assert_eq!(at, bytes.len() - 4);
    }

    #[test]
    fn strings_are_padded_to_four_bytes() {
        let mut out = Vec::new();
        encode(&mut out, &Value::String("embed".into()));
        assert_eq!(out.len(), 4 + 4 + 8);
        let mut at = 0;
        assert_eq!(decode(&out, &mut at), Some(Value::String("embed".into())));
        assert_eq!(at, out.len());
    }

    #[test]
    fn the_context_id_godot_sends_is_read() {
        // ["game_view:set_context_id", thread, [id]] with a 32-bit int, as Godot encodes small ints.
        let mut body = Vec::new();
        encode_array(
            &mut body,
            |out| {
                encode(out, &Value::String("game_view:set_context_id".into()));
                encode(out, &Value::Int(7));
                out.extend_from_slice(&28u32.to_le_bytes());
                out.extend_from_slice(&1u32.to_le_bytes());
                out.extend_from_slice(&2u32.to_le_bytes());
                out.extend_from_slice(&3_047_308_996u32.to_le_bytes());
            },
            3,
        );
        let mut at = 0;
        let Some(Value::Array(message)) = decode(&body, &mut at) else { panic!("not an array") };
        assert_eq!(message[2], Value::Array(vec![Value::Int(3_047_308_996u32 as i32 as i64)]));
    }

    #[test]
    fn godot_output_lines_are_read() {
        let mut body = Vec::new();
        body.extend_from_slice(&34u32.to_le_bytes());
        body.extend_from_slice(&2u32.to_le_bytes());
        for line in ["one", "two!"] {
            let mut out = Vec::new();
            encode(&mut out, &Value::String(line.into()));
            body.extend_from_slice(&out[4..]);
        }
        let mut at = 0;
        assert_eq!(
            decode(&body, &mut at),
            Some(Value::Array(vec![Value::String("one".into()), Value::String("two!".into())]))
        );
    }
}
