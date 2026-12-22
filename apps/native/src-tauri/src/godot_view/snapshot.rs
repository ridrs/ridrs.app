// SPDX-License-Identifier: AGPL-3.0-or-later

//! CALayerHost surfaces belong to Godot's process. Request an image of its own
//! viewport, tied to this scene and window. Never block its reader on the consumer.

use super::{send, GodotView, Inner, Value};
use crate::window_frame::Frame;
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

#[derive(Default)]
pub(super) struct Snapshots {
    pub supported: bool,
    next: i64,
    pending: std::collections::HashMap<i64, Pending>,
}
struct Pending {
    sender: mpsc::Sender<Vec<u8>>,
    total: Option<usize>,
    png: Vec<u8>,
}

impl Snapshots {
    fn begin(&mut self) -> Option<(i64, mpsc::Receiver<Vec<u8>>)> {
        if !self.supported || self.pending.len() >= 2 {
            return None;
        }
        self.next += 1;
        let (sender, receiver) = mpsc::channel();
        self.pending.insert(
            self.next,
            Pending {
                sender,
                total: None,
                png: Vec::new(),
            },
        );
        Some((self.next, receiver))
    }
    pub fn chunk(&mut self, data: &[Value]) {
        let [Value::Int(token), Value::Int(offset), Value::Int(total), Value::Bytes(bytes)] = data
        else {
            return;
        };
        let Some(request) = self.pending.get_mut(token) else {
            return;
        };
        let size = *total as usize;
        if !(1..=32 * 1024 * 1024).contains(&size)
            || request.png.len() != *offset as usize
            || bytes.is_empty()
            || request.png.len() + bytes.len() > size
            || *request.total.get_or_insert(size) != size
        {
            self.pending.remove(token);
            return;
        }
        request.png.extend_from_slice(bytes);
        if request.png.len() == size {
            if let Some(done) = self.pending.remove(token) {
                let _ = done.sender.send(done.png);
            }
        }
    }
}

pub(crate) struct RoadCapture {
    scene: Arc<Mutex<Inner>>,
    generation: u64,
    token: i64,
    frame: Frame,
    receiver: mpsc::Receiver<Vec<u8>>,
}

impl GodotView {
    pub(crate) fn capture(&self, label: &str, cover: Option<Frame>) -> Option<RoadCapture> {
        let scene = self.views.lock().unwrap().get(label)?.clone();
        let mut inner = scene.lock().unwrap();
        if !inner.ready || inner.host.is_none() {
            return None;
        }
        let generation = inner.generation;
        let frame = inner.frame;
        if cover.is_some_and(|front| covers(front, frame)) {
            return None;
        }
        let (token, receiver) = inner.snapshots.begin()?;
        send(&mut inner, "ridrs:snapshot", &[Value::Int(token)]);
        drop(inner);
        Some(RoadCapture {
            scene,
            generation,
            token,
            frame,
            receiver,
        })
    }
}

fn covers(front: Frame, back: Frame) -> bool {
    front.x <= back.x
        && front.y <= back.y
        && front.x + front.width >= back.x + back.width
        && front.y + front.height >= back.y + back.height
}

impl Drop for RoadCapture {
    fn drop(&mut self) {
        // A WebKit failure can abandon a request before finish runs.
        let mut inner = self.scene.lock().unwrap_or_else(|e| e.into_inner());
        if inner.generation == self.generation {
            inner.snapshots.pending.remove(&self.token);
        }
    }
}

impl RoadCapture {
    pub(crate) fn finish(self) -> Option<(Frame, Vec<u8>)> {
        let result = self.receiver.recv_timeout(Duration::from_secs(3)).ok();
        let inner = self.scene.lock().unwrap();
        if !inner.active(self.generation) {
            return None;
        }
        result.map(|png| (self.frame, png))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replies_are_bounded_ordered_and_belong_to_only_one_request() {
        let mut requests = Snapshots::default();
        assert!(requests.begin().is_none());
        requests.supported = true;
        let (one, rx) = requests.begin().unwrap();
        let (two, other) = requests.begin().unwrap();
        let part = |id, at| {
            [
                Value::Int(id),
                Value::Int(at),
                Value::Int(4),
                Value::Bytes(vec![1, 2]),
            ]
        };
        requests.chunk(&part(one, 0));
        requests.chunk(&part(two, 2));
        requests.chunk(&part(one, 2));
        assert_eq!(rx.try_recv().unwrap(), [1, 2, 1, 2]);
        assert!(other.try_recv().is_err());
        assert!(requests.pending.is_empty());
    }
    #[test]
    fn replacing_the_scene_cancels_the_waiter() {
        let mut inner = Inner::default();
        inner.snapshots.supported = true;
        let (_, rx) = inner.snapshots.begin().unwrap();
        inner.shutdown();
        assert!(matches!(
            rx.try_recv(),
            Err(mpsc::TryRecvError::Disconnected)
        ));
        assert!(inner.snapshots.begin().is_none());
    }

    #[test]
    fn partial_video_keeps_the_road_visible() {
        let road = Frame {
            x: 10.,
            y: 15.,
            width: 100.,
            height: 70.,
        };
        assert!(covers(road, road));
        assert!(!covers(Frame { x: 11., ..road }, road));
        assert!(!covers(Frame { width: 99., ..road }, road));
    }
    #[test]
    fn a_failed_web_snapshot_releases_its_pending_capture() {
        let mut inner = Inner::default();
        inner.snapshots.supported = true;
        let (token, receiver) = inner.snapshots.begin().unwrap();
        let scene = Arc::new(Mutex::new(inner));
        drop(RoadCapture {
            scene: scene.clone(),
            generation: 0,
            token,
            receiver,
            frame: Frame {
                x: 0.,
                y: 0.,
                width: 1.,
                height: 1.,
            },
        });
        assert!(scene.lock().unwrap().snapshots.pending.is_empty());
    }
}
