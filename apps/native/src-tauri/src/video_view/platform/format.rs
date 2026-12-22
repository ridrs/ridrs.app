// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
/// The format description of the video, from its codec string, configuration record and colour.
pub(super) fn format(video: &OpenRequest) -> Result<Owned, String> {
    let (codec, atom) = codec_type(&video.codec)
        .ok_or_else(|| format!("The native layer cannot show {}", video.codec))?;
    if atom == "vpcC" {
        unsafe { VTRegisterSupplementalVideoDecoderIfAvailable(codec) };
    }
    let record = match &video.description {
        Some(description) => description.clone(),
        None if atom == "vpcC" => vpcc_from_codec(&video.codec)
            .ok_or_else(|| format!("No VP9 record in {}", video.codec))?,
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
            return Err(format!(
                "The format of {} was refused ({status})",
                video.codec
            ));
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
