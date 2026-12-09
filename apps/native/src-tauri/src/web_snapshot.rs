// SPDX-License-Identifier: AGPL-3.0-or-later

//! The native snapshot of the main window's `WKWebView` (ADR 0077, ADR 0102): what the page
//! shows, with its video and canvases, without the screen recording permission. macOS only; the
//! debug bridge's screenshot and the rider's screenshot of a ride both take it.

use std::ffi::c_void;
use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::encode::{Encoding, RefEncode};
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{msg_send, AnyThread, MainThreadMarker};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage, NSImageCompressionFactor};
use objc2_foundation::{NSDictionary, NSError, NSNumber, NSPoint, NSRect, NSSize, NSString};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use tauri::Manager;

use crate::video_view::{Backdrop, Frame, VideoView};

#[repr(C)]
struct CgImageRaw {
    _private: [u8; 0],
}

unsafe impl RefEncode for CgImageRaw {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("CGImage", &[]));
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    static kCGColorSpaceSRGB: *const c_void;
    fn CGColorSpaceCreateWithName(name: *const c_void) -> *const c_void;
    fn CGColorSpaceRelease(space: *const c_void);
    fn CGBitmapContextCreate(
        data: *mut c_void,
        width: usize,
        height: usize,
        bits_per_component: usize,
        bytes_per_row: usize,
        space: *const c_void,
        bitmap_info: u32,
    ) -> *const c_void;
    fn CGBitmapContextCreateImage(context: *const c_void) -> *const c_void;
    fn CGContextSetRGBFillColor(context: *const c_void, red: f64, green: f64, blue: f64, alpha: f64);
    fn CGContextFillRect(context: *const c_void, rect: NSRect);
    fn CGContextSaveGState(context: *const c_void);
    fn CGContextRestoreGState(context: *const c_void);
    fn CGContextClipToRect(context: *const c_void, rect: NSRect);
    fn CGContextDrawImage(context: *const c_void, rect: NSRect, image: *const c_void);
    fn CGContextRelease(context: *const c_void);
    fn CGImageRelease(image: *const c_void);
}

/// The file a snapshot is written as.
#[derive(Clone, Copy)]
pub enum Format {
    /// Only the debug bridge takes PNGs, and release builds have no debug bridge.
    #[cfg_attr(not(debug_assertions), allow(dead_code))]
    Png,
    /// With a compression factor from 0 (smallest) to 1 (best).
    Jpeg(f64),
}

/// Takes a snapshot of the window's web view, `width` points wide (its own width without one),
/// and writes it to `path`. Resolves once the file is written.
pub async fn take(
    window: &tauri::WebviewWindow,
    width: Option<f64>,
    path: &Path,
    format: Format,
) -> Result<(), String> {
    let (sender, receiver) = mpsc::channel::<Result<(), String>>();
    let target = path.to_path_buf();
    let app = window.app_handle().clone();
    window
        .with_webview(move |webview| {
            // SAFETY: `inner` is the `WKWebView` of this window, and the closure runs on the main thread.
            let view: &WKWebView = unsafe { &*(webview.inner() as *const WKWebView) };
            let Some(main) = MainThreadMarker::new() else {
                let _ = sender.send(Err("Not on the main thread".into()));
                return;
            };
            let bounds: NSRect = unsafe { msg_send![view, bounds] };
            let view_size = (bounds.size.width, bounds.size.height);
            let backdrop = app.try_state::<VideoView>().and_then(|video| video.backdrop());
            let configuration = unsafe { WKSnapshotConfiguration::new(main) };
            if let Some(width) = width {
                unsafe { configuration.setSnapshotWidth(Some(&NSNumber::new_f64(width))) };
            }
            let handler = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
                let outcome = if image.is_null() {
                    let reason = unsafe { error.as_ref() }
                        .map(|e| e.localizedDescription().to_string())
                        .unwrap_or_else(|| "no image".into());
                    Err(format!("The snapshot failed: {reason}"))
                } else {
                    write_with_backdrop(unsafe { &*image }, view_size, backdrop.as_ref(), &target, format)
                };
                let _ = sender.send(outcome);
            });
            unsafe { view.takeSnapshotWithConfiguration_completionHandler(Some(&configuration), &handler) };
        })
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(Duration::from_secs(15)))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "The snapshot did not finish within 15 s".to_string())?
}

/// The clip rectangle and the aspect-filled draw rectangle of `video` (px) inside `frame` (CSS px
/// from the top left of a `view`-sized web view), in CoreGraphics bottom-left output pixels (`out`).
fn aspect_fill_rects(
    view: (f64, f64),
    out: (usize, usize),
    frame: Frame,
    video: (usize, usize),
) -> Option<(NSRect, NSRect)> {
    if view.0 <= 0.0
        || view.1 <= 0.0
        || out.0 == 0
        || out.1 == 0
        || frame.width <= 0.0
        || frame.height <= 0.0
        || video.0 == 0
        || video.1 == 0
    {
        return None;
    }
    let sx = out.0 as f64 / view.0;
    let sy = out.1 as f64 / view.1;
    let box_x = frame.x * sx;
    let box_y = frame.y * sy;
    let box_w = frame.width * sx;
    let box_h = frame.height * sy;

    let vid_w = video.0 as f64;
    let vid_h = video.1 as f64;
    let scale = (box_w / vid_w).max(box_h / vid_h);
    let draw_w = vid_w * scale;
    let draw_h = vid_h * scale;
    let draw_x = box_x + (box_w - draw_w) / 2.0;
    let draw_y = box_y + (box_h - draw_h) / 2.0;

    let out_h = out.1 as f64;
    let clip = NSRect::new(NSPoint::new(box_x, out_h - box_y - box_h), NSSize::new(box_w, box_h));
    let draw = NSRect::new(NSPoint::new(draw_x, out_h - draw_y - draw_h), NSSize::new(draw_w, draw_h));
    Some((clip, draw))
}

/// Draws the open video layer's frame (or black before its first frame) below the transparent
/// `WKWebView` snapshot, so JPEG encoding does not flatten transparent pixels onto white.
fn composite(
    foreground: &NSBitmapImageRep,
    view_size: (f64, f64),
    backdrop: &Backdrop,
) -> Result<Retained<NSBitmapImageRep>, String> {
    let out_w = foreground.pixelsWide().max(0) as usize;
    let out_h = foreground.pixelsHigh().max(0) as usize;
    if out_w == 0 || out_h == 0 {
        return Err("The snapshot is empty".into());
    }
    let fg_cg: *const CgImageRaw = unsafe { msg_send![foreground, CGImage] };
    if fg_cg.is_null() {
        return Err("The snapshot has no bitmap image".into());
    }
    let merged = unsafe {
        let space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        if space.is_null() {
            return Err("No sRGB colour space".into());
        }
        // kCGImageAlphaPremultipliedLast = 1
        let ctx = CGBitmapContextCreate(std::ptr::null_mut(), out_w, out_h, 8, out_w * 4, space, 1);
        CGColorSpaceRelease(space);
        if ctx.is_null() {
            return Err("No bitmap context for the snapshot".into());
        }
        let full = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(out_w as f64, out_h as f64));
        CGContextSetRGBFillColor(ctx, 0.0, 0.0, 0.0, 1.0);
        CGContextFillRect(ctx, full);
        if let Backdrop::Video { frame, image } = backdrop {
            if let Some((clip, draw)) = aspect_fill_rects(view_size, (out_w, out_h), *frame, (image.width(), image.height())) {
                CGContextSaveGState(ctx);
                CGContextClipToRect(ctx, clip);
                CGContextDrawImage(ctx, draw, image.as_ptr());
                CGContextRestoreGState(ctx);
            }
        }
        CGContextDrawImage(ctx, full, fg_cg.cast());
        let merged = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);
        merged
    };
    if merged.is_null() {
        return Err("The snapshot could not be composited".into());
    }
    let representation: Retained<NSBitmapImageRep> =
        unsafe { msg_send![NSBitmapImageRep::alloc(), initWithCGImage: merged.cast::<CgImageRaw>()] };
    unsafe { CGImageRelease(merged) };
    Ok(representation)
}

fn write_with_backdrop(
    image: &NSImage,
    view_size: (f64, f64),
    backdrop: Option<&Backdrop>,
    path: &Path,
    format: Format,
) -> Result<(), String> {
    let tiff = image.TIFFRepresentation().ok_or("The image has no data")?;
    let raw = NSBitmapImageRep::imageRepWithData(&tiff).ok_or("The image is not a bitmap")?;
    let representation = match backdrop {
        Some(backdrop) => composite(&raw, view_size, backdrop)?,
        None => raw,
    };
    let data = match format {
        Format::Png => {
            let properties: Retained<NSDictionary<NSString, AnyObject>> = NSDictionary::new();
            unsafe { representation.representationUsingType_properties(NSBitmapImageFileType::PNG, &properties) }
        }
        Format::Jpeg(quality) => {
            let factor = NSNumber::new_f64(quality);
            let key: &NSString = unsafe { NSImageCompressionFactor };
            let properties: Retained<NSDictionary<NSString, AnyObject>> =
                NSDictionary::from_slices(&[key], &[factor.as_ref() as &AnyObject]);
            unsafe { representation.representationUsingType_properties(NSBitmapImageFileType::JPEG, &properties) }
        }
    }
    .ok_or("The picture could not be encoded")?;
    std::fs::write(path, data.to_vec()).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::video_view::CgImage;
    use objc2::msg_send;
    use objc2_foundation::NSData;
    use std::ffi::c_void;

    type Ref = *const c_void;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        static kCGColorSpaceSRGB: Ref;
        fn CGColorSpaceCreateWithName(name: Ref) -> Ref;
        fn CGColorSpaceRelease(space: Ref);
        fn CGBitmapContextCreate(
            data: *mut c_void,
            width: usize,
            height: usize,
            bits_per_component: usize,
            bytes_per_row: usize,
            space: Ref,
            bitmap_info: u32,
        ) -> Ref;
        fn CGBitmapContextCreateImage(context: Ref) -> Ref;
        fn CGContextDrawImage(context: Ref, rect: NSRect, image: Ref);
        fn CGContextRelease(context: Ref);
        fn CGImageRelease(image: Ref);
    }

    fn cg_image_from_top_down_rgba(width: usize, height: usize, fill: impl Fn(usize, usize) -> [u8; 4]) -> Ref {
        let mut premul = vec![0u8; width * height * 4];
        for y in 0..height {
            for x in 0..width {
                let [r, g, b, a] = fill(x, y);
                let i = (y * width + x) * 4;
                premul[i] = ((r as u16 * a as u16 + 127) / 255) as u8;
                premul[i + 1] = ((g as u16 * a as u16 + 127) / 255) as u8;
                premul[i + 2] = ((b as u16 * a as u16 + 127) / 255) as u8;
                premul[i + 3] = a;
            }
        }
        unsafe {
            let space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
            // kCGImageAlphaPremultipliedLast = 1
            let ctx = CGBitmapContextCreate(premul.as_mut_ptr().cast(), width, height, 8, width * 4, space, 1);
            let image = CGBitmapContextCreateImage(ctx);
            CGContextRelease(ctx);
            CGColorSpaceRelease(space);
            image
        }
    }

    fn ns_image_from_cg(cg: Ref, point_size: (f64, f64)) -> Retained<NSImage> {
        use objc2::AnyThread;
        #[repr(C)]
        struct CgImg {
            _private: [u8; 0],
        }
        unsafe impl objc2::encode::RefEncode for CgImg {
            const ENCODING_REF: objc2::encode::Encoding =
                objc2::encode::Encoding::Pointer(&objc2::encode::Encoding::Struct("CGImage", &[]));
        }
        unsafe {
            let size = NSSize::new(point_size.0, point_size.1);
            let image: Retained<NSImage> = msg_send![NSImage::alloc(), initWithCGImage: cg.cast::<CgImg>(), size: size];
            image
        }
    }

    fn decode_top_down_rgba(path: &Path) -> (usize, usize, Vec<u8>) {
        let bytes = std::fs::read(path).expect("saved snapshot file");
        let data = NSData::with_bytes(&bytes);
        let rep = NSBitmapImageRep::imageRepWithData(&data).expect("valid encoded bitmap");
        let (w, h) = (rep.pixelsWide() as usize, rep.pixelsHigh() as usize);
        #[repr(C)]
        struct CgImg {
            _private: [u8; 0],
        }
        unsafe impl objc2::encode::RefEncode for CgImg {
            const ENCODING_REF: objc2::encode::Encoding =
                objc2::encode::Encoding::Pointer(&objc2::encode::Encoding::Struct("CGImage", &[]));
        }
        let mut pixels = vec![0u8; w * h * 4];
        unsafe {
            let cg: *const CgImg = msg_send![&*rep, CGImage];
            let space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
            let ctx = CGBitmapContextCreate(pixels.as_mut_ptr().cast(), w, h, 8, w * 4, space, 1);
            CGContextDrawImage(ctx, NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(w as f64, h as f64)), cg.cast());
            CGContextRelease(ctx);
            CGColorSpaceRelease(space);
        }
        (w, h, pixels)
    }

    #[test]
    fn places_the_video_with_aspect_fill_in_core_graphics_pixels() {
        // 1920x1080 video in a 1000x600 window rendered at 2x Retina (2000x1200): crops left and right.
        let (clip, draw) = aspect_fill_rects(
            (1000.0, 600.0),
            (2000, 1200),
            Frame { x: 0.0, y: 0.0, width: 1000.0, height: 600.0 },
            (1920, 1080),
        )
        .expect("valid rects");
        assert_eq!((clip.origin.x, clip.origin.y, clip.size.width, clip.size.height), (0.0, 0.0, 2000.0, 1200.0));
        assert!((draw.size.height - 1200.0).abs() < 1e-6);
        assert!((draw.size.width - 2133.333333).abs() < 1e-3);
        assert!((draw.origin.x - -66.666666).abs() < 1e-3);
        assert!((draw.origin.y - 0.0).abs() < 1e-6);

        // Sub-rectangle 100 CSS px from the top of a 1000x600 view at 2x (2000x1200): flips Y to bottom-left.
        let (clip_sub, _) = aspect_fill_rects(
            (1000.0, 600.0),
            (2000, 1200),
            Frame { x: 50.0, y: 100.0, width: 800.0, height: 300.0 },
            (1920, 1080),
        )
        .expect("valid sub-rect");
        // Top-left y=100, h=300 at 2x is [200..800] from top -> [400..1000] from bottom.
        assert_eq!((clip_sub.origin.x, clip_sub.origin.y, clip_sub.size.width, clip_sub.size.height), (100.0, 400.0, 1600.0, 600.0));
    }

    #[test]
    fn draws_the_video_below_the_transparent_web_view_and_keeps_the_hud_above() {
        let dir = tempfile::tempdir().unwrap();
        // Foreground webview at 2x Retina (40x30 CSS px -> 80x60 bitmap px):
        // transparent everywhere except an opaque lime HUD button at bottom-right (x >= 60, y >= 40).
        let fg_cg = cg_image_from_top_down_rgba(80, 60, |x, y| {
            if x >= 60 && y >= 40 {
                [200, 255, 0, 255]
            } else {
                [0, 0, 0, 0]
            }
        });
        let fg_image = ns_image_from_cg(fg_cg, (40.0, 30.0));
        unsafe { CGImageRelease(fg_cg) };

        // Video frame (80x60): top half cobalt blue [20, 90, 220], bottom half forest green [30, 150, 60].
        let video_cg = cg_image_from_top_down_rgba(80, 60, |_x, y| {
            if y < 30 {
                [20, 90, 220, 255]
            } else {
                [30, 150, 60, 255]
            }
        });
        let backdrop = Backdrop::Video {
            frame: Frame { x: 0.0, y: 0.0, width: 40.0, height: 30.0 },
            image: CgImage(video_cg),
        };

        let jpg = dir.path().join("ride.jpg");
        write_with_backdrop(&fg_image, (40.0, 30.0), Some(&backdrop), &jpg, Format::Jpeg(0.95)).unwrap();
        let (w, h, rgba) = decode_top_down_rgba(&jpg);
        assert_eq!((w, h), (80, 60));
        let at = |x: usize, y: usize| -> [u8; 3] {
            let i = (y * w + x) * 4;
            [rgba[i], rgba[i + 1], rgba[i + 2]]
        };
        // Top-left shows cobalt blue from the video (neither white nor flipped green).
        let top_left = at(10, 10);
        assert!(top_left[2] > 180 && top_left[0] < 60, "expected video blue at top-left, got {top_left:?}");
        // Bottom-left shows forest green from the video.
        let bottom_left = at(10, 50);
        assert!(bottom_left[1] > 120 && bottom_left[0] < 70 && bottom_left[2] < 100, "expected video green at bottom-left, got {bottom_left:?}");
        // Bottom-right keeps the opaque lime HUD button on top of the video.
        let hud = at(70, 50);
        assert!(hud[0] > 170 && hud[1] > 220 && hud[2] < 40, "expected HUD lime at bottom-right, got {hud:?}");

        // When the video layer is open before its first frame, transparent pixels become black, never white.
        let black_jpg = dir.path().join("before-first-frame.jpg");
        write_with_backdrop(&fg_image, (40.0, 30.0), Some(&Backdrop::Black), &black_jpg, Format::Jpeg(0.95)).unwrap();
        let (_, _, black_rgba) = decode_top_down_rgba(&black_jpg);
        assert!(black_rgba[0] < 15 && black_rgba[1] < 15 && black_rgba[2] < 15, "expected black backdrop, got {:?}", &black_rgba[0..3]);
    }
}
