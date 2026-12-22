// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;

#[cfg(target_os = "macos")]
#[test]
fn mac_video_requires_both_renderer_and_frame_access() {
    // A layer alone (11–13), a renderer without frame access (14.0–14.3), then both (14.4+).
    assert!(platform::require_video_methods(false, false).is_err());
    assert!(platform::require_video_methods(true, false).is_err());
    assert!(platform::require_video_methods(true, true).is_ok());
}

#[cfg(target_os = "macos")]
#[test]
fn checks_the_running_macs_avfoundation_without_opening_a_window() {
    if objc2::available!(macos = 14.4) {
        video_view_available().unwrap();
    } else {
        assert!(video_view_available().is_err());
    }
}

#[test]
fn a_raw_body_gives_its_samples() {
    let mut body = vec![2, 0, 0, 0, 0, 0, 0, 0];
    body.extend(0.5f64.to_le_bytes());
    body.extend(0.75f64.to_le_bytes());
    body.extend(3u32.to_le_bytes());
    body.extend(1u32.to_le_bytes());
    body.extend([1, 0]);
    body.extend([7, 8, 9, 10]);
    assert_eq!(
        parse_samples(&body).unwrap(),
        vec![
            RawSample {
                time: 0.5,
                key: true,
                data: &[7, 8, 9]
            },
            RawSample {
                time: 0.75,
                key: false,
                data: &[10]
            },
        ]
    );
}

#[test]
fn a_short_body_is_refused() {
    let mut body = vec![1, 0, 0, 0, 0, 0, 0, 0];
    body.extend(0.5f64.to_le_bytes());
    body.extend(9u32.to_le_bytes());
    body.extend([1, 7]);
    assert!(parse_samples(&body).is_err());
}

#[test]
fn the_vp9_record_comes_from_the_codec_string() {
    assert_eq!(
        vpcc_from_codec("vp09.02.10.10.01.09.16.09.01"),
        Some(vec![1, 0, 0, 0, 2, 10, 0xa3, 9, 16, 9, 0, 0])
    );
    assert_eq!(
        vpcc_from_codec("vp09.00.10.08"),
        Some(vec![1, 0, 0, 0, 0, 10, 0x82, 1, 1, 1, 0, 0])
    );
    assert_eq!(
        codec_type("vp09.00.10.08"),
        Some((u32::from_be_bytes(*b"vp09"), "vpcC"))
    );
    assert_eq!(
        codec_type("avc1.640028").map(|(_, atom)| atom),
        Some("avcC")
    );
}

#[test]
fn the_mastering_display_and_light_levels_in_coremedia_bytes() {
    let mastering = Mastering {
        red: [0.68, 0.32],
        green: [0.265, 0.69],
        blue: [0.15, 0.06],
        white: [0.3127, 0.329],
        max_luminance: 1000.0,
        min_luminance: 0.005,
    };
    let mut expected = Vec::new();
    for value in [13250u16, 34500, 7500, 3000, 34000, 16000, 15635, 16450] {
        expected.extend(value.to_be_bytes());
    }
    expected.extend(10_000_000u32.to_be_bytes());
    expected.extend(50u32.to_be_bytes());
    assert_eq!(mastering_bytes(&mastering), expected);
    assert_eq!(
        content_light_bytes(&ContentLight {
            max_cll: 1000.0,
            max_fall: 400.0
        }),
        vec![0x03, 0xe8, 0x01, 0x90]
    );
}

#[test]
fn the_clock_offset_is_the_quickest_message_of_the_last_seconds() {
    let mut offset = ClockOffset::default();
    assert_eq!(offset.host(10.0), None);
    offset.arrived(100.0, 1103.0);
    offset.arrived(150.0, 1151.0);
    offset.arrived(200.0, 1209.0);
    assert_eq!(offset.host(10.0), Some(1011.0));
    // Older than five seconds: forgotten.
    offset.arrived(7000.0, 8004.0);
    assert_eq!(offset.host(0.0), Some(1004.0));
}

#[test]
fn the_segment_at_a_time_and_the_hold_beyond_the_end() {
    let timetable = Timetable {
        sent: 0.0,
        segments: vec![
            Segment {
                from: 100.0,
                time: 1.0,
                rate: 1.0,
            },
            Segment {
                from: 150.0,
                time: 1.05,
                rate: 2.0,
            },
        ],
        to: 250.0,
        frame: Frame {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
        },
    };
    assert_eq!(
        segment_at(&timetable, 120.0),
        Some((timetable.segments[0], false))
    );
    assert_eq!(
        segment_at(&timetable, 50.0),
        Some((timetable.segments[0], false))
    );
    assert_eq!(
        segment_at(&timetable, 200.0),
        Some((timetable.segments[1], false))
    );
    assert_eq!(
        segment_at(&timetable, 300.0),
        Some((
            Segment {
                from: 250.0,
                time: 1.25,
                rate: 0.0
            },
            true
        ))
    );
}

#[cfg(target_os = "macos")]
mod macos_snapshot_tests {
    use super::*;
    use std::ffi::c_void;

    type Ref = *const c_void;

    #[link(name = "CoreVideo", kind = "framework")]
    extern "C" {
        static kCVImageBufferColorPrimariesKey: Ref;
        static kCVImageBufferColorPrimaries_ITU_R_2020: Ref;
        static kCVImageBufferTransferFunctionKey: Ref;
        static kCVImageBufferTransferFunction_SMPTE_ST_2084_PQ: Ref;
        static kCVImageBufferYCbCrMatrixKey: Ref;
        static kCVImageBufferYCbCrMatrix_ITU_R_2020: Ref;
        fn CVPixelBufferCreate(
            allocator: Ref,
            width: usize,
            height: usize,
            format: u32,
            attributes: Ref,
            out: *mut Ref,
        ) -> i32;
        fn CVPixelBufferLockBaseAddress(buffer: Ref, flags: u64) -> i32;
        fn CVPixelBufferUnlockBaseAddress(buffer: Ref, flags: u64) -> i32;
        fn CVPixelBufferGetBaseAddress(buffer: Ref) -> *mut u8;
        fn CVPixelBufferGetBytesPerRow(buffer: Ref) -> usize;
        fn CVPixelBufferGetBaseAddressOfPlane(buffer: Ref, plane: usize) -> *mut u8;
        fn CVPixelBufferGetBytesPerRowOfPlane(buffer: Ref, plane: usize) -> usize;
        fn CVBufferSetAttachment(buffer: Ref, key: Ref, value: Ref, mode: u32);
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRelease(object: Ref);
    }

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
        fn CGContextDrawImage(context: Ref, rect: objc2_foundation::NSRect, image: Ref);
        fn CGContextRelease(context: Ref);
    }

    fn read_rgba(image: &CgImage) -> Vec<u8> {
        let (w, h) = (image.width(), image.height());
        let mut pixels = vec![0u8; w * h * 4];
        unsafe {
            let space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
            // kCGImageAlphaPremultipliedLast = 1
            let ctx = CGBitmapContextCreate(pixels.as_mut_ptr().cast(), w, h, 8, w * 4, space, 1);
            CGContextDrawImage(
                ctx,
                objc2_foundation::NSRect::new(
                    objc2_foundation::NSPoint::new(0.0, 0.0),
                    objc2_foundation::NSSize::new(w as f64, h as f64),
                ),
                image.as_ptr(),
            );
            CGContextRelease(ctx);
            CGColorSpaceRelease(space);
        }
        pixels
    }

    #[test]
    fn a_pixel_buffer_becomes_an_srgb_image() {
        let mut buffer: Ref = std::ptr::null();
        // kCVPixelFormatType_32BGRA = 'BGRA'
        let bgra = u32::from_be_bytes(*b"BGRA");
        assert_eq!(
            unsafe {
                CVPixelBufferCreate(std::ptr::null(), 4, 4, bgra, std::ptr::null(), &mut buffer)
            },
            0
        );
        unsafe {
            CVPixelBufferLockBaseAddress(buffer, 0);
            let base = CVPixelBufferGetBaseAddress(buffer);
            let stride = CVPixelBufferGetBytesPerRow(buffer);
            for y in 0..4usize {
                for x in 0..4usize {
                    // Top-left red, top-right green, bottom-left blue, bottom-right yellow (BGRA).
                    let [r, g, b] = match (x < 2, y < 2) {
                        (true, true) => [220u8, 30, 40],
                        (false, true) => [20, 200, 50],
                        (true, false) => [30, 80, 230],
                        (false, false) => [240, 210, 20],
                    };
                    let cell = base.add(y * stride + x * 4);
                    *cell = b;
                    *cell.add(1) = g;
                    *cell.add(2) = r;
                    *cell.add(3) = 255;
                }
            }
            CVPixelBufferUnlockBaseAddress(buffer, 0);
        }
        let image = platform::pixel_buffer_to_srgb(buffer).expect("sRGB image from CVPixelBuffer");
        unsafe { CFRelease(buffer) };
        assert_eq!((image.width(), image.height()), (4, 4));
        let rgba = read_rgba(&image);
        let at = |x: usize, y: usize| -> [u8; 3] {
            let i = (y * 4 + x) * 4;
            [rgba[i], rgba[i + 1], rgba[i + 2]]
        };
        // Top-left is red, top-right is green, bottom-left is blue, bottom-right is yellow.
        assert!(
            at(0, 0)[0] > 180 && at(0, 0)[1] < 80 && at(0, 0)[2] < 80,
            "top-left {:?}",
            at(0, 0)
        );
        assert!(
            at(3, 0)[1] > 160 && at(3, 0)[0] < 80 && at(3, 0)[2] < 90,
            "top-right {:?}",
            at(3, 0)
        );
        assert!(
            at(0, 3)[2] > 180 && at(0, 3)[0] < 80,
            "bottom-left {:?}",
            at(0, 3)
        );
        assert!(
            at(3, 3)[0] > 190 && at(3, 3)[1] > 170 && at(3, 3)[2] < 80,
            "bottom-right {:?}",
            at(3, 3)
        );
    }

    fn pq_signal(nits: f64) -> f64 {
        let l = (nits / 10_000.0).clamp(0.0, 1.0);
        let m1 = 2610.0 / 16384.0;
        let m2 = 2523.0 / 32.0;
        let c1 = 3424.0 / 4096.0;
        let c2 = 2413.0 / 128.0;
        let c3 = 2392.0 / 128.0;
        let lm = l.powf(m1);
        ((c1 + c2 * lm) / (1.0 + c3 * lm)).powf(m2)
    }

    #[test]
    fn an_hdr_pq_pixel_buffer_is_tone_mapped_to_srgb() {
        let mut buffer: Ref = std::ptr::null();
        // kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange = 'x420'
        let x420 = u32::from_be_bytes(*b"x420");
        assert_eq!(
            unsafe {
                CVPixelBufferCreate(std::ptr::null(), 8, 2, x420, std::ptr::null(), &mut buffer)
            },
            0
        );
        unsafe {
            // kCVAttachmentMode_ShouldPropagate = 1
            CVBufferSetAttachment(
                buffer,
                kCVImageBufferColorPrimariesKey,
                kCVImageBufferColorPrimaries_ITU_R_2020,
                1,
            );
            CVBufferSetAttachment(
                buffer,
                kCVImageBufferTransferFunctionKey,
                kCVImageBufferTransferFunction_SMPTE_ST_2084_PQ,
                1,
            );
            CVBufferSetAttachment(
                buffer,
                kCVImageBufferYCbCrMatrixKey,
                kCVImageBufferYCbCrMatrix_ITU_R_2020,
                1,
            );

            CVPixelBufferLockBaseAddress(buffer, 0);
            let y_base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0);
            let y_stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0);
            let uv_base = CVPixelBufferGetBaseAddressOfPlane(buffer, 1);

            // Four 2x2 blocks across x = 0..8:
            // 0..2: 10-nit dark grey, 2..4: 100-nit mid white, 4..6: 900-nit highlight, 6..8: 600-nit bright sky blue.
            let (rp, gp, bp) = (pq_signal(60.0), pq_signal(260.0), pq_signal(700.0));
            let yp = 0.2627 * rp + 0.6780 * gp + 0.0593 * bp;
            let cbp = (bp - yp) / 1.8814;
            let crp = (rp - yp) / 1.4746;

            let blocks: [(u16, u16, u16); 4] = [
                ((64.0 + 876.0 * pq_signal(10.0)).round() as u16, 512, 512),
                ((64.0 + 876.0 * pq_signal(100.0)).round() as u16, 512, 512),
                ((64.0 + 876.0 * pq_signal(900.0)).round() as u16, 512, 512),
                (
                    (64.0 + 876.0 * yp).round() as u16,
                    (512.0 + 896.0 * cbp).round().clamp(64.0, 960.0) as u16,
                    (512.0 + 896.0 * crp).round().clamp(64.0, 960.0) as u16,
                ),
            ];

            for (block, &(y10, cb10, cr10)) in blocks.iter().enumerate() {
                for row in 0..2usize {
                    let y_row = y_base.add(row * y_stride).cast::<u16>();
                    *y_row.add(block * 2) = y10 << 6;
                    *y_row.add(block * 2 + 1) = y10 << 6;
                }
                let uv_row = uv_base.cast::<u16>();
                *uv_row.add(block * 2) = cb10 << 6;
                *uv_row.add(block * 2 + 1) = cr10 << 6;
            }
            CVPixelBufferUnlockBaseAddress(buffer, 0);
        }

        let image =
            platform::pixel_buffer_to_srgb(buffer).expect("sRGB image from PQ CVPixelBuffer");
        unsafe { CFRelease(buffer) };
        let rgba = read_rgba(&image);
        let at = |x: usize| -> [u8; 3] {
            let i = x * 4;
            [rgba[i], rgba[i + 1], rgba[i + 2]]
        };
        let dark = at(0);
        let mid = at(2);
        let high = at(4);
        let sky = at(6);
        assert!(
            dark[0] < mid[0] && mid[0] < high[0],
            "tone curve monotonic without flat clipping: dark={dark:?} mid={mid:?} high={high:?}"
        );
        assert!(mid[0] < 245, "100-nit reference white leaves headroom for 900-nit highlights: mid={mid:?} high={high:?}");
        assert!(
            sky[2] > sky[0] + 30,
            "bright HDR sky keeps its blue hue instead of clipping to white: sky={sky:?}"
        );
    }
}
