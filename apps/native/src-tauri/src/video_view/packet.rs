// SPDX-License-Identifier: AGPL-3.0-or-later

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
    if count > body.len().saturating_sub(8) / 13 {
        return Err(short());
    }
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
        let size =
            u32::from_le_bytes(body[sizes + i * 4..sizes + i * 4 + 4].try_into().unwrap()) as usize;
        let bytes = body
            .get(data..)
            .and_then(|tail| tail.get(..size))
            .ok_or_else(short)?;
        samples.push(RawSample {
            time,
            key: body[keys + i] != 0,
            data: bytes,
        });
        data += size;
    }
    Ok(samples)
}
