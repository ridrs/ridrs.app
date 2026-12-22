// SPDX-License-Identifier: AGPL-3.0-or-later

use std::process::{Child, ExitStatus};
use std::sync::Mutex;
use std::time::Duration;

/// A child can close both pipes long before it exits. Keep its handle available
/// to cancellation and app shutdown even after the readers have finished.
pub fn wait_for_exit(child: &Mutex<Child>) -> Result<ExitStatus, String> {
    loop {
        let status = child.lock().map_err(|e| e.to_string())?.try_wait().map_err(|e| e.to_string())?;
        if let Some(status) = status {
            return Ok(status);
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}
