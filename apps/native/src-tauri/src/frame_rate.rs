// SPDX-License-Identifier: AGPL-3.0-or-later

//! The web view renders at the display's refresh rate (plan video-streaming, phase 2).
//!
//! WebKit holds a page's rendering updates near 60 per second by default, even on a 120 Hz
//! ProMotion display, and at 30 in Low Power Mode: a route's video then shows at most every other
//! frame of a 60 fps video, unevenly. The private WebKit feature
//! `PreferPageRenderingUpdatesNear60FPSEnabled` (a `_WKFeature` of `WKPreferences`) turns that off.
//! Measured on macOS 26.7 in Low Power Mode: requestAnimationFrame at 30.1 Hz with it, 59.7 Hz
//! without. Where the feature is missing (another WebKit), nothing changes.

/// The WebKit feature that holds rendering updates near 60 fps.
const NEAR_60_FPS: &str = "PreferPageRenderingUpdatesNear60FPSEnabled";

/// Lets the window's web view render at the display's rate. Returns at once: the change is made
/// on the main thread's next turn, never waited for (the caller may be on the main thread).
pub fn render_at_display_rate(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2_foundation::{NSArray, NSString};

    window.with_webview(move |webview| {
        // SAFETY: `inner` is the window's WKWebView, and the closure runs on the main thread.
        let view: &AnyObject = unsafe { &*(webview.inner() as *const AnyObject) };
        let found = (|| {
            let class = AnyClass::get(c"WKPreferences")?;
            class.class_method(objc2::sel!(_features))?;
            class.instance_method(objc2::sel!(_setEnabled:forFeature:))?;
            // SAFETY: `+[WKPreferences _features]` returns the `_WKFeature`s of this WebKit.
            let features: Retained<NSArray<AnyObject>> = unsafe { msg_send![class, _features] };
            let wanted = NSString::from_str(NEAR_60_FPS);
            let feature = features.iter().find(|feature| {
                let keyed: Bool = unsafe { msg_send![&**feature, respondsToSelector: objc2::sel!(key)] };
                if !keyed.as_bool() { return false; }
                // SAFETY: this feature exposes its key.
                let key: Retained<NSString> = unsafe { msg_send![&**feature, key] };
                key.isEqualToString(&wanted)
            })?;
            // SAFETY: a WKWebView's configuration has its preferences, which take features.
            unsafe {
                let configuration: Retained<AnyObject> = msg_send![view, configuration];
                let preferences: Retained<AnyObject> = msg_send![&*configuration, preferences];
                let _: () = msg_send![&*preferences, _setEnabled: Bool::NO, forFeature: &*feature];
            }
            Some(())
        })()
        .is_some();
        if !found {
            eprintln!("ridrs: this WebKit has no {NEAR_60_FPS}; the web view keeps its frame rate");
        }
    })
}
