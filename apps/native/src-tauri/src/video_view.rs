// SPDX-License-Identifier: AGPL-3.0-or-later

//! The provider side of `world.video-view` (ADR 0144, plugins/world-video-view-tauri): a route's
//! video shown by an `AVSampleBufferDisplayLayer` below the web view of the main window, on the Mac.
//!
//! The video world's worker reads and demuxes the video; the samples come here as the raw body of
//! `video_view_samples` and are enqueued to the layer, which decodes them itself (VP9 through the
//! supplemental decoder) and shows HDR with EDR. The layer's control timebase follows the video
//! world's timetable: segments of a rate over display time in the page's clock, which a thread here
//! maps to the host clock and sets when each segment begins. The web view stops drawing its
//! background, so the page shows the layer where it is transparent, as for Godot (ADR 0100).

use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

/// What the video world opens the layer with (`world.video-view.open`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRequest {
    pub codec: String,
    pub width: i32,
    pub height: i32,
    pub description: Option<Vec<u8>>,
    pub colour: Option<Colour>,
    pub mastering: Option<Mastering>,
    pub content_light: Option<ContentLight>,
}

/// The display an HDR video was mastered on (SMPTE ST 2086): CIE 1931 xy and cd/m².
#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct Mastering {
    pub red: [f64; 2],
    pub green: [f64; 2],
    pub blue: [f64; 2],
    pub white: [f64; 2],
    pub max_luminance: f64,
    pub min_luminance: f64,
}

/// An HDR video's light levels (CTA-861.3), cd/m².
#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct ContentLight {
    pub max_cll: f64,
    pub max_fall: f64,
}

/// The mastering display as CoreMedia takes it: the big-endian mastering display colour volume of
/// HEVC (ITU-T H.265 D.2.28): green, blue and red, then white, in steps of 0.00002, then the peak
/// and the black in steps of 0.0001 cd/m².
pub fn mastering_bytes(mastering: &Mastering) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(24);
    for [x, y] in [mastering.green, mastering.blue, mastering.red, mastering.white] {
        bytes.extend(((x * 50_000.0).round() as u16).to_be_bytes());
        bytes.extend(((y * 50_000.0).round() as u16).to_be_bytes());
    }
    bytes.extend(((mastering.max_luminance * 10_000.0).round() as u32).to_be_bytes());
    bytes.extend(((mastering.min_luminance * 10_000.0).round() as u32).to_be_bytes());
    bytes
}

/// The light levels as CoreMedia takes them: brightest pixel and brightest frame, big-endian u16.
pub fn content_light_bytes(light: &ContentLight) -> Vec<u8> {
    let mut bytes = (light.max_cll.round() as u16).to_be_bytes().to_vec();
    bytes.extend((light.max_fall.round() as u16).to_be_bytes());
    bytes
}

/// ISO/IEC 23091-2 (H.273) code points of a video's colour.
#[derive(Debug, Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct Colour {
    pub primaries: u8,
    pub transfer: u8,
    pub matrix: u8,
    pub full_range: bool,
}

/// One stretch of the timetable: from the page time `from` (ms) on, the video time `time` (s) at `rate`.
#[derive(Debug, Deserialize, Clone, Copy, PartialEq)]
pub struct Segment {
    pub from: f64,
    pub time: f64,
    pub rate: f64,
}

/// Where the video world's area is in the page, CSS px from the top left of the web view.
#[derive(Debug, Deserialize, Clone, Copy, PartialEq)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The video time over page time up to `to` (ms), sent at `sent` (page ms).
#[derive(Debug, Deserialize, Clone)]
pub struct Timetable {
    pub sent: f64,
    pub segments: Vec<Segment>,
    pub to: f64,
    pub frame: Frame,
}

/// The app state `world.video-view` as the plugin reports it.
#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum Status {
    Idle,
    Shown { frames: u64 },
    Failed { reason: String },
}

/// One sample of a raw batch.
#[derive(Debug, PartialEq)]
pub struct RawSample<'a> {
    pub time: f64,
    pub key: bool,
    pub data: &'a [u8],
}

/// The samples of a raw body: the count (u32) and 4 bytes of padding, then the times (f64), the
/// sizes (u32), the key flags (u8) and the data, little-endian (plugins/world-video-view-tauri).
pub fn parse_samples(body: &[u8]) -> Result<Vec<RawSample<'_>>, String> {
    let short = || "The samples' body is too short".to_string();
    let count = u32::from_le_bytes(body.get(0..4).ok_or_else(short)?.try_into().unwrap()) as usize;
    let times = 8;
    let sizes = times + count * 8;
    let keys = sizes + count * 4;
    let mut data = keys + count;
    if body.len() < data {
        return Err(short());
    }
    let mut samples = Vec::with_capacity(count);
    for i in 0..count {
        let time = f64::from_le_bytes(body[times + i * 8..times + i * 8 + 8].try_into().unwrap());
        let size = u32::from_le_bytes(body[sizes + i * 4..sizes + i * 4 + 4].try_into().unwrap()) as usize;
        let bytes = body.get(data..data + size).ok_or_else(short)?;
        samples.push(RawSample { time, key: body[keys + i] != 0, data: bytes });
        data += size;
    }
    Ok(samples)
}

/// The codec's four-character code and the name of its configuration atom, from a WebCodecs string.
pub fn codec_type(codec: &str) -> Option<(u32, &'static str)> {
    let fourcc = |code: &[u8; 4]| u32::from_be_bytes(*code);
    match codec.split('.').next()? {
        "vp09" => Some((fourcc(b"vp09"), "vpcC")),
        "avc1" | "avc3" => Some((fourcc(b"avc1"), "avcC")),
        "hvc1" | "hev1" => Some((fourcc(b"hvc1"), "hvcC")),
        "av01" => Some((fourcc(b"av01"), "av1C")),
        _ => None,
    }
}

/// A VP9 configuration record (`vpcC`, version 1, as an atom's body) from the codec string
/// `vp09.PP.LL.DD.CC.cp.tc.mc.FF`; the optional fields default as the VP9 codec string says.
pub fn vpcc_from_codec(codec: &str) -> Option<Vec<u8>> {
    let fields: Vec<u8> = codec.split('.').skip(1).map(|field| field.parse().ok()).collect::<Option<_>>()?;
    let field = |i: usize, default: u8| fields.get(i).copied().unwrap_or(default);
    if fields.len() < 3 {
        return None;
    }
    let (profile, level, depth) = (field(0, 0), field(1, 10), field(2, 8));
    let chroma = field(3, 1);
    let (primaries, transfer, matrix, full) = (field(4, 1), field(5, 1), field(6, 1), field(7, 0));
    Some(vec![
        1, 0, 0, 0, // version 1, flags
        profile,
        level,
        (depth << 4) | (chroma << 1) | (full & 1),
        primaries,
        transfer,
        matrix,
        0, 0, // no codec initialization data
    ])
}

/// The difference between the host clock and the page clock (ms), estimated from when timetables
/// were sent and when they arrived: the smallest difference of the last seconds, the one the
/// message took least time for.
#[derive(Default)]
pub struct ClockOffset {
    seen: Vec<(f64, f64)>,
}

impl ClockOffset {
    /// How long the differences are kept (ms of host time).
    const KEPT_MS: f64 = 5000.0;

    pub fn arrived(&mut self, sent: f64, arrival: f64) {
        self.seen.retain(|(at, _)| arrival - at <= Self::KEPT_MS);
        self.seen.push((arrival, arrival - sent));
    }

    /// The host time (ms) of the page time `page`; none before the first timetable.
    pub fn host(&self, page: f64) -> Option<f64> {
        self.seen.iter().map(|(_, difference)| *difference).reduce(f64::min).map(|offset| page + offset)
    }
}

/// The segment of `timetable` at the page time `page`, and whether the video holds there because
/// the timetable ends before it. Before the first segment, the first.
pub fn segment_at(timetable: &Timetable, page: f64) -> Option<(Segment, bool)> {
    let segment = timetable.segments.iter().rev().find(|segment| segment.from <= page).or(timetable.segments.first())?;
    if page < timetable.to {
        return Some((*segment, false));
    }
    let last = timetable.segments.iter().rev().find(|segment| segment.from <= timetable.to).unwrap_or(segment);
    Some((Segment { from: timetable.to, time: last.time + last.rate * (timetable.to - last.from) / 1000.0, rate: 0.0 }, true))
}

/// The layer while it is open; one at a time.
#[derive(Default)]
pub struct VideoView {
    inner: Arc<Mutex<Option<platform::Layer>>>,
}

/// An owned CoreGraphics `CGImageRef`, released when dropped.
#[cfg(target_os = "macos")]
pub struct CgImage(pub(crate) *const std::ffi::c_void);

#[cfg(target_os = "macos")]
unsafe impl Send for CgImage {}
#[cfg(target_os = "macos")]
unsafe impl Sync for CgImage {}

#[cfg(target_os = "macos")]
impl CgImage {
    pub fn as_ptr(&self) -> *const std::ffi::c_void {
        self.0
    }

    pub fn width(&self) -> usize {
        platform::cg_image_width(self.0)
    }

    pub fn height(&self) -> usize {
        platform::cg_image_height(self.0)
    }
}

#[cfg(target_os = "macos")]
impl Drop for CgImage {
    fn drop(&mut self) {
        platform::cg_image_release(self.0);
    }
}

/// What lies behind the web view when a snapshot is taken.
#[cfg(target_os = "macos")]
pub enum Backdrop {
    /// The video layer is open, so the web view is transparent, but no frame is shown yet.
    Black,
    /// The video frame the layer currently shows, and where it sits in the web view (CSS px).
    Video { frame: Frame, image: CgImage },
}

#[cfg(target_os = "macos")]
impl VideoView {
    /// What the open video layer currently shows behind the web view; `None` when no layer is open.
    pub fn backdrop(&self) -> Option<Backdrop> {
        let guard = self.inner.lock().unwrap();
        Some(guard.as_ref()?.backdrop())
    }
}

#[tauri::command]
pub fn video_view_available() -> Result<(), String> {
    platform::available()
}

#[tauri::command]
pub async fn video_view_open(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, VideoView>,
    video: OpenRequest,
    on_status: tauri::ipc::Channel<Status>,
) -> Result<(), String> {
    let old = state.inner.lock().unwrap().take();
    if let Some(old) = old {
        old.close(&window);
    }
    let layer = platform::Layer::open(&window, &video, on_status)?;
    *state.inner.lock().unwrap() = Some(layer);
    Ok(())
}

#[tauri::command]
pub fn video_view_samples(request: tauri::ipc::Request<'_>, state: tauri::State<'_, VideoView>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("The samples come as a raw body".into());
    };
    let samples = parse_samples(body)?;
    let guard = state.inner.lock().unwrap();
    let layer = guard.as_ref().ok_or("The video layer is not open")?;
    layer.enqueue(&samples)
}

#[tauri::command]
pub fn video_view_timetable(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, VideoView>,
    timetable: Timetable,
) -> Result<(), String> {
    let guard = state.inner.lock().unwrap();
    let layer = guard.as_ref().ok_or("The video layer is not open")?;
    layer.timetable(&window, timetable);
    Ok(())
}

#[tauri::command]
pub fn video_view_flush(state: tauri::State<'_, VideoView>) -> Result<(), String> {
    let guard = state.inner.lock().unwrap();
    guard.as_ref().ok_or("The video layer is not open")?.flush();
    Ok(())
}

#[tauri::command]
pub async fn video_view_close(window: tauri::WebviewWindow, state: tauri::State<'_, VideoView>) -> Result<(), String> {
    let layer = state.inner.lock().unwrap().take();
    if let Some(layer) = layer {
        layer.close(&window);
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::{OpenRequest, RawSample, Status, Timetable};

    pub fn available() -> Result<(), String> {
        Err("The native video layer is only on the Mac".into())
    }

    pub struct Layer;

    impl Layer {
        pub fn open(
            _window: &tauri::WebviewWindow,
            _video: &OpenRequest,
            _on_status: tauri::ipc::Channel<Status>,
        ) -> Result<Self, String> {
            available().map(|()| Layer)
        }
        pub fn enqueue(&self, _samples: &[RawSample<'_>]) -> Result<(), String> {
            Ok(())
        }
        pub fn timetable(&self, _window: &tauri::WebviewWindow, _timetable: Timetable) {}
        pub fn flush(&self) {}
        pub fn close(self, _window: &tauri::WebviewWindow) {}
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{codec_type, content_light_bytes, mastering_bytes, segment_at, vpcc_from_codec, Backdrop, CgImage, ClockOffset, Colour, Frame, OpenRequest, RawSample, Segment, Status, Timetable};
    use objc2::encode::{Encoding, RefEncode};
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2::{class, msg_send};
    use objc2_foundation::{NSData, NSNumber, NSPoint, NSRect, NSSize, NSString};
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::{Arc, Condvar, Mutex};
    use std::thread::JoinHandle;
    use std::time::Duration;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CMTime {
        value: i64,
        timescale: i32,
        flags: u32,
        epoch: i64,
    }

    impl CMTime {
        const INVALID: CMTime = CMTime { value: 0, timescale: 0, flags: 0, epoch: 0 };

        fn seconds(seconds: f64) -> CMTime {
            CMTime { value: (seconds * 1_000_000.0).round() as i64, timescale: 1_000_000, flags: 1, epoch: 0 }
        }
    }

    #[repr(C)]
    struct CMSampleTimingInfo {
        duration: CMTime,
        presentation: CMTime,
        decode: CMTime,
    }

    #[repr(C)]
    struct MachTimebase {
        numer: u32,
        denom: u32,
    }

    type Ref = *const c_void;

    /// The opaque CoreMedia and CoreVideo types as Objective-C encodes them, for messages that take
    /// or give them (objc2 checks the encodings in debug builds).
    macro_rules! opaque {
        ($name:ident, $encoded:literal) => {
            #[repr(C)]
            struct $name {
                _private: [u8; 0],
            }
            unsafe impl RefEncode for $name {
                const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct($encoded, &[]));
            }
        };
    }
    opaque!(Timebase, "OpaqueCMTimebase");
    opaque!(SampleBuffer, "opaqueCMSampleBuffer");
    opaque!(PixelBuffer, "__CVBuffer");
    opaque!(CgImageRaw, "CGImage");
    opaque!(CgColorSpaceRaw, "CGColorSpace");

    #[link(name = "CoreMedia", kind = "framework")]
    extern "C" {
        static kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms: &'static AnyObject;
        static kCMFormatDescriptionExtension_ColorPrimaries: &'static AnyObject;
        static kCMFormatDescriptionExtension_TransferFunction: &'static AnyObject;
        static kCMFormatDescriptionExtension_YCbCrMatrix: &'static AnyObject;
        static kCMFormatDescriptionExtension_FullRangeVideo: &'static AnyObject;
        static kCMFormatDescriptionExtension_MasteringDisplayColorVolume: &'static AnyObject;
        static kCMFormatDescriptionExtension_ContentLightLevelInfo: &'static AnyObject;
        static kCMFormatDescriptionColorPrimaries_ITU_R_709_2: &'static AnyObject;
        static kCMFormatDescriptionColorPrimaries_ITU_R_2020: &'static AnyObject;
        static kCMFormatDescriptionColorPrimaries_P3_D65: &'static AnyObject;
        static kCMFormatDescriptionTransferFunction_ITU_R_709_2: &'static AnyObject;
        static kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ: &'static AnyObject;
        static kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG: &'static AnyObject;
        static kCMFormatDescriptionTransferFunction_sRGB: &'static AnyObject;
        static kCMFormatDescriptionYCbCrMatrix_ITU_R_709_2: &'static AnyObject;
        static kCMFormatDescriptionYCbCrMatrix_ITU_R_601_4: &'static AnyObject;
        static kCMFormatDescriptionYCbCrMatrix_ITU_R_2020: &'static AnyObject;
        static kCMSampleAttachmentKey_NotSync: Ref;
        fn CMVideoFormatDescriptionCreate(allocator: Ref, codec: u32, width: i32, height: i32, extensions: Ref, out: *mut Ref) -> i32;
        fn CMBlockBufferCreateWithMemoryBlock(
            allocator: Ref,
            memory: *mut c_void,
            length: usize,
            block_allocator: Ref,
            source: Ref,
            offset: usize,
            data_length: usize,
            flags: u32,
            out: *mut Ref,
        ) -> i32;
        fn CMBlockBufferReplaceDataBytes(source: *const c_void, block: Ref, offset: usize, length: usize) -> i32;
        fn CMSampleBufferCreateReady(
            allocator: Ref,
            data: Ref,
            format: Ref,
            samples: isize,
            timings: isize,
            timing: *const CMSampleTimingInfo,
            sizes: isize,
            size: *const usize,
            out: *mut Ref,
        ) -> i32;
        fn CMSampleBufferGetSampleAttachmentsArray(buffer: Ref, create: u8) -> Ref;
        fn CMClockGetHostTimeClock() -> Ref;
        fn CMClockGetTime(clock: Ref) -> CMTime;
        fn CMClockMakeHostTimeFromSystemUnits(units: u64) -> CMTime;
        fn CMTimebaseCreateWithSourceClock(allocator: Ref, clock: Ref, out: *mut Ref) -> i32;
        fn CMTimebaseGetTime(timebase: Ref) -> CMTime;
        fn CMTimebaseGetRate(timebase: Ref) -> f64;
        fn CMTimebaseSetTime(timebase: Ref, time: CMTime) -> i32;
        fn CMTimebaseSetRate(timebase: Ref, rate: f64) -> i32;
        fn CMTimebaseSetRateAndAnchorTime(timebase: Ref, rate: f64, anchor: CMTime, source: CMTime) -> i32;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFBooleanTrue: Ref;
        fn CFArrayGetValueAtIndex(array: Ref, index: isize) -> Ref;
        fn CFDictionarySetValue(dictionary: Ref, key: Ref, value: Ref);
        fn CFRelease(object: Ref);
    }

    #[link(name = "VideoToolbox", kind = "framework")]
    extern "C" {
        fn VTRegisterSupplementalVideoDecoderIfAvailable(codec: u32);
    }

    #[link(name = "CoreVideo", kind = "framework")]
    extern "C" {
        fn CVPixelBufferGetIOSurface(buffer: Ref) -> Ref;
    }

    #[link(name = "IOSurface", kind = "framework")]
    extern "C" {
        fn IOSurfaceGetID(surface: Ref) -> u32;
        fn IOSurfaceGetSeed(surface: Ref) -> u32;
    }

    #[link(name = "AVFoundation", kind = "framework")]
    extern "C" {
        static AVLayerVideoGravityResizeAspectFill: &'static AnyObject;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        static kCGColorSpaceSRGB: Ref;
        fn CGColorSpaceCreateWithName(name: Ref) -> Ref;
        fn CGColorSpaceRelease(space: Ref);
        fn CGImageGetWidth(image: Ref) -> usize;
        fn CGImageGetHeight(image: Ref) -> usize;
        fn CGImageRelease(image: Ref);
    }

    #[link(name = "CoreImage", kind = "framework")]
    extern "C" {
        static kCIFormatRGBA8: i32;
    }

    pub fn cg_image_width(image: Ref) -> usize {
        if image.is_null() { 0 } else { unsafe { CGImageGetWidth(image) } }
    }

    pub fn cg_image_height(image: Ref) -> usize {
        if image.is_null() { 0 } else { unsafe { CGImageGetHeight(image) } }
    }

    pub fn cg_image_release(image: Ref) {
        if !image.is_null() {
            unsafe { CGImageRelease(image) };
        }
    }

    /// Converts a `CVPixelBufferRef` (SDR or PQ-HDR) to an 8-bit sRGB `CgImage`.
    pub fn pixel_buffer_to_srgb(buffer: Ref) -> Option<CgImage> {
        if buffer.is_null() {
            return None;
        }
        unsafe {
            let image: Option<Retained<AnyObject>> =
                msg_send![class!(CIImage), imageWithCVPixelBuffer: buffer.cast::<PixelBuffer>()];
            let mut image = image?;
            let has_headroom: Bool = msg_send![&*image, respondsToSelector: objc2::sel!(contentHeadroom)];
            if has_headroom.as_bool() {
                let headroom: f32 = msg_send![&*image, contentHeadroom];
                if headroom > 1.0 {
                    let filter: Option<Retained<AnyObject>> =
                        msg_send![class!(CIFilter), filterWithName: &*NSString::from_str("CIToneMapHeadroom")];
                    if let Some(filter) = filter {
                        let _: () = msg_send![&*filter, setValue: &*image, forKey: &*NSString::from_str("inputImage")];
                        let _: () = msg_send![&*filter, setValue: &*NSNumber::new_f32(headroom), forKey: &*NSString::from_str("inputSourceHeadroom")];
                        let _: () = msg_send![&*filter, setValue: &*NSNumber::new_f32(1.0), forKey: &*NSString::from_str("inputTargetHeadroom")];
                        let mapped: Option<Retained<AnyObject>> = msg_send![&*filter, outputImage];
                        if let Some(mapped) = mapped {
                            image = mapped;
                        }
                    }
                }
            }
            let extent: NSRect = msg_send![&*image, extent];
            if extent.size.width <= 0.0 || extent.size.height <= 0.0 {
                return None;
            }
            let space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
            if space.is_null() {
                return None;
            }
            let context: Retained<AnyObject> = msg_send![class!(CIContext), context];
            let cg: *const CgImageRaw = msg_send![
                &*context,
                createCGImage: &*image,
                fromRect: extent,
                format: kCIFormatRGBA8,
                colorSpace: space.cast::<CgColorSpaceRaw>()
            ];
            CGColorSpaceRelease(space);
            if cg.is_null() {
                None
            } else {
                Some(CgImage(cg.cast()))
            }
        }
    }

    extern "C" {
        fn mach_absolute_time() -> u64;
        fn mach_timebase_info(info: *mut MachTimebase) -> i32;
    }

    /// The host clock in ms, and back to its units.
    fn host_ms() -> f64 {
        let units = unsafe { mach_absolute_time() };
        units as f64 * nanos_per_unit() / 1e6
    }

    fn host_units(ms: f64) -> u64 {
        (ms * 1e6 / nanos_per_unit()).max(0.0) as u64
    }

    fn nanos_per_unit() -> f64 {
        let mut info = MachTimebase { numer: 0, denom: 0 };
        unsafe { mach_timebase_info(&mut info) };
        info.numer as f64 / info.denom.max(1) as f64
    }

    /// A Core Foundation object owned here, released with it. The CoreMedia objects used are thread-safe.
    struct Owned(Ref);
    unsafe impl Send for Owned {}
    unsafe impl Sync for Owned {}
    impl Drop for Owned {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    /// An Objective-C object handed between threads: the layer's renderer is thread-safe, the layer
    /// itself is only touched on the main thread.
    #[derive(Clone)]
    struct Shared(Retained<AnyObject>);
    unsafe impl Send for Shared {}
    unsafe impl Sync for Shared {}

    pub(super) fn require_video_methods(renderer: bool, frame_access: bool) -> Result<(), String> {
        if !renderer {
            return Err("The native video layer needs sampleBufferRenderer (macOS 14 or later)".into());
        }
        if !frame_access {
            return Err("The native video layer needs copyDisplayedPixelBuffer (macOS 14.4 or later)".into());
        }
        Ok(())
    }

    pub fn available() -> Result<(), String> {
        // The layer itself predates both the renderer and the frame counter. The latter runs
        // during playback even if the rider never takes a screenshot.
        let layer = AnyClass::get(c"AVSampleBufferDisplayLayer");
        let renderer = AnyClass::get(c"AVSampleBufferVideoRenderer");
        require_video_methods(
            layer.is_some_and(|c| c.instance_method(objc2::sel!(sampleBufferRenderer)).is_some()),
            renderer.is_some_and(|c| c.instance_method(objc2::sel!(copyDisplayedPixelBuffer)).is_some()),
        )
    }

    /// What the timetable thread reads.
    #[derive(Default)]
    struct Schedule {
        timetable: Option<Timetable>,
        offset: ClockOffset,
        stop: bool,
    }

    pub struct Layer {
        layer: Shared,
        renderer: Shared,
        /// The layer's control timebase: kept alive with the layer, set by the timetable thread.
        _timebase: Arc<Owned>,
        format: Owned,
        schedule: Arc<(Mutex<Schedule>, Condvar)>,
        thread: Option<JoinHandle<()>>,
        frame: Mutex<Option<Frame>>,
        placed: Arc<AtomicBool>,
    }

    /// The format description of the video, from its codec string, configuration record and colour.
    fn format(video: &OpenRequest) -> Result<Owned, String> {
        let (codec, atom) = codec_type(&video.codec).ok_or_else(|| format!("The native layer cannot show {}", video.codec))?;
        if atom == "vpcC" {
            unsafe { VTRegisterSupplementalVideoDecoderIfAvailable(codec) };
        }
        let record = match &video.description {
            Some(description) => description.clone(),
            None if atom == "vpcC" => vpcc_from_codec(&video.codec).ok_or_else(|| format!("No VP9 record in {}", video.codec))?,
            None => return Err(format!("{} needs its configuration record", video.codec)),
        };
        unsafe {
            let extensions: Retained<AnyObject> = msg_send![class!(NSMutableDictionary), new];
            let atoms: Retained<AnyObject> = msg_send![class!(NSMutableDictionary), new];
            let data = NSData::with_bytes(&record);
            let _: () = msg_send![&*atoms, setObject: &*data, forKey: &*NSString::from_str(atom)];
            let _: () = msg_send![&*extensions, setObject: &*atoms, forKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms];
            if let Some(colour) = video.colour {
                colour_keys(&extensions, colour);
            }
            // How the maker saw the video: without them the system guesses, and the picture looked flat.
            if let Some(mastering) = &video.mastering {
                let data = NSData::with_bytes(&mastering_bytes(mastering));
                let _: () = msg_send![&*extensions, setObject: &*data, forKey: kCMFormatDescriptionExtension_MasteringDisplayColorVolume];
            }
            if let Some(light) = &video.content_light {
                let data = NSData::with_bytes(&content_light_bytes(light));
                let _: () = msg_send![&*extensions, setObject: &*data, forKey: kCMFormatDescriptionExtension_ContentLightLevelInfo];
            }
            let mut out: Ref = std::ptr::null();
            let status = CMVideoFormatDescriptionCreate(
                std::ptr::null(),
                codec,
                video.width,
                video.height,
                Retained::as_ptr(&extensions) as Ref,
                &mut out,
            );
            if status != 0 || out.is_null() {
                return Err(format!("The format of {} was refused ({status})", video.codec));
            }
            Ok(Owned(out))
        }
    }

    unsafe fn colour_keys(extensions: &AnyObject, colour: Colour) {
        let set = |key: &AnyObject, value: Option<&AnyObject>| {
            if let Some(value) = value {
                let _: () = msg_send![extensions, setObject: value, forKey: key];
            }
        };
        set(
            kCMFormatDescriptionExtension_ColorPrimaries,
            match colour.primaries {
                1 => Some(kCMFormatDescriptionColorPrimaries_ITU_R_709_2),
                9 => Some(kCMFormatDescriptionColorPrimaries_ITU_R_2020),
                12 => Some(kCMFormatDescriptionColorPrimaries_P3_D65),
                _ => None,
            },
        );
        set(
            kCMFormatDescriptionExtension_TransferFunction,
            match colour.transfer {
                1 | 6 => Some(kCMFormatDescriptionTransferFunction_ITU_R_709_2),
                13 => Some(kCMFormatDescriptionTransferFunction_sRGB),
                16 => Some(kCMFormatDescriptionTransferFunction_SMPTE_ST_2084_PQ),
                18 => Some(kCMFormatDescriptionTransferFunction_ITU_R_2100_HLG),
                _ => None,
            },
        );
        set(
            kCMFormatDescriptionExtension_YCbCrMatrix,
            match colour.matrix {
                1 => Some(kCMFormatDescriptionYCbCrMatrix_ITU_R_709_2),
                5 | 6 => Some(kCMFormatDescriptionYCbCrMatrix_ITU_R_601_4),
                9 => Some(kCMFormatDescriptionYCbCrMatrix_ITU_R_2020),
                _ => None,
            },
        );
        let full = NSNumber::new_bool(colour.full_range);
        set(kCMFormatDescriptionExtension_FullRangeVideo, Some(&full));
    }

    /// The web view's superview, where the layer goes below the web view's own layer.
    fn superview(view: &AnyObject) -> Option<Retained<AnyObject>> {
        unsafe { msg_send![view, superview] }
    }

    fn set_draws_background(view: &AnyObject, draws: bool) {
        let key = NSString::from_str("drawsBackground");
        let value = NSNumber::new_bool(draws);
        unsafe {
            let _: () = msg_send![view, setValue: &*value, forKey: &*key];
        }
    }

    impl Layer {
        pub fn open(window: &tauri::WebviewWindow, video: &OpenRequest, on_status: tauri::ipc::Channel<Status>) -> Result<Self, String> {
            available()?;
            let format = format(video)?;
            let mut timebase: Ref = std::ptr::null();
            let status = unsafe { CMTimebaseCreateWithSourceClock(std::ptr::null(), CMClockGetHostTimeClock(), &mut timebase) };
            if status != 0 || timebase.is_null() {
                return Err(format!("No timebase for the video layer ({status})"));
            }
            let timebase = Arc::new(Owned(timebase));
            unsafe {
                CMTimebaseSetTime(timebase.0, CMTime::seconds(0.0));
                CMTimebaseSetRate(timebase.0, 0.0);
            }
            let layer: Retained<AnyObject> = unsafe { msg_send![class!(AVSampleBufferDisplayLayer), new] };
            let renderer: Retained<AnyObject> = unsafe {
                let _: () = msg_send![&*layer, setVideoGravity: AVLayerVideoGravityResizeAspectFill];
                let _: () = msg_send![&*layer, setControlTimebase: timebase.0.cast::<Timebase>()];
                let edr: Bool = msg_send![&*layer, respondsToSelector: objc2::sel!(setWantsExtendedDynamicRangeContent:)];
                if edr.as_bool() {
                    let _: () = msg_send![&*layer, setWantsExtendedDynamicRangeContent: Bool::YES];
                }
                msg_send![&*layer, sampleBufferRenderer]
            };
            let layer = Shared(layer);
            let inserted = layer.clone();
            window
                .with_webview(move |webview| {
                    let inserted = inserted;
                    // SAFETY: `inner` is the window's WKWebView, and the closure runs on the main thread.
                    let view: &AnyObject = unsafe { &*(webview.inner() as *const AnyObject) };
                    let Some(superview) = superview(view) else { return };
                    unsafe {
                        let _: () = msg_send![&*superview, setWantsLayer: true];
                        let parent: Option<Retained<AnyObject>> = msg_send![&*superview, layer];
                        let Some(parent) = parent else { return };
                        let _: () = msg_send![&*inserted.0, setHidden: true];
                        let _: () = msg_send![&*parent, insertSublayer: &*inserted.0, atIndex: 0u32];
                    }
                    set_draws_background(view, false);
                })
                .map_err(|error| error.to_string())?;
            let schedule = Arc::new((Mutex::new(Schedule::default()), Condvar::new()));
            let frames = Arc::new(AtomicU64::new(0));
            let placed = Arc::new(AtomicBool::new(false));
            let thread = {
                let watched = Watched { renderer: Shared(renderer.clone()), frames: frames.clone(), placed: placed.clone(), on_status };
                let (schedule, timebase) = (schedule.clone(), timebase.clone());
                std::thread::Builder::new()
                    .name("video-view".into())
                    .spawn(move || follow(&schedule, &timebase, &watched))
                    .map_err(|error| error.to_string())?
            };
            Ok(Layer {
                layer,
                renderer: Shared(renderer),
                _timebase: timebase,
                format,
                schedule,
                thread: Some(thread),
                frame: Mutex::new(None),
                placed,
            })
        }

        pub fn enqueue(&self, samples: &[RawSample<'_>]) -> Result<(), String> {
            for sample in samples {
                let buffer = self.sample_buffer(sample)?;
                unsafe {
                    let _: () = msg_send![&*self.renderer.0, enqueueSampleBuffer: buffer.0.cast::<SampleBuffer>()];
                }
            }
            Ok(())
        }

        fn sample_buffer(&self, sample: &RawSample<'_>) -> Result<Owned, String> {
            let length = sample.data.len();
            let mut block: Ref = std::ptr::null();
            let mut buffer: Ref = std::ptr::null();
            unsafe {
                let status = CMBlockBufferCreateWithMemoryBlock(
                    std::ptr::null(),
                    std::ptr::null_mut(),
                    length,
                    std::ptr::null(),
                    std::ptr::null(),
                    0,
                    length,
                    0,
                    &mut block,
                );
                if status != 0 {
                    return Err(format!("No block for a sample ({status})"));
                }
                let block = Owned(block);
                CMBlockBufferReplaceDataBytes(sample.data.as_ptr().cast(), block.0, 0, length);
                let timing = CMSampleTimingInfo { duration: CMTime::INVALID, presentation: CMTime::seconds(sample.time), decode: CMTime::INVALID };
                let status = CMSampleBufferCreateReady(std::ptr::null(), block.0, self.format.0, 1, 1, &timing, 1, &length, &mut buffer);
                if status != 0 || buffer.is_null() {
                    return Err(format!("No sample buffer ({status})"));
                }
                if !sample.key {
                    let attachments = CMSampleBufferGetSampleAttachmentsArray(buffer, 1);
                    if !attachments.is_null() {
                        CFDictionarySetValue(CFArrayGetValueAtIndex(attachments, 0), kCMSampleAttachmentKey_NotSync, kCFBooleanTrue);
                    }
                }
            }
            Ok(Owned(buffer))
        }

        pub fn timetable(&self, window: &tauri::WebviewWindow, timetable: Timetable) {
            let frame = timetable.frame;
            {
                let (lock, wake) = &*self.schedule;
                let mut schedule = lock.lock().unwrap();
                schedule.offset.arrived(timetable.sent, host_ms());
                schedule.timetable = Some(timetable);
                wake.notify_one();
            }
            let mut placed = self.frame.lock().unwrap();
            if *placed != Some(frame) {
                *placed = Some(frame);
                self.place(window, frame);
            }
        }

        /// Puts the layer over the video world's area, below the page, and shows it.
        fn place(&self, window: &tauri::WebviewWindow, frame: Frame) {
            let layer = self.layer.clone();
            let placed = self.placed.clone();
            let _ = window.with_webview(move |webview| {
                let layer = layer;
                let view: &AnyObject = unsafe { &*(webview.inner() as *const AnyObject) };
                let Some(superview) = superview(view) else { return };
                // The web view is flipped: its rect from the top left, converted to the superview's.
                let rect = NSRect::new(NSPoint::new(frame.x, frame.y), NSSize::new(frame.width, frame.height));
                unsafe {
                    let rect: NSRect = msg_send![view, convertRect: rect, toView: &*superview];
                    let _: () = msg_send![class!(CATransaction), begin];
                    let _: () = msg_send![class!(CATransaction), setDisableActions: Bool::YES];
                    let _: () = msg_send![&*layer.0, setFrame: rect];
                    let _: () = msg_send![&*layer.0, setHidden: false];
                    let _: () = msg_send![class!(CATransaction), commit];
                }
                placed.store(true, Ordering::Relaxed);
            });
        }

        pub fn flush(&self) {
            unsafe {
                let _: () = msg_send![&*self.renderer.0, flush];
            }
        }

        pub fn backdrop(&self) -> Backdrop {
            if !self.placed.load(Ordering::Relaxed) {
                return Backdrop::Black;
            }
            let Some(frame) = *self.frame.lock().unwrap() else {
                return Backdrop::Black;
            };
            let buffer = unsafe {
                let first: *const PixelBuffer = msg_send![&*self.renderer.0, copyDisplayedPixelBuffer];
                let mut raw: Ref = first.cast();
                if raw.is_null() {
                    let (lock, _) = &*self.schedule;
                    let _guard = lock.lock().unwrap();
                    let rate = CMTimebaseGetRate(self._timebase.0);
                    if rate != 0.0 {
                        let media = CMTimebaseGetTime(self._timebase.0);
                        CMTimebaseSetRate(self._timebase.0, 0.0);
                        let paused: *const PixelBuffer = msg_send![&*self.renderer.0, copyDisplayedPixelBuffer];
                        raw = paused.cast();
                        CMTimebaseSetRateAndAnchorTime(
                            self._timebase.0,
                            rate,
                            media,
                            CMClockGetTime(CMClockGetHostTimeClock()),
                        );
                    }
                }
                Owned(raw)
            };
            match pixel_buffer_to_srgb(buffer.0) {
                Some(image) => Backdrop::Video { frame, image },
                None => Backdrop::Black,
            }
        }

        pub fn close(mut self, window: &tauri::WebviewWindow) {
            {
                let (lock, wake) = &*self.schedule;
                lock.lock().unwrap().stop = true;
                wake.notify_one();
            }
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
            self.flush();
            let layer = self.layer.clone();
            let _ = window.with_webview(move |webview| {
                let layer = layer;
                let view: &AnyObject = unsafe { &*(webview.inner() as *const AnyObject) };
                unsafe {
                    let _: () = msg_send![&*layer.0, removeFromSuperlayer];
                }
                set_draws_background(view, true);
            });
        }
    }

    /// The layer's status: failed when its renderer failed, shown once it showed a frame in place.
    fn status_of(renderer: &Shared, frames: u64, placed: bool) -> Status {
        let failed: isize = unsafe { msg_send![&*renderer.0, status] };
        // AVQueuedSampleBufferRenderingStatusFailed
        if failed == 2 {
            let error: Option<Retained<AnyObject>> = unsafe { msg_send![&*renderer.0, error] };
            let reason = error
                .map(|error| unsafe {
                    let text: Retained<NSString> = msg_send![&*error, localizedDescription];
                    text.to_string()
                })
                .unwrap_or_else(|| "The video layer failed".into());
            return Status::Failed { reason };
        }
        if frames > 0 && placed {
            Status::Shown { frames }
        } else {
            Status::Idle
        }
    }

    /// What the timetable thread watches and reports.
    struct Watched {
        renderer: Shared,
        frames: Arc<AtomicU64>,
        placed: Arc<AtomicBool>,
        on_status: tauri::ipc::Channel<Status>,
    }

    /// How often the thread looks which frame the layer shows, at most (ms).
    const LOOK_MS: f64 = 4.0;
    /// How often the thread reports the layer's status (ms).
    const REPORT_MS: f64 = 500.0;

    /// The timetable thread: sets the timebase when each segment begins, holds at the timetable's
    /// end, and counts the frames the layer shows.
    fn follow(schedule: &(Mutex<Schedule>, Condvar), timebase: &Owned, watched: &Watched) {
        let (lock, wake) = schedule;
        let mut applied: Option<Segment> = None;
        let mut shown = 0u64;
        let mut reported: Option<(f64, Status)> = None;
        let mut guard = lock.lock().unwrap();
        loop {
            if guard.stop {
                return;
            }
            let now = host_ms();
            let mut wait = LOOK_MS;
            if let (Some(timetable), Some(page_now)) = (&guard.timetable, guard.offset.host(0.0).map(|offset| now - offset)) {
                if let Some((segment, _)) = segment_at(timetable, page_now) {
                    if applied != Some(segment) {
                        applied = Some(segment);
                        let host = guard.offset.host(segment.from).unwrap_or(now);
                        unsafe {
                            CMTimebaseSetRateAndAnchorTime(
                                timebase.0,
                                segment.rate,
                                CMTime::seconds(segment.time),
                                CMClockMakeHostTimeFromSystemUnits(host_units(host)),
                            );
                        }
                    }
                    // Until the next segment begins, or the timetable ends.
                    let next = timetable.segments.iter().map(|segment| segment.from).chain([timetable.to]).find(|from| *from > page_now);
                    if let Some(next) = next {
                        wait = wait.min(next - page_now).max(0.5);
                    }
                }
            }
            let id = displayed(&watched.renderer);
            if id != 0 && id != shown {
                shown = id;
                watched.frames.fetch_add(1, Ordering::Relaxed);
            }
            if reported.as_ref().is_none_or(|(at, _)| now - at >= REPORT_MS) {
                let status = status_of(&watched.renderer, watched.frames.load(Ordering::Relaxed), watched.placed.load(Ordering::Relaxed));
                if reported.as_ref().is_none_or(|(_, last)| *last != status) {
                    let _ = watched.on_status.send(status.clone());
                }
                reported = Some((now, status));
            }
            guard = wake.wait_timeout(guard, Duration::from_secs_f64(wait / 1000.0)).unwrap().0;
        }
    }

    /// The frame the layer shows, as its IOSurface's id and seed; 0 for none.
    fn displayed(renderer: &Shared) -> u64 {
        unsafe {
            let buffer: *const PixelBuffer = msg_send![&*renderer.0, copyDisplayedPixelBuffer];
            let buffer: Ref = buffer.cast();
            if buffer.is_null() {
                return 0;
            }
            let surface = CVPixelBufferGetIOSurface(buffer);
            let id = if surface.is_null() {
                0
            } else {
                (u64::from(IOSurfaceGetID(surface)) << 32) | u64::from(IOSurfaceGetSeed(surface))
            };
            CFRelease(buffer);
            id
        }
    }
}

#[cfg(test)]
mod tests {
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
                RawSample { time: 0.5, key: true, data: &[7, 8, 9] },
                RawSample { time: 0.75, key: false, data: &[10] },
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
        assert_eq!(vpcc_from_codec("vp09.02.10.10.01.09.16.09.01"), Some(vec![1, 0, 0, 0, 2, 10, 0xa3, 9, 16, 9, 0, 0]));
        assert_eq!(vpcc_from_codec("vp09.00.10.08"), Some(vec![1, 0, 0, 0, 0, 10, 0x82, 1, 1, 1, 0, 0]));
        assert_eq!(codec_type("vp09.00.10.08"), Some((u32::from_be_bytes(*b"vp09"), "vpcC")));
        assert_eq!(codec_type("avc1.640028").map(|(_, atom)| atom), Some("avcC"));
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
        assert_eq!(content_light_bytes(&ContentLight { max_cll: 1000.0, max_fall: 400.0 }), vec![0x03, 0xe8, 0x01, 0x90]);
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
            segments: vec![Segment { from: 100.0, time: 1.0, rate: 1.0 }, Segment { from: 150.0, time: 1.05, rate: 2.0 }],
            to: 250.0,
            frame: Frame { x: 0.0, y: 0.0, width: 1.0, height: 1.0 },
        };
        assert_eq!(segment_at(&timetable, 120.0), Some((timetable.segments[0], false)));
        assert_eq!(segment_at(&timetable, 50.0), Some((timetable.segments[0], false)));
        assert_eq!(segment_at(&timetable, 200.0), Some((timetable.segments[1], false)));
        assert_eq!(segment_at(&timetable, 300.0), Some((Segment { from: 250.0, time: 1.25, rate: 0.0 }, true)));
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
            assert_eq!(unsafe { CVPixelBufferCreate(std::ptr::null(), 4, 4, bgra, std::ptr::null(), &mut buffer) }, 0);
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
            assert!(at(0, 0)[0] > 180 && at(0, 0)[1] < 80 && at(0, 0)[2] < 80, "top-left {:?}", at(0, 0));
            assert!(at(3, 0)[1] > 160 && at(3, 0)[0] < 80 && at(3, 0)[2] < 90, "top-right {:?}", at(3, 0));
            assert!(at(0, 3)[2] > 180 && at(0, 3)[0] < 80, "bottom-left {:?}", at(0, 3));
            assert!(at(3, 3)[0] > 190 && at(3, 3)[1] > 170 && at(3, 3)[2] < 80, "bottom-right {:?}", at(3, 3));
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
            assert_eq!(unsafe { CVPixelBufferCreate(std::ptr::null(), 8, 2, x420, std::ptr::null(), &mut buffer) }, 0);
            unsafe {
                // kCVAttachmentMode_ShouldPropagate = 1
                CVBufferSetAttachment(buffer, kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_2020, 1);
                CVBufferSetAttachment(buffer, kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_SMPTE_ST_2084_PQ, 1);
                CVBufferSetAttachment(buffer, kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_2020, 1);

                CVPixelBufferLockBaseAddress(buffer, 0);
                let y_base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0);
                let y_stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0);
                let uv_base = CVPixelBufferGetBaseAddressOfPlane(buffer, 1);
                let uv_stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 1);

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
                    let uv_row = uv_base.add(0 * uv_stride).cast::<u16>();
                    *uv_row.add(block * 2) = cb10 << 6;
                    *uv_row.add(block * 2 + 1) = cr10 << 6;
                }
                CVPixelBufferUnlockBaseAddress(buffer, 0);
            }

            let image = platform::pixel_buffer_to_srgb(buffer).expect("sRGB image from PQ CVPixelBuffer");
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
            assert!(dark[0] < mid[0] && mid[0] < high[0], "tone curve monotonic without flat clipping: dark={dark:?} mid={mid:?} high={high:?}");
            assert!(mid[0] < 245, "100-nit reference white leaves headroom for 900-nit highlights: mid={mid:?} high={high:?}");
            assert!(sky[2] > sky[0] + 30, "bright HDR sky keeps its blue hue instead of clipping to white: sky={sky:?}");
        }
    }
}
