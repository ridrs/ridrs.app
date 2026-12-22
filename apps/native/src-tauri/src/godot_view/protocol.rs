// SPDX-License-Identifier: AGPL-3.0-or-later

// --- Godot's Variant encoding (core/io/marshalls.cpp): the few types the messages use ---------------

#[derive(Debug, PartialEq)]
pub(super) enum Value {
    String(String),
    Int(i64),
    Float(f64),
    Vector2i(i32, i32),
    /// A `PackedFloat64Array`.
    Floats(Vec<f64>),
    Bytes(Vec<u8>),
    Array(Vec<Value>),
    Other,
}

/// A message to Godot: its length, then the Variant array `[name, thread id, data]`.
pub(super) fn packet(name: &str, thread: i64, data: &[Value]) -> Vec<u8> {
    let mut body = Vec::new();
    encode_array(
        &mut body,
        |out| {
            encode(out, &Value::String(name.into()));
            encode(out, &Value::Int(thread));
            encode_array(
                out,
                |out| data.iter().for_each(|value| encode(out, value)),
                data.len(),
            );
        },
        3,
    );
    let mut packet = (body.len() as u32).to_le_bytes().to_vec();
    packet.extend_from_slice(&body);
    packet
}

pub(super) fn encode_array(out: &mut Vec<u8>, items: impl FnOnce(&mut Vec<u8>), count: usize) {
    out.extend_from_slice(&28u32.to_le_bytes());
    out.extend_from_slice(&(count as u32).to_le_bytes());
    items(out);
}

pub(super) fn encode(out: &mut Vec<u8>, value: &Value) {
    match value {
        Value::String(text) => {
            out.extend_from_slice(&4u32.to_le_bytes());
            out.extend_from_slice(&(text.len() as u32).to_le_bytes());
            out.extend_from_slice(text.as_bytes());
            while out.len() % 4 != 0 {
                out.push(0);
            }
        }
        Value::Int(number) => {
            out.extend_from_slice(&(2u32 | 1 << 16).to_le_bytes());
            out.extend_from_slice(&number.to_le_bytes());
        }
        Value::Float(number) => {
            out.extend_from_slice(&(3u32 | 1 << 16).to_le_bytes());
            out.extend_from_slice(&number.to_le_bytes());
        }
        Value::Vector2i(x, y) => {
            out.extend_from_slice(&6u32.to_le_bytes());
            out.extend_from_slice(&x.to_le_bytes());
            out.extend_from_slice(&y.to_le_bytes());
        }
        Value::Floats(numbers) => {
            out.extend_from_slice(&33u32.to_le_bytes());
            out.extend_from_slice(&(numbers.len() as u32).to_le_bytes());
            numbers
                .iter()
                .for_each(|number| out.extend_from_slice(&number.to_le_bytes()));
        }
        Value::Bytes(bytes) => {
            out.extend_from_slice(&29u32.to_le_bytes());
            out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
            out.extend_from_slice(bytes);
            out.resize(out.len().next_multiple_of(4), 0);
        }
        Value::Array(items) => encode_array(
            out,
            |out| items.iter().for_each(|item| encode(out, item)),
            items.len(),
        ),
        Value::Other => {}
    }
}

pub(super) fn read_u32(data: &[u8], at: &mut usize) -> Option<u32> {
    let bytes = data.get(*at..*at + 4)?;
    *at += 4;
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

pub(super) fn read_text(data: &[u8], at: &mut usize) -> Option<String> {
    let length = read_u32(data, at)? as usize;
    let bytes = data.get(*at..*at + length)?;
    *at += length;
    while *at % 4 != 0 {
        *at += 1;
    }
    Some(String::from_utf8_lossy(bytes).into_owned())
}

/// Decodes what it knows and stops at the first other type: a packet's length frames it anyway.
pub(super) fn decode(data: &[u8], at: &mut usize) -> Option<Value> {
    decode_at(data, at, 0)
}
fn decode_at(data: &[u8], at: &mut usize, depth: u8) -> Option<Value> {
    if depth > 16 {
        return None;
    }
    let header = read_u32(data, at)?;
    let wide = header & (1 << 16) != 0;
    match header & 0xFF {
        2 if wide => {
            let bytes = data.get(*at..*at + 8)?;
            *at += 8;
            Some(Value::Int(i64::from_le_bytes(bytes.try_into().ok()?)))
        }
        2 => Some(Value::Int(read_u32(data, at)? as i32 as i64)),
        4 => Some(Value::String(read_text(data, at)?)),
        28 => {
            let count = read_u32(data, at)? & 0x7FFF_FFFF;
            let mut items = Vec::new();
            for _ in 0..count {
                match decode_at(data, at, depth + 1) {
                    Some(item) => items.push(item),
                    None => {
                        items.push(Value::Other);
                        break;
                    }
                }
            }
            Some(Value::Array(items))
        }
        29 => {
            let size = read_u32(data, at)? as usize;
            let padded = data.get(*at..*at + size.next_multiple_of(4))?;
            *at += padded.len();
            Some(Value::Bytes(padded[..size].to_vec()))
        }
        33 => {
            let count = read_u32(data, at)? as usize;
            if count > data.len().saturating_sub(*at) / 8 {
                return None;
            }
            let mut numbers = Vec::with_capacity(count);
            for _ in 0..count {
                let bytes = data.get(*at..*at + 8)?;
                *at += 8;
                numbers.push(f64::from_le_bytes(bytes.try_into().ok()?));
            }
            Some(Value::Floats(numbers))
        }
        34 => {
            let count = read_u32(data, at)?;
            let mut items = Vec::new();
            for _ in 0..count {
                items.push(Value::String(read_text(data, at)?));
            }
            Some(Value::Array(items))
        }
        _ => None,
    }
}
