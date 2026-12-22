// SPDX-License-Identifier: AGPL-3.0-or-later

//! Loopback HTTP sources and stream integration tests.

use super::cache::ranges_file;
use super::*;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

/// A source like YouTube's: ranges of `bytes` at `/v?t=<token>`; another token is refused with 403.
/// It can hang once after some bytes, and send at a limited rate.
pub(crate) struct Server {
    pub bytes: Vec<u8>,
    pub token: String,
    wrong_interval: bool,
    pub hang_once_after: Option<usize>,
    pub rate: Option<u64>,
    pub requests: Vec<(String, u64, u64)>,
    pub in_flight: usize,
    pub max_in_flight: usize,
}

pub(crate) const SIZE: usize = 1024 * 1024;

pub(crate) fn data() -> Vec<u8> {
    (0..SIZE as u32)
        .map(|i| (i % 251) as u8 ^ (i >> 12) as u8)
        .collect()
}

pub(crate) fn server() -> Arc<Mutex<Server>> {
    Arc::new(Mutex::new(Server {
        bytes: data(),
        token: "a".into(),
        wrong_interval: false,
        hang_once_after: None,
        rate: None,
        requests: vec![],
        in_flight: 0,
        max_in_flight: 0,
    }))
}

/// Serves `server`; the URL without its token.
pub(crate) fn serve(server: Arc<Mutex<Server>>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let server = server.clone();
            std::thread::spawn(move || answer(stream.unwrap(), &server));
        }
    });
    format!("http://{address}/v?t=")
}

fn answer(mut stream: std::net::TcpStream, server: &Mutex<Server>) {
    let mut request = Vec::new();
    let mut buffer = [0u8; 1024];
    while !request.windows(4).any(|w| w == b"\r\n\r\n") {
        let Ok(n) = stream.read(&mut buffer) else {
            return;
        };
        if n == 0 {
            return;
        }
        request.extend_from_slice(&buffer[..n]);
    }
    let text = String::from_utf8_lossy(&request).to_lowercase();
    let token = text
        .split_whitespace()
        .nth(1)
        .and_then(|p| p.split("t=").nth(1))
        .unwrap_or("")
        .to_owned();
    let range = text
        .lines()
        .find_map(|l| l.strip_prefix("range: bytes=").map(|v| v.trim().to_owned()));
    let (body, hang, rate) = {
        let mut s = server.lock().unwrap();
        let len = s.bytes.len() as u64;
        let (from, to) = match range.as_deref().and_then(|r| r.split_once('-')) {
            Some((a, b)) => (
                a.parse().unwrap(),
                b.parse().unwrap_or(len - 1).min(len - 1),
            ),
            None => (0, len - 1),
        };
        s.requests.push((token.clone(), from, to));
        if token != s.token {
            drop(s);
            let _ = stream.write_all(
                b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            return;
        }
        let (from, to) = if s.wrong_interval {
            (0, to - from)
        } else {
            (from, to)
        };
        s.in_flight += 1;
        s.max_in_flight = s.max_in_flight.max(s.in_flight);
        let head = format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {from}-{to}/{len}\r\nConnection: close\r\n\r\n",
            to - from + 1
        );
        let _ = stream.write_all(head.as_bytes());
        (
            s.bytes[from as usize..=to as usize].to_vec(),
            s.hang_once_after.take(),
            s.rate,
        )
    };
    // A request ends before its last piece: the client may ask again as soon as it has it.
    let mut counted = true;
    let mut sent = 0;
    let pieces = body.chunks(4096).count();
    for (i, piece) in body.chunks(4096).enumerate() {
        if hang.is_some_and(|after| sent >= after) {
            std::thread::sleep(Duration::from_secs(10));
            break;
        }
        if let Some(rate) = rate {
            std::thread::sleep(Duration::from_secs_f64(piece.len() as f64 / rate as f64));
        }
        if i + 1 == pieces {
            server.lock().unwrap().in_flight -= 1;
            counted = false;
        }
        if stream.write_all(piece).is_err() {
            break;
        }
        sent += piece.len();
    }
    if counted {
        server.lock().unwrap().in_flight -= 1;
    }
}

pub(crate) const SETTINGS: Settings = Settings {
    chunk: 64 * 1024,
    parallel: 2,
    min_fetch: 16 * 1024,
    stall: Duration::from_millis(300),
    retries: 3,
    throttle_window: Duration::from_millis(500),
    renew_before: Duration::from_secs(1),
    read_timeout: Duration::from_secs(1),
};

pub(crate) fn runtime() -> tokio::runtime::Handle {
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RUNTIME
        .get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()
                .unwrap()
        })
        .handle()
        .clone()
}

pub(crate) fn streams() -> Streams {
    Streams::new(reqwest::Client::new(), runtime(), SETTINGS)
}

pub(crate) fn source(url: &str, token: &str) -> Source {
    Source {
        url: format!("{url}{token}"),
        size: SIZE as u64,
        headers: vec![],
        expires: None,
        min_rate: None,
    }
}

const PATH: &str = "videos/y/Col.mp4";

fn requests(server: &Mutex<Server>) -> Vec<(String, u64, u64)> {
    server.lock().unwrap().requests.clone()
}

/// Waits up to 5 s for `done`.
fn eventually(done: impl Fn() -> bool) {
    let until = Instant::now() + Duration::from_secs(5);
    while !done() {
        assert!(Instant::now() < until, "not within 5 s");
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn rejects_the_wrong_bytes_before_they_reach_the_cache() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    server.lock().unwrap().wrong_interval = true;
    assert!(matches!(
        streams.read(PATH, 4, 4, 0),
        Err(ReadError::Failed(_))
    ));
    assert_eq!(streams.state(PATH).unwrap().cached, 0);
    server.lock().unwrap().wrong_interval = false;
    assert_eq!(streams.read(PATH, 4, 4, 0).unwrap(), data()[4..8]);
}

#[test]
fn legacy_intervals_are_rebuilt_only_for_the_cache_opened_online() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let cache = dir.path().join("cache");
    std::fs::write(&cache, vec![0; SIZE]).unwrap();
    let old = serde_json::json!({ "size": SIZE, "ranges": [[0, SIZE]] });
    std::fs::write(ranges_file(&cache), old.to_string()).unwrap();
    let streams = streams();
    assert_eq!(streams.open_cached(PATH, &cache).unwrap(), None);
    assert!(cache.exists());
    streams
        .open(PATH, &cache, source(&serve(server), "a"), |_| {})
        .unwrap();
    assert_eq!(streams.state(PATH).unwrap().cached, 0);
    assert_eq!(streams.read(PATH, 0, 10, 0).unwrap(), data()[..10]);
}

#[test]
fn the_opening_probe_returns_a_rate_and_leaves_the_bytes_for_playback() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    assert!(streams.probe(PATH, 64_000).unwrap() > 0);
    assert_eq!(streams.state(PATH).unwrap().cached, 64_000);
    let before = requests(&server).len();
    assert_eq!(streams.probe(PATH, 64_000).unwrap(), 0, "no network sample");
    assert_eq!(streams.read(PATH, 0, 1000, 0).unwrap(), data()[..1000]);
    assert_eq!(requests(&server).len(), before);
    streams.close(PATH);
    assert_eq!(streams.probe(PATH, 64_000), Err(ReadError::Closed));
}

#[test]
fn probe_counts_only_gaps_in_the_sample_even_when_the_minimum_fetch_is_larger() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let streams = streams();
    streams
        .open(
            PATH,
            &dir.path().join("cache"),
            source(&serve(server.clone()), "a"),
            |_| {},
        )
        .unwrap();
    streams.read(PATH, 0, 64_000, 0).unwrap();
    // One new byte in the sample and a timing floor of 1 ms. The fetch itself is 16 KiB.
    let rate = streams.probe(PATH, 64_001).unwrap();
    assert!((1..=1000).contains(&rate), "rate: {rate}");
    assert_eq!(requests(&server)[1].1, 64_000);
}

#[test]
fn an_overlong_unframed_body_cannot_finish_a_cache() {
    let dir = tempfile::tempdir().unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/video", listener.local_addr().unwrap());
    let sender = std::thread::spawn(move || {
        let (mut socket, _) = listener.accept().unwrap();
        let mut request = [0; 1024];
        assert!(socket.read(&mut request).unwrap() > 0);
        socket.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/4\r\nConnection: close\r\n\r\nABCDE").unwrap();
    });
    let streams = streams();
    let cache = dir.path().join("cache");
    streams
        .open(
            PATH,
            &cache,
            Source {
                size: 4,
                ..source(&url, "")
            },
            |_| {},
        )
        .unwrap();
    assert!(matches!(
        streams.read(PATH, 0, 4, 0),
        Err(ReadError::Failed(_))
    ));
    sender.join().unwrap();
    streams.close(PATH);
    assert_eq!(streams.open_cached(PATH, &cache).unwrap(), None);
}

#[test]
fn only_a_complete_cache_can_be_reopened_offline_and_saved() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let cache = dir.path().join("cache");
    let streams = streams();
    let url = serve(server.clone());
    streams
        .open(PATH, &cache, source(&url, "a"), |_| {})
        .unwrap();
    streams.read(PATH, 500_000, 20_000, 0).unwrap();
    streams.close(PATH);
    assert_eq!(streams.open_cached(PATH, &cache).unwrap(), None);
    streams
        .open(PATH, &cache, source(&url, "a"), |_| {})
        .unwrap();
    assert_eq!(streams.state(PATH).unwrap().cached, 20_000);
    streams.read(PATH, 0, SIZE as u64, 0).unwrap();
    streams.close(PATH);
    let before = requests(&server).len();
    assert_eq!(
        streams.open_cached(PATH, &cache).unwrap(),
        Some(SIZE as u64)
    );
    let target = dir.path().join("video.mp4");
    streams
        .save_stream(PATH, &target, || false, |_, _| {})
        .unwrap();
    assert_eq!(std::fs::read(target).unwrap(), data());
    assert_eq!(requests(&server).len(), before);
}

#[test]
fn cancelling_a_save_does_not_wait_for_a_stalled_source_or_close_playback() {
    let dir = tempfile::tempdir().unwrap();
    let server = server();
    let url = serve(server.clone());
    let target = dir.path().join("offline.mp4");
    let mut settings = SETTINGS;
    settings.stall = Duration::from_secs(5);
    let streams = Streams::new(reqwest::Client::new(), runtime(), settings);
    server.lock().unwrap().hang_once_after = Some(0);
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    let started = Instant::now();
    let result = streams.save_stream(PATH, &target, || !requests(&server).is_empty(), |_, _| {});
    assert!(result.unwrap_err().contains("cancelled"));
    assert!(started.elapsed() < Duration::from_secs(2));
    assert!(!target.exists());
    assert!(streams.state(PATH).is_some());
    // The cancelled save must not leave the player waiting on its five-second stall.
    assert_eq!(streams.read(PATH, 0, 1000, 0).unwrap(), data()[..1000]);
    streams.close(PATH);
}

#[test]
fn saving_fills_only_gaps_and_a_complete_cache_needs_no_request() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    let target = dir.path().join("offline.mp4");
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    streams.read(PATH, 0, 40_000, 0).unwrap();
    assert!(streams
        .save_stream(PATH, &target, || true, |_, _| {})
        .is_err());
    assert!(!target.exists());
    streams
        .save_stream(PATH, &target, || false, |_, _| {})
        .unwrap();
    assert_eq!(std::fs::read(&target).unwrap(), data());
    assert!(requests(&server)[1..]
        .iter()
        .all(|(_, start, _)| *start >= 40_000));
    let before = requests(&server).len();
    let other = dir.path().join("second.mp4");
    streams
        .save_stream(PATH, &other, || false, |_, _| {})
        .unwrap();
    streams.close(PATH);
    assert_eq!(requests(&server).len(), before);
    assert_eq!(std::fs::read(other).unwrap(), data());
}

#[test]
fn reads_a_range_from_the_source_and_keeps_it_for_the_next_read() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    assert_eq!(streams.size(PATH), Some(SIZE as u64));
    assert_eq!(
        streams.read(PATH, 500_000, 1000, 0).unwrap(),
        data()[500_000..501_000]
    );
    let asked = requests(&server).len();
    assert_eq!(asked, 1);
    let (_, from, to) = requests(&server)[0].clone();
    assert_eq!(
        (from, to + 1 - from),
        (500_000, SETTINGS.min_fetch),
        "at least min_fetch"
    );
    assert_eq!(
        streams.read(PATH, 500_100, 500, 0).unwrap(),
        data()[500_100..500_600]
    );
    assert_eq!(requests(&server).len(), asked, "read from the cache");
}

#[test]
fn a_cache_opened_again_reads_without_the_network() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let cache = dir.path().join("cache");
    let first = streams();
    first.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
    first.read(PATH, 0, 40_000, 0).unwrap();
    first.close(PATH);
    assert_eq!(first.size(PATH), None);
    let asked = requests(&server).len();
    let again = streams();
    again.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
    assert_eq!(
        again.read(PATH, 100, 30_000, 0).unwrap(),
        data()[100..30_100]
    );
    assert_eq!(requests(&server).len(), asked);
    assert_eq!(again.state(PATH).unwrap().cached, 40_000);
}

#[test]
fn fetches_only_the_missing_part_of_a_read() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    streams.read(PATH, 0, 20_000, 0).unwrap();
    assert_eq!(
        streams.read(PATH, 10_000, 30_000, 0).unwrap(),
        data()[10_000..40_000]
    );
    let (_, from, _) = requests(&server).last().cloned().unwrap();
    assert_eq!(from, 20_000);
}

#[test]
fn a_cache_of_another_size_starts_over() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let cache = dir.path().join("cache");
    std::fs::write(&cache, vec![7u8; 1000]).unwrap();
    std::fs::write(ranges_file(&cache), r#"{"size":1000,"ranges":[[0,1000]]}"#).unwrap();
    let streams = streams();
    streams
        .open(PATH, &cache, source(&url, "a"), |_| {})
        .unwrap();
    assert_eq!(streams.state(PATH).unwrap().cached, 0);
    assert_eq!(streams.read(PATH, 0, 100, 0).unwrap(), data()[..100]);
}

#[test]
fn reads_ahead_the_window_the_player_names_two_chunks_at_a_time() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    server.lock().unwrap().rate = Some(2_000_000);
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    streams.read(PATH, 0, 1000, 400_000).unwrap();
    eventually(|| streams.holds(PATH, 0..401_000));
    let ahead = &requests(&server)[1..];
    assert!(
        ahead
            .iter()
            .all(|(_, from, to)| to + 1 - from <= SETTINGS.chunk),
        "{ahead:?}"
    );
    assert!(
        ahead.iter().all(|(_, _, to)| *to < 401_000),
        "nothing past the window: {ahead:?}"
    );
    assert_eq!(server.lock().unwrap().max_in_flight, 2);
}

#[test]
fn a_jump_cancels_the_chunks_ahead_outside_the_new_window() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    server.lock().unwrap().rate = Some(200_000);
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    streams.read(PATH, 0, 1000, 600_000).unwrap();
    std::thread::sleep(Duration::from_millis(100));
    streams.read(PATH, 900_000, 1000, 50_000).unwrap();
    eventually(|| streams.holds(PATH, 900_000..951_000));
    std::thread::sleep(Duration::from_millis(300));
    assert!(!streams.holds(PATH, 0..601_000), "the old window was left");
    let late = requests(&server)
        .iter()
        .filter(|(_, from, _)| *from > 200_000 && *from < 900_000)
        .count();
    assert_eq!(late, 0, "no chunk of the old window started after the jump");
}

#[test]
fn renewal_discards_an_in_flight_response_from_the_previous_url() {
    let (dir, old, new) = (tempfile::tempdir().unwrap(), server(), server());
    old.lock().unwrap().rate = Some(25_000);
    old.lock().unwrap().bytes.fill(0);
    let streams = Arc::new(streams());
    streams
        .open(
            PATH,
            &dir.path().join("cache"),
            source(&serve(old.clone()), "a"),
            |_| {},
        )
        .unwrap();
    let other = streams.clone();
    let reader = std::thread::spawn(move || other.read(PATH, 0, 1000, 0));
    eventually(|| old.lock().unwrap().in_flight > 0);
    streams
        .renew(PATH, source(&serve(new.clone()), "a"))
        .unwrap();
    assert_eq!(reader.join().unwrap().unwrap()[..20], data()[..20]);
    eventually(|| old.lock().unwrap().in_flight == 0);
    assert_eq!(streams.read(PATH, 0, 1000, 0).unwrap(), data()[..1000]);
    assert_eq!(requests(&new).len(), 1);
}

#[test]
fn a_waiting_reader_preempts_speculation_before_it_gets_its_bytes() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    server.lock().unwrap().rate = Some(100_000);
    let streams = Arc::new(streams());
    streams
        .open(
            PATH,
            &dir.path().join("cache"),
            source(&serve(server.clone()), "a"),
            |_| {},
        )
        .unwrap();
    streams.read(PATH, 0, 100, 300_000).unwrap();
    eventually(|| server.lock().unwrap().in_flight == 2);
    let other = streams.clone();
    let reader = std::thread::spawn(move || other.read(PATH, 900_000, 32_000, 0));
    eventually(|| requests(&server).iter().any(|r| r.1 == 900_000));
    let stream = streams.get(PATH).unwrap();
    assert!(stream
        .inner
        .lock()
        .unwrap()
        .fetches
        .iter()
        .all(Fetch::waited));
    assert_eq!(reader.join().unwrap().unwrap(), data()[900_000..932_000]);
}

#[test]
fn a_request_that_hangs_is_made_again_where_it_stopped() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    server.lock().unwrap().hang_once_after = Some(20_480);
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    assert_eq!(streams.read(PATH, 0, 60_000, 0).unwrap(), data()[..60_000]);
    let asked = requests(&server);
    assert_eq!(asked.len(), 2, "{asked:?}");
    assert_eq!(asked[1].1, 20_480);
}

#[test]
fn a_refused_url_holds_the_read_until_a_new_one_comes() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = Arc::new(Streams::new(
        reqwest::Client::new(),
        runtime(),
        Settings {
            read_timeout: Duration::from_secs(5),
            ..SETTINGS
        },
    ));
    let heard = Arc::new(Mutex::new(Vec::new()));
    let log = heard.clone();
    streams
        .open(
            PATH,
            &dir.path().join("cache"),
            source(&url, "old"),
            move |state| log.lock().unwrap().push(state.needs_url.clone()),
        )
        .unwrap();
    let reader = {
        let streams = streams.clone();
        std::thread::spawn(move || streams.read(PATH, 1000, 2000, 0))
    };
    eventually(|| streams.state(PATH).unwrap().needs_url == Some(Need::Refused(403)));
    assert!(streams.state(PATH).unwrap().buffering);
    assert!(heard.lock().unwrap().contains(&Some(Need::Refused(403))));
    streams.renew(PATH, source(&url, "a")).unwrap();
    assert_eq!(reader.join().unwrap().unwrap(), data()[1000..3000]);
    assert!(!streams.state(PATH).unwrap().buffering);
    assert!(!streams.state(PATH).unwrap().interrupted);
    assert_eq!(streams.state(PATH).unwrap().needs_url, None);
    assert_eq!(requests(&server).last().unwrap().0, "a");
}

#[test]
fn a_read_without_a_new_url_fails_after_its_time() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "old"), |_| {})
        .unwrap();
    let started = Instant::now();
    assert_eq!(streams.read(PATH, 0, 100, 0), Err(ReadError::TimedOut));
    assert!(started.elapsed() >= SETTINGS.read_timeout);
    assert!(!streams.state(PATH).unwrap().buffering);
    assert!(streams.state(PATH).unwrap().interrupted);
}

#[test]
fn a_new_url_of_another_size_fails_the_stream() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    streams
        .open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {})
        .unwrap();
    let other = Source {
        size: 5,
        ..source(&url, "a")
    };
    assert!(streams.renew(PATH, other).is_err());
    assert!(streams.state(PATH).unwrap().failed.is_some());
    assert!(matches!(
        streams.read(PATH, 0, 100, 0),
        Err(ReadError::Failed(_))
    ));
}

#[test]
fn says_when_its_url_will_expire() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = streams();
    let heard = Arc::new(Mutex::new(Vec::new()));
    let log = heard.clone();
    let expires = SystemTime::now() + SETTINGS.renew_before + Duration::from_millis(300);
    let expiring = Source {
        expires: Some(expires),
        ..source(&url, "a")
    };
    streams
        .open(PATH, &dir.path().join("cache"), expiring, move |s| {
            log.lock().unwrap().push(s.needs_url.clone())
        })
        .unwrap();
    assert_eq!(streams.state(PATH).unwrap().needs_url, None);
    eventually(|| streams.state(PATH).unwrap().needs_url == Some(Need::Expiring));
    assert!(heard.lock().unwrap().contains(&Some(Need::Expiring)));
    streams.renew(PATH, source(&url, "a")).unwrap();
    assert_eq!(streams.state(PATH).unwrap().needs_url, None);
}

#[test]
fn short_fetches_contribute_to_the_same_bandwidth_measurement() {
    let dir = tempfile::tempdir().unwrap();
    let streams = streams();
    streams
        .open(
            PATH,
            &dir.path().join("cache"),
            source("http://localhost", "a"),
            |_| {},
        )
        .unwrap();
    let stream = streams.get(PATH).unwrap();
    let mut inner = stream.inner.lock().unwrap();
    for id in 0..2 {
        inner.fetches.push(Fetch {
            id,
            range: 0..1000,
            failure: Failure::default(),
            abort: None,
        });
        inner.rate.busy_since = Some(Instant::now() - Duration::from_secs(12));
        inner.rate.arrived += 1000;
        let rate = inner.rate.measure(Duration::from_secs(20));
        if id == 0 {
            assert_eq!(rate, None);
        } else {
            assert!(matches!(rate, Some(80..=84)), "{rate:?}");
        }
        inner.remove_fetch(id);
    }
}

#[test]
fn reports_a_sustained_rate_excluding_cached_reads() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    server.lock().unwrap().rate = Some(120_000);
    let url = serve(server.clone());
    let streams = streams();
    let rates = Arc::new(Mutex::new(Vec::new()));
    let log = rates.clone();
    let fast = Source {
        min_rate: Some(5_000),
        ..source(&url, "a")
    };
    streams
        .open(PATH, &dir.path().join("cache"), fast, move |s| {
            if let Some(rate) = s.bytes_per_second {
                log.lock().unwrap().push(rate);
            }
        })
        .unwrap();
    streams.read(PATH, 0, 1000, 500_000).unwrap();
    eventually(|| !rates.lock().unwrap().is_empty());
    assert!(rates.lock().unwrap()[0] > 5_000);
    assert_eq!(streams.state(PATH).unwrap().needs_url, None);
}

#[test]
fn says_when_its_url_is_throttled() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    server.lock().unwrap().rate = Some(100_000);
    let url = serve(server.clone());
    let streams = streams();
    let slow = Source {
        min_rate: Some(1_000_000),
        ..source(&url, "a")
    };
    streams
        .open(PATH, &dir.path().join("cache"), slow, |_| {})
        .unwrap();
    streams.read(PATH, 0, 1000, 500_000).unwrap();
    eventually(|| streams.state(PATH).unwrap().needs_url == Some(Need::Throttled));
}

#[test]
fn cancelling_a_save_keeps_a_range_that_playback_has_joined() {
    use std::sync::atomic::{AtomicBool, Ordering};
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    server.lock().unwrap().rate = Some(120_000);
    let streams = Arc::new(streams());
    streams
        .open(
            PATH,
            &dir.path().join("cache"),
            source(&serve(server.clone()), "a"),
            |_| {},
        )
        .unwrap();
    let cancel = Arc::new(AtomicBool::new(false));
    let target = dir.path().join("offline.mp4");
    let writer = {
        let streams = streams.clone();
        let cancel = cancel.clone();
        std::thread::spawn(move || {
            streams.save_stream(PATH, &target, || cancel.load(Ordering::Acquire), |_, _| {})
        })
    };
    eventually(|| !requests(&server).is_empty());
    let reader = {
        let streams = streams.clone();
        std::thread::spawn(move || streams.read(PATH, 0, 60_000, 0))
    };
    let stream = streams.get(PATH).unwrap();
    eventually(|| {
        stream
            .inner
            .lock()
            .unwrap()
            .fetches
            .iter()
            .any(|f| Arc::strong_count(&f.failure) == 3)
    });
    cancel.store(true, Ordering::Release);
    assert!(writer.join().unwrap().unwrap_err().contains("cancelled"));
    assert_eq!(reader.join().unwrap().unwrap(), data()[..60_000]);
    assert_eq!(requests(&server).len(), 1);
    streams.close(PATH);
}

#[test]
fn exit_closes_all_streams_wakes_readers_and_persists_checked_bytes() {
    let (dir, server) = (tempfile::tempdir().unwrap(), server());
    let url = serve(server.clone());
    let streams = Arc::new(streams());
    let cache = dir.path().join("first");
    streams
        .open(PATH, &cache, source(&url, "a"), |_| {})
        .unwrap();
    streams.read(PATH, 0, 20_000, 0).unwrap();
    let other = "videos/y/second.mp4";
    streams
        .open(other, &dir.path().join("other"), source(&url, "a"), |_| {})
        .unwrap();
    server.lock().unwrap().hang_once_after = Some(0);
    let read = {
        let streams = streams.clone();
        std::thread::spawn(move || streams.read(other, 0, 1000, 0))
    };
    eventually(|| server.lock().unwrap().in_flight > 0);
    streams.end_all();
    assert_eq!(read.join().unwrap(), Err(ReadError::Closed));
    assert!(streams.caches().is_empty());
    assert!(streams
        .open(PATH, &cache, source(&url, "a"), |_| {})
        .is_err());
    assert!(streams.open_cached(PATH, &cache).is_err());
    let next = self::streams();
    next.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
    assert_eq!(next.state(PATH).unwrap().cached, 20_000);
    assert_eq!(next.read(PATH, 0, 20_000, 0).unwrap(), data()[..20_000]);
    assert_eq!(requests(&server).len(), 2);
}
