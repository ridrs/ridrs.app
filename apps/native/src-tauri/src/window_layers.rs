// SPDX-License-Identifier: AGPL-3.0-or-later

//! A window owns its Core Animation objects on the main thread. Other threads can
//! keep a lease or request a change, but cannot obtain or release the objects.

use objc2::{
    class, msg_send,
    rc::Retained,
    runtime::{AnyObject, Bool},
    MainThreadMarker,
};
use std::{
    cell::RefCell,
    collections::HashMap,
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::WebviewWindow;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Kind {
    Road,
    Video,
}
impl Kind {
    fn depth(self) -> f64 {
        match self {
            Self::Road => -2.0,
            Self::Video => -1.0,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Ticket {
    kind: Kind,
    id: u64,
}

struct Stack<T>(HashMap<Kind, (u64, T)>);
impl<T> Default for Stack<T> {
    fn default() -> Self {
        Self(HashMap::new())
    }
}
impl<T> Stack<T> {
    fn install(&mut self, ticket: Ticket, value: T) -> Option<T> {
        self.0
            .insert(ticket.kind, (ticket.id, value))
            .map(|(_, old)| old)
    }
    fn get(&self, ticket: Ticket) -> Option<&T> {
        self.0
            .get(&ticket.kind)
            .filter(|(id, _)| *id == ticket.id)
            .map(|(_, layer)| layer)
    }
    fn remove(&mut self, ticket: Ticket) -> Option<T> {
        self.get(ticket)?;
        self.0.remove(&ticket.kind).map(|(_, layer)| layer)
    }
    fn transparent(&self) -> bool {
        !self.0.is_empty()
    }
}

thread_local! {
    static WINDOWS: RefCell<HashMap<String, Stack<Retained<AnyObject>>>> = RefCell::default();
}

/// A replacement invalidates pending layout callbacks and the old lease's destructor.
pub struct Lease {
    window: WebviewWindow,
    ticket: Ticket,
}

fn background(view: &AnyObject, draws: bool) -> Result<(), String> {
    // WKWebView's private setter is optional. Avoid KVC, which throws for an unknown key.
    unsafe {
        let responds: Bool = msg_send![view, respondsToSelector: objc2::sel!(_setDrawsBackground:)];
        if !responds.as_bool() {
            return Err("WebKit cannot expose native layers".into());
        }
        let _: () = msg_send![view,_setDrawsBackground: Bool::new(draws)];
    }
    Ok(())
}

pub fn install(
    _: MainThreadMarker,
    window: WebviewWindow,
    view: &AnyObject,
    kind: Kind,
    layer: Retained<AnyObject>,
) -> Result<Lease, String> {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let ticket = Ticket {
        kind,
        id: NEXT.fetch_add(1, Ordering::Relaxed),
    };
    let parent = unsafe {
        let container: Option<Retained<AnyObject>> = msg_send![view, superview];
        let container = container.ok_or("No native container")?;
        let _: () = msg_send![&*container, setWantsLayer: true];
        let parent: Option<Retained<AnyObject>> = msg_send![&*container, layer];
        parent.ok_or("No native parent layer")?
    };
    background(view, false)?;
    unsafe {
        let _: () = msg_send![&*layer, setZPosition: kind.depth()];
        let _: () = msg_send![&*parent, insertSublayer: &*layer, atIndex:0u32];
    }
    let old = WINDOWS.with_borrow_mut(|windows| {
        windows
            .entry(window.label().to_owned())
            .or_default()
            .install(ticket, layer)
    });
    if let Some(old) = old {
        detach(&old);
    }
    Ok(Lease { window, ticket })
}

fn detach(layer: &AnyObject) {
    unsafe {
        let _: () = msg_send![layer, removeFromSuperlayer];
    }
}

impl Lease {
    pub fn layout(&self, apply: impl FnOnce(&AnyObject, &AnyObject, &AnyObject) + Send + 'static) {
        let label = self.window.label().to_owned();
        let ticket = self.ticket;
        let _ = self.window.with_webview(move |webview| {
            let Some(_main) = MainThreadMarker::new() else {
                return;
            };
            let layer = WINDOWS.with_borrow(|windows| windows.get(&label)?.get(ticket).cloned());
            let Some(layer) = layer else { return };
            unsafe {
                let Some(view) = (webview.inner() as *const AnyObject).as_ref() else {
                    return;
                };
                let container: Option<Retained<AnyObject>> = msg_send![view, superview];
                let Some(container) = container else { return };
                let _: () = msg_send![class!(CATransaction), begin];
                let _: () = msg_send![class!(CATransaction), setDisableActions: Bool::YES];
                apply(view, &container, &layer);
                let _: () = msg_send![class!(CATransaction), commit];
            }
        });
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        let label = self.window.label().to_owned();
        let ticket = self.ticket;
        let _ = self.window.with_webview(move |webview| {
            let Some(_main) = MainThreadMarker::new() else {
                return;
            };
            let removed = WINDOWS.with_borrow_mut(|windows| {
                let stack = windows.get_mut(&label)?;
                let layer = stack.remove(ticket)?;
                let last = !stack.transparent();
                if last {
                    windows.remove(&label);
                }
                Some((layer, last))
            });
            if let Some((layer, last)) = removed {
                detach(&layer);
                if last {
                    if let Some(view) = unsafe { (webview.inner() as *const AnyObject).as_ref() } {
                        let _ = background(view, true);
                    }
                }
            }
        });
    }
}

pub fn destroyed(window: &tauri::Window) {
    let label = window.label().to_owned();
    let _ = window.run_on_main_thread(move || {
        if let Some(stack) = WINDOWS.with_borrow_mut(|windows| windows.remove(&label)) {
            for (_, layer) in stack.0.into_values() {
                detach(&layer);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_orders_keep_the_other_layer_and_window_until_the_last_lease() {
        let road = Ticket {
            kind: Kind::Road,
            id: 1,
        };
        let video = Ticket {
            kind: Kind::Video,
            id: 2,
        };
        assert!(road.kind.depth() < video.kind.depth());
        for installed in [[road, video], [video, road]] {
            for [first, last] in [[road, video], [video, road]] {
                let mut main = Stack::default();
                let mut second = Stack::default();
                second.install(road, 3);
                for t in installed {
                    main.install(t, t.id);
                }
                assert_eq!(main.remove(first), Some(first.id));
                assert!(main.transparent());
                assert_eq!(main.get(last), Some(&last.id));
                main.remove(last);
                assert!(!main.transparent());
                assert!(second.transparent());
                assert_eq!(second.remove(road), Some(3));
                assert!(!second.transparent());
            }
        }
    }
    #[test]
    fn a_replaced_lease_cannot_move_or_remove_its_successor() {
        let mut stack = Stack::default();
        for kind in [Kind::Road, Kind::Video] {
            let old = Ticket { kind, id: 1 };
            let next = Ticket { kind, id: 2 };
            stack.install(old, 1);
            assert_eq!(stack.install(next, 2), Some(1));
            assert_eq!(stack.get(old), None);
            assert_eq!(stack.remove(old), None);
            assert_eq!(stack.get(next), Some(&2));
        }
    }
}
