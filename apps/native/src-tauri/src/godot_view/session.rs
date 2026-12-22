// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{Frame, Status, SHOWN_WITHIN};
use crate::window_layers::Lease;
use std::{net::TcpStream, process::Child, sync::Arc};

#[derive(Default)]
pub(super) struct Inner {
    pub(super) snapshots: super::snapshot::Snapshots,
    pub(super) generation: u64,
    pub(super) failure: Option<String>,
    pub(super) child: Option<Child>,
    pub(super) stream: Option<TcpStream>,
    /// Godot drops messages for a thread it does not know: its main thread's id, from its messages.
    pub(super) thread: i64,
    /// The `CALayerHost` once Godot sent its context (main thread only).
    pub(super) host: Option<Arc<Lease>>,
    /// Where the picture goes in the window, CSS px (points) from its top left.
    pub(super) frame: Frame,
    /// Physical pixels last told to Godot.
    pub(super) size: (u32, u32),
    /// Godot said its picture is stable (`ridrs:ready`, apps/godot-route/route.gd).
    pub(super) ready: bool,
    /// The media places the scene's files lie in, held while Godot reads them.
    pub(super) held: Vec<ridrs_media::place::Held>,
    /// When Godot was started: a picture not shown by `SHOWN_WITHIN` after it counts as failed.
    pub(super) started: Option<std::time::Instant>,
}

impl Inner {
    pub(super) fn active(&self, generation: u64) -> bool {
        self.generation == generation && self.failure.is_none()
    }

    pub(super) fn disconnect(&mut self) {
        self.snapshots = Default::default();
        if let Some(stream) = self.stream.take() {
            // The reader owns a clone. Dropping just this handle leaves it blocked.
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }

    pub(super) fn invalidate(&mut self) -> u64 {
        self.generation += 1;
        self.failure = None;
        self.disconnect();
        self.host.take();
        self.started = None;
        self.frame = Frame::default();
        self.thread = 0;
        self.ready = false;
        self.generation
    }

    pub(super) fn reap(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.held.clear();
    }

    pub(super) fn shutdown(&mut self) {
        self.invalidate();
        self.reap();
    }

    pub(super) fn fail(&mut self, generation: u64, reason: String) {
        if self.active(generation) {
            self.failure = Some(reason);
            self.disconnect();
            self.host.take();
            self.started = None;
            self.frame = Frame::default();
            self.reap();
        }
    }

    pub(super) fn receive(&mut self, generation: u64, thread: i64, name: &str) -> bool {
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

pub(super) fn status(inner: &mut Inner) -> Status {
    if let Some(reason) = &inner.failure {
        return Status {
            state: "failed",
            reason: Some(reason.clone()),
        };
    }
    let shown = inner.host.is_some() && inner.ready;
    let late = inner.started.is_some_and(|at| at.elapsed() > SHOWN_WITHIN);
    let Some(child) = inner.child.as_mut() else {
        return Status {
            state: "idle",
            reason: None,
        };
    };
    let status = match child.try_wait() {
        Ok(Some(exit)) => Status {
            state: "failed",
            reason: Some(format!("Godot stopped ({exit})")),
        },
        Err(error) => Status {
            state: "failed",
            reason: Some(error.to_string()),
        },
        Ok(None) if shown => Status {
            state: "shown",
            reason: None,
        },
        Ok(None) if late => Status {
            state: "failed",
            reason: Some(format!(
                "Godot showed no picture within {} s",
                SHOWN_WITHIN.as_secs()
            )),
        },
        Ok(None) => Status {
            state: "starting",
            reason: None,
        },
    };
    if let Some(reason) = &status.reason {
        inner.fail(inner.generation, reason.clone());
    }
    status
}
