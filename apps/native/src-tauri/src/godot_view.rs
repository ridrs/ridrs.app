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
    exiting: std::sync::atomic::AtomicBool,
    views: Mutex<HashMap<String, Arc<Mutex<Inner>>>>,
}

impl GodotView {
    pub fn end_all(&self) {
        self.exiting.store(true, std::sync::atomic::Ordering::Release);
        let views = std::mem::take(&mut *self.views.lock().unwrap_or_else(|e| e.into_inner()));
        for shared in views.into_values() {
            shared.lock().unwrap_or_else(|e| e.into_inner()).shutdown();
        }
    }

    fn of(&self, window: &tauri::WebviewWindow) -> Arc<Mutex<Inner>> {
        self.views.lock().unwrap().entry(window.label().to_string()).or_default().clone()
    }
}

#[derive(Default)]
struct Inner {
    generation: u64,
    failure: Option<String>,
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

impl Inner {
    fn active(&self, generation: u64) -> bool {
        self.generation == generation && self.failure.is_none()
    }

    fn disconnect(&mut self) {
        if let Some(stream) = self.stream.take() {
            // The reader owns a clone. Dropping just this handle leaves it blocked.
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }

    fn invalidate(&mut self) -> u64 {
        self.generation += 1;
        self.failure = None;
        self.disconnect();
        self.thread = 0;
        self.ready = false;
        self.generation
    }

    fn reap(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.held.clear();
    }

    fn shutdown(&mut self) {
        self.invalidate();
        self.reap();
    }

    fn fail(&mut self, generation: u64, reason: String) {
        if self.active(generation) {
            self.failure = Some(reason);
            self.disconnect();
            self.reap();
        }
    }

    fn receive(&mut self, generation: u64, thread: i64, name: &str) -> bool {
        if !self.active(generation) {
            return false;
        }
        if self.thread == 0 {
            self.thread = thread;
        }
        if name == "ridrs:ready" {
            self.ready = true;
        }
        true
    }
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
            let binary = repository.join(up).join("tools/godot/Godot.app/Contents/MacOS/Godot");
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
    let generation = stop(&window, &shared);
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
            .args(["--embedded", "--display-driver", "embedded", "--remote-debug"])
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
    std::thread::spawn(move || {
        match accept(&listener, &shared, generation) {
            Ok(Some(stream)) => {
                drop(listener);
                read_messages(stream, shared.clone(), window, generation);
                shared.lock().unwrap().fail(generation, "Godot disconnected".into());
            }
            Ok(None) => {}
            Err(error) => shared.lock().unwrap().fail(generation, error.to_string()),
        }
    });
    Ok(())
}

/// Stop and replacement must release the listener even if Godot never connects.
fn accept(listener: &TcpListener, shared: &Mutex<Inner>, generation: u64) -> std::io::Result<Option<TcpStream>> {
    loop {
        {
            let mut inner = shared.lock().unwrap();
            if !inner.active(generation) || inner.started.is_some_and(|at| at.elapsed() >= SHOWN_WITHIN) {
                return Ok(None);
            }
            if let Some(child) = inner.child.as_mut() {
                if child.try_wait()?.is_some() {
                    return Ok(None);
                }
            }
        }
        match listener.accept() {
            Ok((stream, _)) => {
                stream.set_nonblocking(false)?;
                stream.set_nodelay(true)?;
                stream.set_write_timeout(Some(std::time::Duration::from_millis(20)))?;
                let mut inner = shared.lock().unwrap();
                if !inner.active(generation) {
                    return Ok(None);
                }
                inner.stream = Some(stream.try_clone()?);
                return Ok(Some(stream));
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            Err(error) => return Err(error),
        }
    }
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
    if let Some(reason) = &inner.failure {
        return Status { state: "failed", reason: Some(reason.clone()) };
    }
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

fn stop(window: &tauri::WebviewWindow, shared: &Arc<Mutex<Inner>>) -> u64 {
    let (host, generation) = {
        let mut inner = shared.lock().unwrap();
        let generation = inner.invalidate();
        inner.reap();
        inner.frame = Frame::default();
        inner.started = None;
        (inner.host.take(), generation)
    };
    if let Some(host) = host {
        let _ = window.run_on_main_thread(move || {
            let host = host;
            let _: () = unsafe { msg_send![&*host.0, removeFromSuperlayer] };
        });
        let shared = shared.clone();
        let _ = window.with_webview(move |webview| {
            if shared.lock().unwrap().host.is_none() {
                set_draws_background(webview.inner() as *mut AnyObject, true);
            }
        });
    }
    generation
}

fn read_messages(mut stream: TcpStream, shared: Arc<Mutex<Inner>>, window: tauri::WebviewWindow, generation: u64) {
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
            if !shared.lock().unwrap().receive(generation, *thread, name) {
                return;
            }
            match (name.as_str(), message.get(2)) {
                ("game_view:set_context_id", Some(Value::Array(data))) => {
                    if let Some(Value::Int(context)) = data.first() {
                        let context = *context as u32;
                        let target = window.clone();
                        let shared = shared.clone();
                        let _ = window.run_on_main_thread(move || attach(&target, &shared, context, generation));
                    }
                }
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
fn attach(window: &tauri::WebviewWindow, shared: &Arc<Mutex<Inner>>, context: u32, generation: u64) {
    if !shared.lock().unwrap().active(generation) {
        return;
    }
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
        if !shared_for_view.lock().unwrap().active(generation) {
            return;
        }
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
        // The window may have stopped while Core Animation was installing the host.
        let mut inner = shared_for_view.lock().unwrap();
        if !inner.active(generation) {
            drop(inner);
            let _: () = unsafe { msg_send![&*host_for_view.0, removeFromSuperlayer] };
            set_draws_background(view as *const AnyObject as *mut AnyObject, true);
            return;
        }
        let previous = inner.host.replace(host_for_view);
        drop(inner);
        if let Some(previous) = previous {
            let _: () = unsafe { msg_send![&*previous.0, removeFromSuperlayer] };
        }
    });
    // Godot renders at the area's size once it is known.
    {
        let mut inner = shared.lock().unwrap();
        if !inner.active(generation) {
            return;
        }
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
    // A timeout may already have written the length or a prefix of the body.
    // Sending another packet would corrupt the framing of every later message.
    if let Err(error) = stream.write_all(&packet(name, thread, data)) {
        inner.fail(inner.generation, format!("Godot write failed: {error}"));
    }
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
        shared.lock().unwrap().shutdown();
    }
}

impl Drop for GodotView {
    fn drop(&mut self) {
        self.end_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exit_closes_all_views_even_without_window_destroyed() {
        let views = GodotView::default();
        let children = ["main", "road"].map(|label| {
            let child = Command::new("sleep").arg("3").spawn().unwrap();
            let id = rustix::process::Pid::from_child(&child);
            let shared = Arc::new(Mutex::new(Inner { child: Some(child), ..Inner::default() }));
            views.views.lock().unwrap().insert(label.into(), shared.clone());
            (id, shared)
        });
        views.end_all();
        views.end_all();
        for (id, shared) in children {
            assert!(rustix::process::test_kill_process(id).is_err());
            let inner = shared.lock().unwrap();
            assert!(inner.child.is_none());
            assert!(!inner.active(0));
        }
    }

    #[test]
    fn stop_interrupts_accept_and_old_messages_cannot_change_the_new_scene() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let shared = Arc::new(Mutex::new(Inner::default()));
        let worker = shared.clone();
        let (done, ended) = std::sync::mpsc::channel();
        let join = std::thread::spawn(move || {
            assert!(accept(&listener, &worker, 0).unwrap().is_none());
            done.send(()).unwrap();
        });
        std::thread::sleep(std::time::Duration::from_millis(50));
        let next = shared.lock().unwrap().invalidate();
        ended.recv_timeout(std::time::Duration::from_secs(2)).unwrap();
        join.join().unwrap();
        let mut inner = shared.lock().unwrap();
        assert!(!inner.receive(0, 7, "ridrs:ready"));
        inner.fail(0, "old reader".into());
        assert!(!inner.ready && inner.thread == 0 && inner.active(next));
        assert!(inner.receive(next, 8, "ridrs:ready"));
        assert!(inner.ready && inner.thread == 8);
    }

    #[test]
    fn a_failed_write_closes_both_halves_and_rejects_later_messages() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut peer = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (stream, _) = listener.accept().unwrap();
        stream.shutdown(std::net::Shutdown::Write).unwrap();
        let mut inner = Inner { stream: Some(stream), thread: 1, ..Inner::default() };
        send(&mut inner, "ridrs:timetable", &[]);
        assert!(inner.stream.is_none());
        assert!(inner.failure.as_ref().unwrap().contains("write failed"));
        assert!(!inner.receive(0, 1, "ridrs:ready"));
        assert_eq!(peer.read(&mut [0]).unwrap(), 0);
    }

    #[test]
    fn webview_timetable_and_status_match_the_native_protocol() {
        let cases: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/contracts/native-ipc.json"
        )).unwrap();
        let f = &cases["godot"];
        assert_eq!(f["start"], __tauri_command_name_godot_view_start!());
        assert_eq!(f["status"], __tauri_command_name_godot_view_status!());
        assert_eq!(f["timetable"], __tauri_command_name_godot_view_timetable!());
        assert_eq!(f["stop"], __tauri_command_name_godot_view_stop!());
        let table = &f["table"];
        let segments: Vec<Segment> = serde_json::from_value(table["segments"].clone()).unwrap();
        let frame: Frame = serde_json::from_value(table["frame"].clone()).unwrap();
        assert_eq!((frame.x, frame.y, frame.width, frame.height), (8., 12., 800., 600.));
        let to = table["to"].as_f64().unwrap();
        assert_eq!(to - segments[0].from, 150.);
        let floats = timetable_floats(&segments);
        assert_eq!(floats, [1_700_000_000_000., 450.5, 8., 1_700_000_000_050., 450.9, 8.2]);
        let wire = packet("ridrs:timetable", 42, &[Value::Float(to), Value::Floats(floats.clone())]);
        let end = wire.len();
        assert_eq!(&wire[end-64..end-56], &to.to_le_bytes());
        assert_eq!(&wire[end-48..], floats.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<_>>());
        let shown = Status { state: "shown", reason: None };
        let failed = Status { state: "failed", reason: Some("Godot disconnected".into()) };
        assert_eq!(serde_json::to_value(shown).unwrap(), f["shown"]);
        assert_eq!(serde_json::to_value(failed).unwrap(), f["failed"]);
    }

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
