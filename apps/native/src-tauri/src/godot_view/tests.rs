// SPDX-License-Identifier: AGPL-3.0-or-later

use super::protocol::{decode, encode, encode_array, packet};
use super::*;
use std::io::Read;
use std::net::TcpStream;

#[test]
fn exit_closes_all_views_even_without_window_destroyed() {
    let views = GodotView::default();
    let children = ["main", "road"].map(|label| {
        let child = Command::new("sleep").arg("3").spawn().unwrap();
        let id = rustix::process::Pid::from_child(&child);
        let shared = Arc::new(Mutex::new(Inner {
            child: Some(child),
            ..Inner::default()
        }));
        views
            .views
            .lock()
            .unwrap()
            .insert(label.into(), shared.clone());
        (id, shared)
    });
    views.end_all();
    views.end_all();
    for (id, shared) in children {
        assert!(rustix::process::test_kill_process(id).is_err());
        let inner = shared.lock().unwrap();
        assert!(inner.child.is_none());
        assert!(!inner.active(0));
    }
}

#[test]
fn stop_interrupts_accept_and_old_messages_cannot_change_the_new_scene() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let shared = Arc::new(Mutex::new(Inner::default()));
    let worker = shared.clone();
    let (done, ended) = std::sync::mpsc::channel();
    let join = std::thread::spawn(move || {
        assert!(accept(&listener, &worker, 0).unwrap().is_none());
        done.send(()).unwrap();
    });
    std::thread::sleep(std::time::Duration::from_millis(50));
    let next = shared.lock().unwrap().invalidate();
    ended
        .recv_timeout(std::time::Duration::from_secs(2))
        .unwrap();
    join.join().unwrap();
    let mut inner = shared.lock().unwrap();
    assert!(!inner.receive(0, 7, "ridrs:ready"));
    inner.fail(0, "old reader".into());
    assert!(!inner.ready && inner.thread == 0 && inner.active(next));
    assert!(inner.receive(next, 8, "ridrs:ready"));
    assert!(inner.ready && inner.thread == 8);
}

#[test]
fn a_failed_write_closes_both_halves_and_rejects_later_messages() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let mut peer = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    let (stream, _) = listener.accept().unwrap();
    stream.shutdown(std::net::Shutdown::Write).unwrap();
    let mut inner = Inner {
        stream: Some(stream),
        thread: 1,
        ..Inner::default()
    };
    send(&mut inner, "ridrs:timetable", &[]);
    assert!(inner.stream.is_none());
    assert!(inner.failure.as_ref().unwrap().contains("write failed"));
    assert!(!inner.receive(0, 1, "ridrs:ready"));
    assert_eq!(peer.read(&mut [0]).unwrap(), 0);
}

#[test]
fn webview_timetable_and_status_match_the_native_protocol() {
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../tests/fixtures/contracts/native-ipc.json"
    ))
    .unwrap();
    let f = &cases["godot"];
    assert_eq!(f["start"], __tauri_command_name_godot_view_start!());
    assert_eq!(f["status"], __tauri_command_name_godot_view_status!());
    assert_eq!(f["timetable"], __tauri_command_name_godot_view_timetable!());
    assert_eq!(f["stop"], __tauri_command_name_godot_view_stop!());
    let table = &f["table"];
    let segments: Vec<Segment> = serde_json::from_value(table["segments"].clone()).unwrap();
    let frame: Frame = serde_json::from_value(table["frame"].clone()).unwrap();
    assert_eq!(
        (frame.x, frame.y, frame.width, frame.height),
        (8., 12., 800., 600.)
    );
    let to = table["to"].as_f64().unwrap();
    assert_eq!(to - segments[0].from, 150.);
    let floats = timetable_floats(&segments);
    assert_eq!(
        floats,
        [
            1_700_000_000_000.,
            450.5,
            8.,
            1_700_000_000_050.,
            450.9,
            8.2
        ]
    );
    let wire = packet(
        "ridrs:timetable",
        42,
        &[Value::Float(to), Value::Floats(floats.clone())],
    );
    let end = wire.len();
    assert_eq!(&wire[end - 64..end - 56], &to.to_le_bytes());
    assert_eq!(
        &wire[end - 48..],
        floats
            .iter()
            .flat_map(|x| x.to_le_bytes())
            .collect::<Vec<_>>()
    );
    let shown = Status {
        state: "shown",
        reason: None,
    };
    let failed = Status {
        state: "failed",
        reason: Some("Godot disconnected".into()),
    };
    assert_eq!(serde_json::to_value(shown).unwrap(), f["shown"]);
    assert_eq!(serde_json::to_value(failed).unwrap(), f["failed"]);
}

#[test]
fn a_timetable_decodes_as_godot_reads_it() {
    let segments = [
        Segment {
            from: 1000.0,
            distance: 450.5,
            rate: 8.0,
        },
        Segment {
            from: 1050.0,
            distance: 450.9,
            rate: 8.2,
        },
    ];
    let bytes = packet(
        "ridrs:timetable",
        42,
        &[
            Value::Float(1150.0),
            Value::Floats(timetable_floats(&segments)),
        ],
    );
    assert_eq!(
        u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize,
        bytes.len() - 4
    );
    let mut at = 0;
    // Floats alone are not decoded (Godot never sends them to us): the array stops there.
    let Some(Value::Array(message)) = decode(&bytes[4..], &mut at) else {
        panic!("not an array")
    };
    assert_eq!(message[0], Value::String("ridrs:timetable".into()));
    assert_eq!(message[1], Value::Int(42));
    // The packed array after the float, as Godot lays it out: type 33, count, doubles.
    let floats_at = bytes.len() - 4 - (4 + 4 + 6 * 8);
    let mut at = floats_at;
    assert_eq!(
        decode(&bytes[4..], &mut at),
        Some(Value::Floats(vec![1000.0, 450.5, 8.0, 1050.0, 450.9, 8.2]))
    );
    assert_eq!(at, bytes.len() - 4);
}

#[test]
fn strings_are_padded_to_four_bytes() {
    let mut out = Vec::new();
    encode(&mut out, &Value::String("embed".into()));
    assert_eq!(out.len(), 4 + 4 + 8);
    let mut at = 0;
    assert_eq!(decode(&out, &mut at), Some(Value::String("embed".into())));
    assert_eq!(at, out.len());
}

#[test]
fn the_context_id_godot_sends_is_read() {
    // ["game_view:set_context_id", thread, [id]] with a 32-bit int, as Godot encodes small ints.
    let mut body = Vec::new();
    encode_array(
        &mut body,
        |out| {
            encode(out, &Value::String("game_view:set_context_id".into()));
            encode(out, &Value::Int(7));
            out.extend_from_slice(&28u32.to_le_bytes());
            out.extend_from_slice(&1u32.to_le_bytes());
            out.extend_from_slice(&2u32.to_le_bytes());
            out.extend_from_slice(&3_047_308_996u32.to_le_bytes());
        },
        3,
    );
    let mut at = 0;
    let Some(Value::Array(message)) = decode(&body, &mut at) else {
        panic!("not an array")
    };
    assert_eq!(
        message[2],
        Value::Array(vec![Value::Int(3_047_308_996u32 as i32 as i64)])
    );
}

#[test]
fn godot_output_lines_are_read() {
    let mut body = Vec::new();
    body.extend_from_slice(&34u32.to_le_bytes());
    body.extend_from_slice(&2u32.to_le_bytes());
    for line in ["one", "two!"] {
        let mut out = Vec::new();
        encode(&mut out, &Value::String(line.into()));
        body.extend_from_slice(&out[4..]);
    }
    let mut at = 0;
    assert_eq!(
        decode(&body, &mut at),
        Some(Value::Array(vec![
            Value::String("one".into()),
            Value::String("two!".into())
        ]))
    );
}

#[test]
fn startup_timeout_reaps_the_process_and_rejects_late_ready() {
    let child = Command::new("sleep").arg("3").spawn().unwrap();
    let id = rustix::process::Pid::from_child(&child);
    let mut scene = Inner {
        child: Some(child),
        started: Some(std::time::Instant::now() - SHOWN_WITHIN),
        ..Inner::default()
    };
    assert_eq!(session::status(&mut scene).state, "failed");
    assert!(rustix::process::test_kill_process(id).is_err());
    assert!(!scene.receive(0, 1, "ridrs:ready"));
}

#[test]
fn padded_snapshot_bytes_are_read_between_variants() {
    let mut bytes = Vec::new();
    let chunk = Value::Bytes(vec![137, 80, 78]);
    encode(&mut bytes, &chunk);
    encode(&mut bytes, &Value::Int(9));
    let mut at = 0;
    assert_eq!(decode(&bytes, &mut at), Some(chunk));
    assert_eq!(decode(&bytes, &mut at), Some(Value::Int(9)));
    assert!(decode(&bytes[..11], &mut 0).is_none());
}

#[test]
fn closing_either_window_reaps_only_its_own_child() {
    for [first, second] in [["main", "road"], ["road", "main"]] {
        let views = GodotView::default();
        let [one, two] = [first, second].map(|label| {
            let child = Command::new("sleep").arg("8").spawn().unwrap();
            let id = rustix::process::Pid::from_child(&child);
            let scene = Inner {
                child: Some(child),
                ..Inner::default()
            };
            views
                .views
                .lock()
                .unwrap()
                .insert(label.into(), Arc::new(Mutex::new(scene)));
            id
        });
        views.close(first);
        assert!(rustix::process::test_kill_process(one).is_err());
        assert!(rustix::process::test_kill_process(two).is_ok());
        views.close(second);
        assert!(rustix::process::test_kill_process(two).is_err());
        assert!(views.views.lock().unwrap().is_empty());
    }
}
