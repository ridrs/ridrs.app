// SPDX-License-Identifier: AGPL-3.0-or-later

/// Position of a native picture, CSS px from the top left of the web view.
#[derive(Debug, serde::Deserialize, Default, Clone, Copy, PartialEq)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[cfg(target_os = "macos")]
pub use mac::{Backdrop, CgImage};
#[cfg(target_os = "macos")]
mod mac {
    use super::Frame;
    type Ref = *const std::ffi::c_void;
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGImageGetWidth(image: Ref) -> usize;
        fn CGImageGetHeight(image: Ref) -> usize;
        fn CGImageRelease(image: Ref);
    }
    /// An owned CoreGraphics `CGImageRef`, released when dropped.
    pub struct CgImage(pub(crate) *const std::ffi::c_void);

    // SAFETY: CGImage is immutable and held with a +1 retain across the handoff.
    unsafe impl Send for CgImage {}
    unsafe impl Sync for CgImage {}

    impl CgImage {
        pub fn as_ptr(&self) -> *const std::ffi::c_void {
            self.0
        }

        pub fn width(&self) -> usize {
            unsafe { CGImageGetWidth(self.0) }
        }

        pub fn height(&self) -> usize {
            unsafe { CGImageGetHeight(self.0) }
        }
    }

    impl Drop for CgImage {
        fn drop(&mut self) {
            unsafe { CGImageRelease(self.0) };
        }
    }

    /// What lies behind the web view when a snapshot is taken.
    pub enum Backdrop {
        Road {
            frame: Frame,
            image: CgImage,
        },
        /// The video layer is open, so the web view is transparent, but no frame is shown yet.
        Black,
        /// The video frame the layer currently shows, and where it sits in the web view (CSS px).
        Video {
            frame: Frame,
            image: CgImage,
        },
    }
}
