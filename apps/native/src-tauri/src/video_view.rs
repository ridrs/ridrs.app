// SPDX-License-Identifier: AGPL-3.0-or-later

//! The provider side of `world.video-view` (ADR 0144, plugins/world-video-view-tauri): a route's
//! video shown by an `AVSampleBufferDisplayLayer` below the web view of the main window, on the Mac.
//!
//! The video world's worker reads and demuxes the video; the samples come here as the raw body of
//! `video_view_samples` and are enqueued to the layer, which decodes them itself (VP9 through the
//! supplemental decoder) and shows HDR with EDR. The layer's control timebase follows the video
//! world's timetable: segments of a rate over display time in the page's clock, which a thread here
//! maps to the host clock and sets when each segment begins. The web view stops drawing its
//! background, so the page shows the layer where it is transparent, as for Godot (ADR 0100).

mod codec;
mod packet;
#[cfg(target_os = "macos")]
mod platform;
#[cfg(test)]
mod tests;
mod timing;

use crate::window_frame::Frame;
use codec::*;
use packet::{parse_samples, RawSample};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
};
use timing::*;

/// The app state `world.video-view` as the plugin reports it.
#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum Status {
    Idle,
    Shown { frames: u64 },
    Failed { reason: String },
}

/// Replacing or closing a slot invalidates an open still waiting for the UI thread.
#[derive(Default)]
pub struct VideoView {
    slots: Mutex<HashMap<String, Arc<Slot>>>,
}
#[derive(Default)]
struct Slot {
    layer: OnceLock<Arc<platform::Layer>>,
}
impl VideoView {
    fn layer(&self, label: &str) -> Result<Arc<platform::Layer>, String> {
        self.slots
            .lock()
            .unwrap()
            .get(label)
            .and_then(|s| s.layer.get())
            .cloned()
            .ok_or_else(|| "The video layer is not open".to_string())
    }
    pub fn close(&self, label: &str) {
        let removed = self.slots.lock().unwrap().remove(label);
        drop(removed);
    }
}

#[cfg(target_os = "macos")]
use crate::window_frame::{Backdrop, CgImage};
#[cfg(target_os = "macos")]
impl VideoView {
    /// What the open video layer currently shows behind the web view; `None` when no layer is open.
    pub fn backdrop(&self, label: &str) -> Option<Backdrop> {
        let layer = self.layer(label).ok()?;
        layer.visible().then(|| layer.backdrop())
    }
}
#[tauri::command]
pub fn video_view_available() -> Result<(), String> {
    platform::available()
}

#[tauri::command]
pub async fn video_view_open(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, VideoView>,
    video: OpenRequest,
    on_status: tauri::ipc::Channel<Status>,
) -> Result<(), String> {
    let label = window.label().to_owned();
    let slot = Arc::new(Slot::default());
    let old = state
        .slots
        .lock()
        .unwrap()
        .insert(label.clone(), slot.clone());
    drop(old);
    let weak = Arc::downgrade(&slot);
    drop(slot);
    let opened = platform::Layer::open(&window, &video, on_status, weak.clone());
    let current = weak.upgrade().ok_or("Video open cancelled")?;
    match opened {
        Ok(layer) => {
            let _ = current.layer.set(Arc::new(layer));
            Ok(())
        }
        Err(reason) => {
            let mut slots = state.slots.lock().unwrap();
            if slots.get(&label).is_some_and(|s| Arc::ptr_eq(s, &current)) {
                slots.remove(&label);
            }
            Err(reason)
        }
    }
}

#[tauri::command]
pub fn video_view_samples(
    window: tauri::WebviewWindow,
    request: tauri::ipc::Request<'_>,
    state: tauri::State<'_, VideoView>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("The samples come as a raw body".into());
    };
    let samples = parse_samples(body)?;

    state.layer(window.label())?.enqueue(&samples)
}

#[tauri::command]
pub fn video_view_timetable(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, VideoView>,
    timetable: Timetable,
) -> Result<(), String> {
    state.layer(window.label())?.timetable(timetable);
    Ok(())
}
#[tauri::command]
pub fn video_view_flush(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, VideoView>,
) -> Result<(), String> {
    state.layer(window.label())?.flush();
    Ok(())
}
#[tauri::command]
pub async fn video_view_close(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, VideoView>,
) -> Result<(), String> {
    state.close(window.label());
    Ok(())
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::{OpenRequest, RawSample, Status, Timetable};

    pub fn available() -> Result<(), String> {
        Err("The native video layer is only on the Mac".into())
    }

    pub struct Layer;

    impl Layer {
        pub fn open(
            _window: &tauri::WebviewWindow,
            _video: &OpenRequest,
            _on_status: tauri::ipc::Channel<Status>,
            _slot: std::sync::Weak<super::Slot>,
        ) -> Result<Self, String> {
            available().map(|()| Layer)
        }
        pub fn enqueue(&self, _samples: &[RawSample<'_>]) -> Result<(), String> {
            Ok(())
        }
        pub fn timetable(&self, _timetable: Timetable) {}
        pub fn flush(&self) {}
    }
}
