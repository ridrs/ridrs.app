// SPDX-License-Identifier: AGPL-3.0-or-later

//! `data.fetch` in Rust: a URL into a file, resumable. The data goes to `<target>.part`, what it
//! was fetched against to `<target>.part.json`. A second fetch of the same URL goes on from the
//! part's end with `Range` and `If-Range`; a source that changed meanwhile answers with all of it,
//! which starts over, as does an ETag other than the expected one. The same rules as
//! `plugins/data-fetch-node`.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};

use crate::flush::flush;
use crate::partial::{checked_size, Request};

/// One job and one network waiter. notify_one retains a wakeup between the
/// synchronous cancellation check and the first poll of the request.
#[derive(Default)]
pub struct Cancellation {
    stopped: AtomicBool,
    wake: tokio::sync::Notify,
}

impl Cancellation {
    pub fn cancel(&self) {
        self.stopped.store(true, Ordering::Release);
        self.wake.notify_one();
    }

    pub fn cancelled(&self) -> bool {
        self.stopped.load(Ordering::Acquire)
    }

    async fn wait(&self) {
        if !self.cancelled() {
            self.wake.notified().await;
        }
    }

    async fn send(&self, request: reqwest::RequestBuilder, url: &str) -> Result<reqwest::Response, String> {
        tokio::select! {
            biased;
            _ = self.wait() => Err(format!("{url}: cancelled")),
            response = request.send() => response.map_err(|e| format!("{url}: {e}")),
        }
    }
}

/// What a finished fetch got.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Fetched {
    pub size: u64,
    pub etag: Option<String>,
}

/// What the part file was fetched against: a resume asks for the same version of the source.
#[derive(Serialize, Deserialize)]
struct PartInfo {
    url: String,
    etag: Option<String>,
    #[serde(default)]
    size: Option<u64>,
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

/// Fetches `url` into `target`; `progress` gets the bytes so far and, once known, all of them.
/// Fails when `cancel` is set, keeping the part for the next fetch.
pub async fn fetch(
    client: &reqwest::Client,
    target: &Path,
    url: &str,
    expected_etag: Option<&str>,
    cancel: &Cancellation,
    mut progress: impl FnMut(u64, Option<u64>),
) -> Result<Fetched, String> {
    if cancel.cancelled() {
        return Err(format!("{url}: cancelled"));
    }
    let part = with_suffix(target, ".part");
    let info = with_suffix(target, ".part.json");
    if let Some(directory) = target.parent() {
        tokio::fs::create_dir_all(directory).await.map_err(|e| e.to_string())?;
    }

    let before: Option<PartInfo> = tokio::fs::read(&info)
        .await
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok());
    let previous_size = before.as_ref().and_then(|b| b.size);
    let resume_etag = before
        .filter(|b| b.url == url && b.etag.is_some() && expected_etag.is_none_or(|e| Some(e) == b.etag.as_deref()))
        .and_then(|b| b.etag);
    let mut offset = match &resume_etag {
        Some(_) => tokio::fs::metadata(&part).await.map(|m| m.len()).unwrap_or(0),
        None => 0,
    };

    let mut request = client.get(url);
    if let (true, Some(etag)) = (offset > 0, &resume_etag) {
        request = request
            .header(reqwest::header::RANGE, format!("bytes={offset}-"))
            .header(reqwest::header::IF_RANGE, etag);
    }
    let mut response = cancel.send(request, url).await?;
    if response.status() == 416 && offset > 0 {
        // Even a part of exactly the remote length may belong to another version. Retry once.
        drop(response);
        response = cancel.send(client.get(url), url).await?;
        offset = 0;
    }
    let mut etag = response.headers().get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok()).map(str::to_owned);
    let size = match response.status().as_u16() {
        200 => {
            offset = 0;
            response.content_length()
        }
        206 if offset > 0 => {
            let tail = Request::Tail { start: offset, size: previous_size };
            let total = checked_size(response.headers(), tail).ok_or_else(|| format!("{url}: invalid Content-Range"))?;
            if etag.is_some() && etag != resume_etag {
                return Err(format!("{url}: ETag changed during resume"));
            }
            etag = etag.or(resume_etag);
            Some(total)
        }
        status => return Err(format!("{url}: HTTP {status}")),
    };
    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(&part)
        .await
        .map_err(|e| e.to_string())?;
    file.set_len(offset).await.map_err(|e| e.to_string())?;
    file.seek(std::io::SeekFrom::Start(offset)).await.map_err(|e| e.to_string())?;
    // Truncate before changing the validator: a crash must not give old bytes a new ETag.
    let noted = serde_json::to_vec(&PartInfo { url: url.to_owned(), etag: etag.clone(), size }).map_err(|e| e.to_string())?;
    tokio::fs::write(&info, noted).await.map_err(|e| e.to_string())?;
    let mut received = offset;
    let mut body = response.bytes_stream();
    loop {
        let chunk = tokio::select! {
            biased;
            _ = cancel.wait() => {
                file.flush().await.map_err(|e| e.to_string())?;
                return Err(format!("{url}: cancelled"));
            }
            next = body.next() => match next {
                Some(chunk) => chunk,
                None => break,
            }
        };
        let chunk = chunk.map_err(|e| format!("{url}: {e}"))?;
        if size.is_some_and(|total| chunk.len() as u64 > total - received) {
            return Err(format!("{url}: body exceeds the declared size"));
        }
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        progress(received, size);
    }
    file.flush().await.map_err(|e| e.to_string())?;
    let file = file.into_std().await;
    tokio::task::spawn_blocking(move || flush(&file))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    if let Some(size) = size {
        if received != size {
            return Err(format!("{url}: {received} of {size} bytes"));
        }
    }
    if cancel.cancelled() {
        return Err(format!("{url}: cancelled"));
    }
    tokio::fs::rename(&part, target).await.map_err(|e| e.to_string())?;
    let _ = tokio::fs::remove_file(&info).await;
    Ok(Fetched { size: received, etag })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// A source like nginx: ranges, an ETag, `If-Range`; it can close the connection after
    /// `cut_after` bytes of the body.
    struct Source {
        bytes: Vec<u8>,
        etag: String,
        cut_after: usize,
        wrong_interval: bool,
        requests: Vec<(Option<String>, Option<String>)>,
    }

    fn serve(source: Arc<Mutex<Source>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut request = Vec::new();
                let mut buffer = [0u8; 1024];
                while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                    let n = stream.read(&mut buffer).unwrap();
                    request.extend_from_slice(&buffer[..n]);
                }
                let text = String::from_utf8_lossy(&request).to_lowercase();
                let header = |name: &str| {
                    text.lines()
                        .find_map(|l| l.strip_prefix(&format!("{name}: ")).map(|v| v.trim().to_owned()))
                };
                let (range, if_range) = (header("range"), header("if-range"));
                let mut source = source.lock().unwrap();
                source.requests.push((range.clone(), if_range.clone()));
                let from = match (&range, &if_range) {
                    (Some(r), i) if i.is_none() || i.as_deref() == Some(source.etag.as_str()) => {
                        r.trim_start_matches("bytes=").trim_end_matches('-').parse().unwrap()
                    }
                    _ => 0,
                };
                if from >= source.bytes.len() && from > 0 {
                    let _ = write!(stream, "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", source.bytes.len());
                    continue;
                }
                let body = if source.wrong_interval { &source.bytes[..source.bytes.len() - from] } else { &source.bytes[from..] };
                let start = if source.wrong_interval { 0 } else { from };
                let head = if from > 0 {
                    format!(
                        "HTTP/1.1 206 Partial Content\r\nETag: {}\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nConnection: close\r\n\r\n",
                        source.etag, body.len(), start, start + body.len() - 1, source.bytes.len()
                    )
                } else {
                    format!(
                        "HTTP/1.1 200 OK\r\nETag: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        source.etag,
                        body.len()
                    )
                };
                stream.write_all(head.as_bytes()).unwrap();
                let _ = stream.write_all(&body[..body.len().min(source.cut_after)]);
            }
        });
        format!("http://{address}/route.zip")
    }

    fn source(bytes: Vec<u8>) -> Arc<Mutex<Source>> {
        Arc::new(Mutex::new(Source { bytes, etag: "\"v1\"".into(), cut_after: usize::MAX, wrong_interval: false, requests: vec![] }))
    }

    fn bytes(seed: u8) -> Vec<u8> {
        (0..200_000u32).map(|i| (i % 251) as u8 ^ seed).collect()
    }

    #[tokio::test]
    async fn resume_protects_the_old_target_and_recovers_after_the_last_byte() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("video");
        let src = source(b"ABCDEFGH".to_vec());
        let url = serve(src.clone());
        let part = with_suffix(&target, ".part");
        let info = serde_json::json!({"url":url, "etag":"\"v1\""});
        std::fs::write(with_suffix(&target, ".part.json"), info.to_string()).unwrap();
        std::fs::write(&target, b"previous").unwrap();
        std::fs::write(&part, b"ABCD").unwrap();
        src.lock().unwrap().wrong_interval = true;
        let client = reqwest::Client::new();
        let cancel = Cancellation::default();
        let run = || fetch(&client, &target, &url, None, &cancel, |_, _| {});
        assert!(run().await.unwrap_err().contains("Content-Range"));
        assert_eq!(std::fs::read(&target).unwrap(), b"previous");
        assert_eq!(std::fs::read(&part).unwrap(), b"ABCD");
        src.lock().unwrap().wrong_interval = false;
        std::fs::write(&part, b"ABCDEFGH").unwrap();
        run().await.unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"ABCDEFGH");
        let src = src.lock().unwrap();
        assert_eq!(src.requests.len(), 3);
        assert_eq!(src.requests[1].0.as_deref(), Some("bytes=8-"));
        assert_eq!(src.requests[2], (None, None));
    }

    #[tokio::test]
    async fn fetches_a_file_and_reports_progress() {
        let dir = tempfile::tempdir().unwrap();
        let src = source(bytes(0));
        let url = serve(src.clone());
        let target = dir.path().join("a/whole.zip");
        let mut last = 0;
        let got = fetch(&reqwest::Client::new(), &target, &url, None, &Cancellation::default(), |r, _| last = r)
            .await
            .unwrap();
        assert_eq!(got, Fetched { size: 200_000, etag: Some("\"v1\"".into()) });
        assert_eq!(last, 200_000);
        assert_eq!(std::fs::read(&target).unwrap(), bytes(0));
        assert!(!with_suffix(&target, ".part").exists());
    }

    #[tokio::test]
    async fn goes_on_where_an_interrupted_download_stopped() {
        let dir = tempfile::tempdir().unwrap();
        let src = source(bytes(0));
        let url = serve(src.clone());
        let target = dir.path().join("resumed.zip");
        src.lock().unwrap().cut_after = 60_000;
        let client = reqwest::Client::new();
        assert!(fetch(&client, &target, &url, None, &Cancellation::default(), |_, _| {}).await.is_err());
        src.lock().unwrap().cut_after = usize::MAX;
        fetch(&client, &target, &url, None, &Cancellation::default(), |_, _| {}).await.unwrap();
        let (range, if_range) = src.lock().unwrap().requests.last().cloned().unwrap();
        assert!(range.unwrap().starts_with("bytes="));
        assert_eq!(if_range.as_deref(), Some("\"v1\""));
        assert_eq!(std::fs::read(&target).unwrap(), bytes(0));
    }

    #[tokio::test]
    async fn starts_over_when_the_source_changed() {
        let dir = tempfile::tempdir().unwrap();
        let src = source(bytes(0));
        let url = serve(src.clone());
        let target = dir.path().join("changed.zip");
        src.lock().unwrap().cut_after = 60_000;
        let client = reqwest::Client::new();
        assert!(fetch(&client, &target, &url, None, &Cancellation::default(), |_, _| {}).await.is_err());
        {
            let mut s = src.lock().unwrap();
            s.cut_after = usize::MAX;
            s.etag = "\"v2\"".into();
            s.bytes = bytes(7);
        }
        fetch(&client, &target, &url, None, &Cancellation::default(), |_, _| {}).await.unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), bytes(7));
    }

    #[tokio::test]
    async fn cancellation_wakes_pending_headers_and_body_and_preserves_the_target() {
        use std::time::Duration;
        for headers in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let target = dir.path().join("old.mp4");
            std::fs::write(&target, b"old").unwrap();
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/file", listener.local_addr().unwrap());
            let (release, stalled) = std::sync::mpsc::channel::<()>();
            let cancel = Arc::new(Cancellation::default());
            let stop = cancel.clone();
            let peer = std::thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                socket.read_exact(&mut [0; 4]).unwrap();
                if headers {
                    socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nx").unwrap();
                } else {
                    stop.cancel();
                }
                let _ = stalled.recv_timeout(Duration::from_secs(5));
            });
            let result = tokio::time::timeout(Duration::from_secs(2),
                fetch(&reqwest::Client::new(), &target, &url, None, &cancel, |_, _| {
                    cancel.cancel();
                })).await;
            drop(release);
            peer.join().unwrap();
            assert!(result.expect("still waiting on HTTP").unwrap_err().ends_with("cancelled"));
            assert_eq!(std::fs::read(&target).unwrap(), b"old");
        }
    }

    #[tokio::test]
    async fn stops_when_cancelled_and_keeps_the_part() {
        let dir = tempfile::tempdir().unwrap();
        let url = serve(source(bytes(0)));
        let target = dir.path().join("cancelled.zip");
        let cancel = Cancellation::default();
        let error = fetch(&reqwest::Client::new(), &target, &url, None, &cancel, |received, size| {
            if Some(received) == size {
                cancel.cancel();
            }
        })
            .await
            .unwrap_err();
        assert!(error.ends_with("cancelled"), "{error}");
        assert!(with_suffix(&target, ".part.json").exists());
        assert!(!target.exists());
    }

    #[tokio::test]
    async fn already_cancelled_makes_no_request_or_new_file() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("cancelled.zip");
        let cancel = Cancellation::default();
        cancel.cancel();
        let error = fetch(&reqwest::Client::new(), &target, "invalid", None, &cancel, |_, _| {}).await.unwrap_err();
        assert!(error.ends_with("cancelled"));
        assert_eq!(dir.path().read_dir().unwrap().count(), 0);
    }
}
