// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
use crate::window_frame::CgImage;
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

fn cg_image_from_top_down_rgba(
    width: usize,
    height: usize,
    fill: impl Fn(usize, usize) -> [u8; 4],
) -> Ref {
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
        let ctx = CGBitmapContextCreate(
            premul.as_mut_ptr().cast(),
            width,
            height,
            8,
            width * 4,
            space,
            1,
        );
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
        let image: Retained<NSImage> =
            msg_send![NSImage::alloc(), initWithCGImage: cg.cast::<CgImg>(), size: size];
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
        CGContextDrawImage(
            ctx,
            NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(w as f64, h as f64)),
            cg.cast(),
        );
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
        Frame {
            x: 0.0,
            y: 0.0,
            width: 1000.0,
            height: 600.0,
        },
        (1920, 1080),
    )
    .expect("valid rects");
    assert_eq!(
        (
            clip.origin.x,
            clip.origin.y,
            clip.size.width,
            clip.size.height
        ),
        (0.0, 0.0, 2000.0, 1200.0)
    );
    assert!((draw.size.height - 1200.0).abs() < 1e-6);
    assert!((draw.size.width - 2133.333333).abs() < 1e-3);
    assert!((draw.origin.x - -66.666666).abs() < 1e-3);
    assert!((draw.origin.y - 0.0).abs() < 1e-6);

    // Sub-rectangle 100 CSS px from the top of a 1000x600 view at 2x (2000x1200): flips Y to bottom-left.
    let (clip_sub, _) = aspect_fill_rects(
        (1000.0, 600.0),
        (2000, 1200),
        Frame {
            x: 50.0,
            y: 100.0,
            width: 800.0,
            height: 300.0,
        },
        (1920, 1080),
    )
    .expect("valid sub-rect");
    // Top-left y=100, h=300 at 2x is [200..800] from top -> [400..1000] from bottom.
    assert_eq!(
        (
            clip_sub.origin.x,
            clip_sub.origin.y,
            clip_sub.size.width,
            clip_sub.size.height
        ),
        (100.0, 400.0, 1600.0, 600.0)
    );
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
        frame: Frame {
            x: 0.0,
            y: 0.0,
            width: 40.0,
            height: 30.0,
        },
        image: CgImage(video_cg),
    };

    let jpg = dir.path().join("ride.jpg");
    write_with_backdrop(
        &owned_pixels(&fg_image).unwrap(),
        (40.0, 30.0),
        &[backdrop],
        &jpg,
        Format::Jpeg(0.95),
    )
    .unwrap();
    let (w, h, rgba) = decode_top_down_rgba(&jpg);
    assert_eq!((w, h), (80, 60));
    let at = |x: usize, y: usize| -> [u8; 3] {
        let i = (y * w + x) * 4;
        [rgba[i], rgba[i + 1], rgba[i + 2]]
    };
    // Top-left shows cobalt blue from the video (neither white nor flipped green).
    let top_left = at(10, 10);
    assert!(
        top_left[2] > 180 && top_left[0] < 60,
        "expected video blue at top-left, got {top_left:?}"
    );
    // Bottom-left shows forest green from the video.
    let bottom_left = at(10, 50);
    assert!(
        bottom_left[1] > 120 && bottom_left[0] < 70 && bottom_left[2] < 100,
        "expected video green at bottom-left, got {bottom_left:?}"
    );
    // Bottom-right keeps the opaque lime HUD button on top of the video.
    let hud = at(70, 50);
    assert!(
        hud[0] > 170 && hud[1] > 220 && hud[2] < 40,
        "expected HUD lime at bottom-right, got {hud:?}"
    );

    // When the video layer is open before its first frame, transparent pixels become black, never white.
    let black_jpg = dir.path().join("before-first-frame.jpg");
    write_with_backdrop(
        &owned_pixels(&fg_image).unwrap(),
        (40.0, 30.0),
        &[Backdrop::Black],
        &black_jpg,
        Format::Jpeg(0.95),
    )
    .unwrap();
    let (_, _, black_rgba) = decode_top_down_rgba(&black_jpg);
    assert!(
        black_rgba[0] < 15 && black_rgba[1] < 15 && black_rgba[2] < 15,
        "expected black backdrop, got {:?}",
        &black_rgba[0..3]
    );
}

#[test]
fn road_video_and_hud_keep_the_window_order_after_an_owned_handoff() {
    let dir = tempfile::tempdir().unwrap();
    let frame = Frame {
        x: 0.,
        y: 0.,
        width: 1920.,
        height: 1080.,
    };
    let foreground = CgImage(cg_image_from_top_down_rgba(1920, 1080, |x, y| {
        if x > 1200 && y > 800 {
            [0, 255, 0, 255]
        } else {
            [0; 4]
        }
    }));
    let image = ns_image_from_cg(foreground.as_ptr(), (1920., 1080.));
    let start = Instant::now();
    let owned = owned_pixels(&image).unwrap();
    eprintln!("snapshot handoff={:?}", start.elapsed());
    drop(image);
    drop(foreground);
    let road = CgImage(cg_image_from_top_down_rgba(1920, 1080, |x, y| {
        [(x % 128) as u8, (y % 128) as u8, 255, 255]
    }));
    let source = dir.path().join("road.png");
    write_with_backdrop(&road, (1920., 1080.), &[], &source, Format::Png).unwrap();
    let road = road_image(frame, &std::fs::read(source).unwrap()).unwrap();
    let video = Backdrop::Video {
        frame: Frame {
            x: 960.,
            width: 960.,
            ..frame
        },
        image: CgImage(cg_image_from_top_down_rgba(960, 1080, |_, _| {
            [255, 0, 0, 255]
        })),
    };
    std::thread::spawn(move || {
        objc2::rc::autoreleasepool(|_| {
            let layers = [road, video];
            for (name, format) in [("ride.png", Format::Png), ("ride.jpg", Format::Jpeg(0.9))] {
                let path = dir.path().join("new").join(name);
                eprintln!("1920x1080 {name}");
                write_with_backdrop(&owned, (1920., 1080.), &layers, &path, format).unwrap();
                let (w, h, pixels) = decode_top_down_rgba(&path);
                assert_eq!((w, h), (1920, 1080));
                for (x, y, channel) in [(500, 500, 2), (1500, 500, 0), (1500, 900, 1)] {
                    assert!(pixels[(y * w + x) * 4 + channel] > 230);
                }
            }
        })
    })
    .join()
    .unwrap();
}
