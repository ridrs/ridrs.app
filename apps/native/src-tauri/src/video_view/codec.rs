// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::Deserialize;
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
    for [x, y] in [
        mastering.green,
        mastering.blue,
        mastering.red,
        mastering.white,
    ] {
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
    let fields: Vec<u8> = codec
        .split('.')
        .skip(1)
        .map(|field| field.parse().ok())
        .collect::<Option<_>>()?;
    let field = |i: usize, default: u8| fields.get(i).copied().unwrap_or(default);
    if fields.len() < 3 {
        return None;
    }
    let (profile, level, depth) = (field(0, 0), field(1, 10), field(2, 8));
    let chroma = field(3, 1);
    let (primaries, transfer, matrix, full) = (field(4, 1), field(5, 1), field(6, 1), field(7, 0));
    Some(vec![
        1,
        0,
        0,
        0, // version 1, flags
        profile,
        level,
        (depth << 4) | (chroma << 1) | (full & 1),
        primaries,
        transfer,
        matrix,
        0,
        0, // no codec initialization data
    ])
}
