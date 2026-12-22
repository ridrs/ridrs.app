// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
/// Converts a `CVPixelBufferRef` (SDR or PQ-HDR) to an 8-bit sRGB `CgImage`.
pub fn pixel_buffer_to_srgb(buffer: Ref) -> Option<CgImage> {
    if buffer.is_null() {
        return None;
    }
    unsafe {
        let image: Option<Retained<AnyObject>> =
            msg_send![class!(CIImage), imageWithCVPixelBuffer: buffer.cast::<PixelBuffer>()];
        let mut image = image?;
        let has_headroom: Bool =
            msg_send![&*image, respondsToSelector: objc2::sel!(contentHeadroom)];
        if has_headroom.as_bool() {
            let headroom: f32 = msg_send![&*image, contentHeadroom];
            if headroom > 1.0 {
                let filter: Option<Retained<AnyObject>> = msg_send![class!(CIFilter), filterWithName: &*NSString::from_str("CIToneMapHeadroom")];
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
