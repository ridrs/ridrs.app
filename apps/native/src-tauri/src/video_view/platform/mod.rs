// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{
    codec_type, content_light_bytes, mastering_bytes, segment_at, vpcc_from_codec, Backdrop,
    CgImage, ClockOffset, Colour, Frame, OpenRequest, RawSample, Segment, Status, Timetable,
};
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

use super::Slot;
use crate::window_layers::{self, Kind, Lease};
mod format;
mod pixels;
mod renderer;
use format::format;
pub(super) use pixels::pixel_buffer_to_srgb;
pub(super) use renderer::Layer;
#[repr(C)]
#[derive(Clone, Copy)]
struct CMTime {
    value: i64,
    timescale: i32,
    flags: u32,
    epoch: i64,
}

impl CMTime {
    const INVALID: CMTime = CMTime {
        value: 0,
        timescale: 0,
        flags: 0,
        epoch: 0,
    };

    fn seconds(seconds: f64) -> CMTime {
        CMTime {
            value: (seconds * 1_000_000.0).round() as i64,
            timescale: 1_000_000,
            flags: 1,
            epoch: 0,
        }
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
    fn CMVideoFormatDescriptionCreate(
        allocator: Ref,
        codec: u32,
        width: i32,
        height: i32,
        extensions: Ref,
        out: *mut Ref,
    ) -> i32;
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
    fn CMBlockBufferReplaceDataBytes(
        source: *const c_void,
        block: Ref,
        offset: usize,
        length: usize,
    ) -> i32;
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
    fn CMTimebaseSetRateAndAnchorTime(
        timebase: Ref,
        rate: f64,
        anchor: CMTime,
        source: CMTime,
    ) -> i32;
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
}

#[link(name = "CoreImage", kind = "framework")]
extern "C" {
    static kCIFormatRGBA8: i32;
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

pub(super) fn require_video_methods(renderer: bool, frame_access: bool) -> Result<(), String> {
    if !renderer {
        return Err("The native video layer needs sampleBufferRenderer (macOS 14 or later)".into());
    }
    if !frame_access {
        return Err(
            "The native video layer needs copyDisplayedPixelBuffer (macOS 14.4 or later)".into(),
        );
    }
    Ok(())
}

pub fn available() -> Result<(), String> {
    // The layer itself predates both the renderer and the frame counter. The latter runs
    // during playback even if the rider never takes a screenshot.
    let layer = AnyClass::get(c"AVSampleBufferDisplayLayer");
    let renderer = AnyClass::get(c"AVSampleBufferVideoRenderer");
    require_video_methods(
        layer.is_some_and(|c| {
            c.instance_method(objc2::sel!(sampleBufferRenderer))
                .is_some()
        }),
        renderer.is_some_and(|c| {
            c.instance_method(objc2::sel!(copyDisplayedPixelBuffer))
                .is_some()
        }),
    )
}
