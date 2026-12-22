// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{
    protocol::{decode, packet, Value},
    window::attach,
    Inner, SHOWN_WITHIN,
};
use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::{Arc, Mutex},
};
/// Stop and replacement must release the listener even if Godot never connects.
pub(super) fn accept(
    listener: &TcpListener,
    shared: &Mutex<Inner>,
    generation: u64,
) -> std::io::Result<Option<TcpStream>> {
    loop {
        {
            let mut inner = shared.lock().unwrap();
            if !inner.active(generation)
                || inner.started.is_some_and(|at| at.elapsed() >= SHOWN_WITHIN)
            {
                return Ok(None);
            }
            if let Some(child) = inner.child.as_mut() {
                if child.try_wait()?.is_some() {
                    return Ok(None);
                }
            }
        }
        match listener.accept() {
            Ok((stream, _)) => {
                stream.set_nonblocking(false)?;
                stream.set_nodelay(true)?;
                stream.set_write_timeout(Some(std::time::Duration::from_millis(20)))?;
                let mut inner = shared.lock().unwrap();
                if !inner.active(generation) {
                    return Ok(None);
                }
                inner.stream = Some(stream.try_clone()?);
                return Ok(Some(stream));
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            Err(error) => return Err(error),
        }
    }
}

pub(super) fn read_messages(
    mut stream: TcpStream,
    shared: Arc<Mutex<Inner>>,
    window: tauri::WebviewWindow,
    generation: u64,
) {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 65536];
    loop {
        let Ok(n) = stream.read(&mut chunk) else {
            return;
        };
        if n == 0 {
            return;
        }
        buffer.extend_from_slice(&chunk[..n]);
        while buffer.len() >= 4 {
            let length = u32::from_le_bytes([buffer[0], buffer[1], buffer[2], buffer[3]]) as usize;
            if length > 8 * 1024 * 1024 {
                return;
            }
            if buffer.len() < 4 + length {
                break;
            }
            let body: Vec<u8> = buffer.drain(..4 + length).skip(4).collect();
            let mut at = 0;
            let Some(Value::Array(message)) = decode(&body, &mut at) else {
                continue;
            };
            let (Some(Value::String(name)), Some(Value::Int(thread))) =
                (message.first(), message.get(1))
            else {
                continue;
            };
            {
                let mut inner = shared.lock().unwrap();
                if !inner.receive(generation, *thread, name) {
                    return;
                }
                match (name.as_str(), message.get(2)) {
                    ("ridrs:ready", Some(Value::Array(data))) => {
                        inner.snapshots.supported = matches!(data.first(), Some(Value::Int(1)))
                    }
                    ("ridrs:snapshot", Some(Value::Array(data))) => inner.snapshots.chunk(data),
                    _ => {}
                }
            }
            match (name.as_str(), message.get(2)) {
                ("game_view:set_context_id", Some(Value::Array(data))) => {
                    if let Some(Value::Int(context)) = data.first() {
                        let context = *context as u32;
                        let target = window.clone();
                        let shared = shared.clone();
                        let _ = window.run_on_main_thread(move || {
                            attach(&target, &shared, context, generation)
                        });
                    }
                }
                ("output", Some(Value::Array(data))) => {
                    for part in data {
                        if let Value::Array(lines) = part {
                            for line in lines {
                                if let Value::String(line) = line {
                                    println!("godot: {line}");
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

pub(super) fn send(inner: &mut Inner, name: &str, data: &[Value]) {
    let thread = inner.thread;
    let Some(stream) = inner.stream.as_mut() else {
        return;
    };
    if thread == 0 {
        return;
    }
    // A timeout may already have written the length or a prefix of the body.
    // Sending another packet would corrupt the framing of every later message.
    if let Err(error) = stream.write_all(&packet(name, thread, data)) {
        inner.fail(inner.generation, format!("Godot write failed: {error}"));
    }
}
