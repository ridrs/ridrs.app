// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{send, Inner, Value};
use crate::window_layers::{self, Kind};
use objc2::{
    msg_send,
    rc::Retained,
    runtime::{AnyClass, AnyObject},
    MainThreadMarker,
};
use objc2_foundation::{NSPoint, NSRect};
use std::sync::{Arc, Mutex};

fn context_host(context: u32) -> Result<Retained<AnyObject>, String> {
    let class = AnyClass::get(c"CALayerHost").ok_or("This Mac has no CALayerHost")?;
    if class.instance_method(objc2::sel!(setContextId:)).is_none() {
        return Err("Cannot attach a Godot context on this Mac".into());
    }
    unsafe {
        let host: Retained<AnyObject> = msg_send![class, new];
        let _: () = msg_send![&*host, setContextId: context];
        Ok(host)
    }
}

pub(super) fn attach(
    window: &tauri::WebviewWindow,
    shared: &Arc<Mutex<Inner>>,
    context: u32,
    generation: u64,
) {
    let target = window.clone();
    let scene = shared.clone();
    let scale = window.scale_factor().unwrap_or(2.0);
    let result = window.with_webview(move |webview| {
        if !scene.lock().unwrap().active(generation) {
            return;
        }
        let result = (|| -> Result<_, String> {
            let main = MainThreadMarker::new().ok_or("Godot requires the main thread")?;
            let view = unsafe { (webview.inner() as *const AnyObject).as_ref() }
                .ok_or("Missing Godot web view")?;
            window_layers::install(
                main,
                target.clone(),
                view,
                Kind::Road,
                context_host(context)?,
            )
        })();
        let mut inner = scene.lock().unwrap();
        if !inner.active(generation) {
            return;
        }
        match result {
            Err(reason) => {
                inner.fail(generation, reason);
                return;
            }
            Ok(host) => inner.host = Some(Arc::new(host)),
        }
        let frame = inner.frame;
        if frame.width > 0.0 && frame.height > 0.0 {
            let size = (
                (frame.width * scale).round() as u32,
                (frame.height * scale).round() as u32,
            );
            inner.size = size;
            send(
                &mut inner,
                "embed: window_size",
                &[Value::Vector2i(size.0 as i32, size.1 as i32)],
            );
        }
        drop(inner);
        place_host(&target, &scene);
    });
    if let Err(error) = result {
        shared.lock().unwrap().fail(generation, error.to_string());
    }
}

pub(super) fn place_host(window: &tauri::WebviewWindow, shared: &Mutex<Inner>) {
    let (host, frame) = {
        let inner = shared.lock().unwrap();
        let Some(host) = inner.host.clone() else {
            return;
        };
        (host, inner.frame)
    };
    let scale = window.scale_factor().unwrap_or(2.0);
    host.layout(move |_, container, layer| unsafe {
        let bounds: NSRect = msg_send![container, frame];
        let _: () = msg_send![layer, setContentsScale: scale];
        let _: () =
            msg_send![layer, setPosition: NSPoint::new(frame.x, bounds.size.height-frame.y)];
    });
}
