// SPDX-License-Identifier: AGPL-3.0-or-later

//! A move runs on its own thread and can be joined after a page reload (ADR 0131).
//! Places still owns pause, cancellation and all decisions about switching storage.

use crate::place::Places;
use crate::progress::{throttled, Subscription, Updates};
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct State {
    current: Option<Subscription<bool>>,
    exiting: bool,
}

#[derive(Default, Clone)]
pub struct Relocation(Arc<Mutex<State>>);

impl Relocation {
    pub fn start_or_join(&self, places: Arc<Places>) -> Result<Subscription<bool>, String> {
        let mut state = self.0.lock().map_err(|e| e.to_string())?;
        if state.exiting {
            return Err("The app is exiting".into());
        }
        if let Some(current) = &state.current {
            return Ok(current.clone());
        }
        places.prepare();
        let worker = Updates::new();
        let subscription = worker.subscribe();
        let moves = self.clone();
        std::thread::Builder::new()
            .spawn(move || {
                let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let mut report = throttled(|progress| worker.report(progress));
                    places.move_rest(|received, size| report(received, Some(size)))
                }));
                let mut state = moves.0.lock().unwrap_or_else(|e| e.into_inner());
                state.current = None;
                drop(state);
                let result = result
                    .unwrap_or_else(|_| Err("The move ended unexpectedly: restart ridrs".into()));
                worker.finish(result);
            })
            .map_err(|e| e.to_string())?;
        state.current = Some(subscription.clone());
        Ok(subscription)
    }

    pub fn end(&self, places: Option<&Arc<Places>>) {
        let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
        state.exiting = true;
        if let Some(places) = places {
            places.cancel();
        }
    }
}
