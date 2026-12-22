// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
use crate::place::Places;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::Duration;

fn source() -> Source {
    Source {
        url: "https://example.org/a".into(),
        expected_etag: Some("v1".into()),
    }
}

#[test]
fn duplicate_ids_and_targets_do_not_replace_the_writer_even_while_cancelling() {
    let transfers = Transfers::default();
    let (writer, _) = transfers.start("a".into(), "x".into(), source()).unwrap();
    assert!(transfers.save("a".into(), "y".into()).is_err());
    assert!(transfers.start("b".into(), "x".into(), source()).is_err());
    transfers.cancel("a", None).unwrap();
    assert!(writer.cancellation().cancelled());
    assert!(transfers.save("b".into(), "x".into()).is_err());
    assert!(transfers.active().unwrap().is_empty());
    drop(writer);
    let _save = transfers.save("b".into(), "x".into()).unwrap();
    assert!(transfers.start("a".into(), "x".into(), source()).is_err());
    assert!(transfers.active().unwrap().is_empty());
}

#[tokio::test]
async fn only_the_current_attempt_can_release_its_slot() {
    let transfers = Transfers::default();
    let (old, page) = transfers.start("a".into(), "x".into(), source()).unwrap();
    drop(old.remove());
    assert!(page.wait(|_| {}).await.is_err());
    let (next, _) = transfers.start("a".into(), "x".into(), source()).unwrap();
    drop(old);
    transfers.cancel("a", None).unwrap();
    assert!(next.cancellation().cancelled());
}

#[tokio::test]
async fn only_the_matching_catalog_entry_can_take_over_and_import() {
    let transfers = Transfers::default();
    let (writer, first) = transfers.start("a".into(), "x".into(), source()).unwrap();
    let mut changed = source();
    changed.expected_etag = None;
    assert!(transfers.attach("a", "x", &changed, "bad".into()).is_err());
    assert!(transfers.attach("a", "y", &source(), "bad".into()).is_err());
    let second = transfers
        .attach("a", "x", &source(), "second".into())
        .unwrap();
    let last = transfers
        .attach("a", "x", &source(), "last".into())
        .unwrap();
    transfers.cancel("a", None).unwrap();
    transfers.cancel("a", Some("second")).unwrap();
    assert!(!writer.cancellation().cancelled());
    writer.report(Progress {
        received: 10,
        size: Some(10),
    });
    writer.finish(Ok(Fetched {
        size: 10,
        etag: None,
    }));
    assert!(first.wait(|_| {}).await.is_err());
    assert!(second.wait(|_| {}).await.is_err());
    let mut seen = Vec::new();
    assert_eq!(last.wait(|p| seen.push(p.received)).await.unwrap().size, 10);
    assert_eq!(seen, [10]);
    assert!(transfers
        .attach("a", "x", &source(), "late".into())
        .is_err());
    assert!(transfers.active().unwrap().is_empty());
}

#[test]
fn exit_cancels_stream_and_download_and_prevents_restart() {
    let transfers = Transfers::default();
    let (download, _) = transfers.start("a".into(), "x".into(), source()).unwrap();
    let save = transfers.save("b".into(), "y".into()).unwrap();
    transfers.end_all();
    assert!(download.cancellation().cancelled());
    assert!(save.cancellation().cancelled());
    assert!(transfers.save("c".into(), "z".into()).is_err());
}

#[tokio::test]
async fn reload_replays_the_last_count_and_can_stop_a_stalled_http_body() {
    let dir = tempfile::tempdir().unwrap();
    let places = Arc::new(Places::new(
        dir.path().into(),
        dir.path().join("places.json"),
    ));
    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/file", server.local_addr().unwrap());
    let (release, stalled) = std::sync::mpsc::channel::<()>();
    let peer = std::thread::spawn(move || {
        let (mut socket, _) = server.accept().unwrap();
        socket.read_exact(&mut [0; 4]).unwrap();
        socket
            .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nabcde")
            .unwrap();
        let _ = stalled.recv_timeout(Duration::from_secs(5));
    });
    let transfers = Transfers::default();
    let source = Source {
        url,
        expected_etag: None,
    };
    let first = transfers
        .download(
            &reqwest::Client::new(),
            "a".into(),
            "x".into(),
            source.clone(),
            places.hold("x").unwrap(),
        )
        .unwrap();
    let mut reload = None;
    let run = async {
        let old = first
            .wait(|p| {
                assert_eq!(p.received, 5);
                let active = transfers.active().unwrap().pop().unwrap();
                reload = Some(
                    transfers
                        .attach(&active.job, &active.target, &source, "next".into())
                        .unwrap(),
                );
            })
            .await;
        assert!(old.is_err());
        let result = reload
            .unwrap()
            .wait(|p| {
                assert_eq!((p.received, p.size), (5, Some(10)));
                transfers.cancel("a", Some("next")).unwrap();
            })
            .await;
        assert!(result.unwrap_err().ends_with("cancelled"));
    };
    tokio::time::timeout(Duration::from_secs(3), run)
        .await
        .unwrap();
    drop(release);
    peer.join().unwrap();
    assert_eq!(std::fs::read(dir.path().join("x.part")).unwrap(), b"abcde");
    assert!(!dir.path().join("x").exists());
    assert!(transfers.active().unwrap().is_empty());
}
