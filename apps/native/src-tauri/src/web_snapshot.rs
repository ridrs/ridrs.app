// SPDX-License-Identifier: AGPL-3.0-or-later

//! The native snapshot of the main window's `WKWebView` (ADR 0077, ADR 0102): what the page
//! shows, with its video and canvases, without the screen recording permission. macOS only; the
//! debug bridge's screenshot and the rider's screenshot of a ride both take it.

use std::ffi::c_void;
use std::path::Path;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use block2::RcBlock;
use objc2::encode::{Encoding, RefEncode};
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{msg_send, AnyThread, MainThreadMarker};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage, NSImageCompressionFactor};
use objc2_foundation::{NSDictionary, NSError, NSNumber, NSPoint, NSRect, NSSize, NSString};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use tauri::Manager;

use crate::godot_view::GodotView;
use crate::video_view::VideoView;
use crate::window_frame::{Backdrop, CgImage, Frame};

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
    fn CGContextSetRGBFillColor(
        context: *const c_void,
        red: f64,
        green: f64,
        blue: f64,
        alpha: f64,
    );
    fn CGContextFillRect(context: *const c_void, rect: NSRect);
    fn CGContextSaveGState(context: *const c_void);
    fn CGContextRestoreGState(context: *const c_void);
    fn CGContextClipToRect(context: *const c_void, rect: NSRect);
    fn CGContextDrawImage(context: *const c_void, rect: NSRect, image: *const c_void);
    fn CGContextRelease(context: *const c_void);
    fn CGImageRelease(image: *const c_void);
    fn CGImageRetain(image: *const c_void) -> *const c_void;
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
    let start = Instant::now();
    let (sender, receiver) = mpsc::channel();
    let target = path.to_path_buf();
    let app = window.app_handle().clone();
    let label = window.label().to_string();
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
                    owned_pixels(unsafe { &*image })
                        .map(|pixels| (pixels, view_size, start.elapsed()))
                };
                let _ = sender.send(outcome);
            });
            unsafe {
                view.takeSnapshotWithConfiguration_completionHandler(Some(&configuration), &handler)
            };
        })
        .map_err(|error| error.to_string())?;

    tauri::async_runtime::spawn_blocking(move || {
        objc2::rc::autoreleasepool(|_| {
            let video = app
                .try_state::<VideoView>()
                .and_then(|v| v.backdrop(&label));
            // Avoid reading back Godot's GPU surface when the video covers it.
            let cover = match &video {
                Some(Backdrop::Video { frame, .. }) => Some(*frame),
                _ => None,
            };
            let capture = app
                .try_state::<GodotView>()
                .and_then(|v| v.capture(&label, cover));
            let (pixels, size, web) = receiver
                .recv_timeout(Duration::from_secs(15))
                .map_err(|_| "WebKit snapshot timed out")??;
            let road = capture
                .and_then(|request| request.finish())
                .and_then(|(frame, png)| road_image(frame, &png));
            let layers: Vec<_> = road.into_iter().chain(video).collect();
            let captured = start.elapsed();
            eprintln!("snapshot web={web:?} capture={captured:?}");
            write_with_backdrop(&pixels, size, &layers, &target, format)
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Only an owned, immutable CGImage crosses the thread boundary. WebKit's
/// NSImage and the borrowed representation remain on the callback thread.
fn owned_pixels(image: &NSImage) -> Result<CgImage, String> {
    unsafe {
        let raw: *const CgImageRaw = msg_send![
            image,
            CGImageForProposedRect: std::ptr::null_mut::<NSRect>(),
            context: std::ptr::null::<AnyObject>(),
            hints: std::ptr::null::<AnyObject>()
        ];
        if raw.is_null() {
            return Err("WebKit returned no bitmap".into());
        }
        Ok(CgImage(CGImageRetain(raw.cast())))
    }
}

fn road_image(frame: Frame, png: &[u8]) -> Option<Backdrop> {
    let data = objc2_foundation::NSData::with_bytes(png);
    let rep = NSBitmapImageRep::imageRepWithData(&data)?;
    let raw: *const CgImageRaw = unsafe { msg_send![&*rep, CGImage] };
    if raw.is_null() {
        return None;
    }
    Some(Backdrop::Road {
        frame,
        image: CgImage(unsafe { CGImageRetain(raw.cast()) }),
    })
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
    let clip = NSRect::new(
        NSPoint::new(box_x, out_h - box_y - box_h),
        NSSize::new(box_w, box_h),
    );
    let draw = NSRect::new(
        NSPoint::new(draw_x, out_h - draw_y - draw_h),
        NSSize::new(draw_w, draw_h),
    );
    Some((clip, draw))
}

/// Match the window order, starting with black for any uncovered pixels.
/// The foreground contains the HUD and any video decoded to canvas.
fn composite(
    foreground: &NSBitmapImageRep,
    view_size: (f64, f64),
    layers: &[Backdrop],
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
        let full = NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(out_w as f64, out_h as f64),
        );
        CGContextSetRGBFillColor(ctx, 0.0, 0.0, 0.0, 1.0);
        CGContextFillRect(ctx, full);
        for layer in layers {
            let (frame, image) = match layer {
                Backdrop::Black => continue,
                Backdrop::Video { frame, image } | Backdrop::Road { frame, image } => {
                    (frame, image)
                }
            };
            if let Some((clip, draw)) = aspect_fill_rects(
                view_size,
                (out_w, out_h),
                *frame,
                (image.width(), image.height()),
            ) {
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
    let representation: Retained<NSBitmapImageRep> = unsafe {
        msg_send![NSBitmapImageRep::alloc(), initWithCGImage: merged.cast::<CgImageRaw>()]
    };
    unsafe { CGImageRelease(merged) };
    Ok(representation)
}

fn write_with_backdrop(
    image: &CgImage,
    view_size: (f64, f64),
    layers: &[Backdrop],
    path: &Path,
    format: Format,
) -> Result<(), String> {
    let begin = Instant::now();
    let raw: Retained<NSBitmapImageRep> = unsafe {
        msg_send![NSBitmapImageRep::alloc(), initWithCGImage: image.as_ptr().cast::<CgImageRaw>()]
    };
    let representation = if layers.is_empty() {
        raw
    } else {
        composite(&raw, view_size, layers)?
    };
    let composed = begin.elapsed();
    let encode = Instant::now();
    let data = match format {
        Format::Png => {
            let properties: Retained<NSDictionary<NSString, AnyObject>> = NSDictionary::new();
            unsafe {
                representation
                    .representationUsingType_properties(NSBitmapImageFileType::PNG, &properties)
            }
        }
        Format::Jpeg(quality) => {
            let factor = NSNumber::new_f64(quality);
            let key: &NSString = unsafe { NSImageCompressionFactor };
            let properties: Retained<NSDictionary<NSString, AnyObject>> =
                NSDictionary::from_slices(&[key], &[factor.as_ref() as &AnyObject]);
            unsafe {
                representation
                    .representationUsingType_properties(NSBitmapImageFileType::JPEG, &properties)
            }
        }
    }
    .ok_or("The picture could not be encoded")?;
    let bytes = data.to_vec();
    let encoded = encode.elapsed();
    let write = Instant::now();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, bytes).map_err(|e| e.to_string())?;
    eprintln!(
        "snapshot composite={composed:?} encode={encoded:?} write={:?}",
        write.elapsed()
    );
    Ok(())
}

#[cfg(test)]
mod tests;
