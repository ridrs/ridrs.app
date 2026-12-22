// SPDX-License-Identifier: AGPL-3.0-or-later

//! `video.interpolate` (ADR 0110): one refined stretch of a route's video, computed by the app's own
//! program `ridrs-refine` (helpers/ridrs-refine.swift, beside the app's executable) with Apple's
//! frame rate conversion. The media paths are resolved in the media root; the program runs
//! without a shell, its progress goes to a channel and `video_interpolate_cancel` ends it.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};

use ridrs_media::commands as media;
use ridrs_media::paths::resolve;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, State};

/// The program, beside the app's executable (Tauri's external binary).
const PROGRAM: &str = "ridrs-refine";

/// Revision checks have no caller to cancel them, but must also end with the app.
#[derive(Clone, Eq, PartialEq, Hash)]
enum Job {
    Stretch(String),
    Revision(u32),
}

#[derive(Default)]
struct Running {
    exiting: bool,
    children: HashMap<Job, Arc<Mutex<std::process::Child>>>,
}

#[derive(Default)]
pub struct Interpolations(Mutex<Running>);

impl Interpolations {
    fn run(
        &self,
        id: Option<String>,
        command: &mut Command,
        mut report: impl FnMut(&str),
    ) -> Result<(std::process::ExitStatus, String), String> {
        let mut running = self.0.lock().map_err(|e| e.to_string())?;
        if running.exiting {
            return Err("app is exiting".into());
        }
        let mut child = command
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("ridrs-refine could not start: {e}"))?;
        let key = id.map(Job::Stretch).unwrap_or_else(|| Job::Revision(child.id()));
        let stdout = child.stdout.take().ok_or("No output of ridrs-refine")?;
        let mut stderr = child.stderr.take().ok_or("No error output of ridrs-refine")?;
        let child = Arc::new(Mutex::new(child));
        running.children.insert(key.clone(), child.clone());
        drop(running);

        let errors = std::thread::spawn(move || {
            let mut text = String::new();
            let _ = stderr.read_to_string(&mut text);
            text
        });
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            report(&line);
        }
        let status = crate::child_process::wait_for_exit(&child);
        self.0.lock().map_err(|e| e.to_string())?.children.remove(&key);
        let stderr = errors.join().unwrap_or_default();
        Ok((status?, stderr))
    }

    pub fn end_all(&self) {
        let children: Vec<_> = {
            let mut running = self.0.lock().unwrap_or_else(|e| e.into_inner());
            running.exiting = true;
            running.children.values().cloned().collect()
        };
        for child in children {
            let _ = child.lock().unwrap_or_else(|e| e.into_inner()).kill();
        }
    }
}

/// The stretch as computed: the time of its first frame and of the frame after its last.
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Interpolated {
    pub from: f64,
    pub to: f64,
}

/// A line the program printed: its progress or, last, the stretch it made.
#[derive(Deserialize, Debug, PartialEq)]
#[serde(untagged)]
enum Report {
    Progress { progress: f64 },
    Done { from: f64, to: f64 },
}

fn program() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let path = exe.parent().map(|dir| dir.join(PROGRAM)).ok_or("The app has no folder")?;
    if path.is_file() {
        Ok(path)
    } else {
        Err("This device cannot compute in-between frames: the app lacks ridrs-refine".into())
    }
}

/// The last line of what the program wrote on its error output: why it failed.
fn reason(stderr: &str, code: Option<i32>) -> String {
    stderr
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .map(|line| line.trim().to_string())
        .unwrap_or_else(|| format!("ridrs-refine ended with {}", code.map_or("a signal".into(), |c| c.to_string())))
}

/// Computes one stretch; resolves with its times once the program ended well.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn video_interpolate(
    app: AppHandle,
    state: State<'_, Interpolations>,
    id: String,
    video: String,
    from: f64,
    to: f64,
    factor: u32,
    target: String,
    on_progress: Channel<f64>,
) -> Result<Interpolated, String> {
    // Both stay where they are until the program ends (ADR 0131).
    let (video_held, target_held) = (media::hold(&app, &video)?, media::hold(&app, &target)?);
    let video = resolve(video_held.root(), &video)?;
    let target = resolve(target_held.root(), &target)?;
    if let Some(folder) = target.parent() {
        std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    let mut command = Command::new(program()?);
    command
        .args(["--video".as_ref(), video.as_os_str()])
        .args(["--from", &from.to_string(), "--to", &to.to_string(), "--factor", &factor.to_string()])
        .args(["--out".as_ref(), target.as_os_str()]);
    let mut done = None;
    let (status, stderr) = state.run(Some(id), &mut command, |line| {
        match serde_json::from_str::<Report>(line) {
            Ok(Report::Progress { progress }) => {
                let _ = on_progress.send(progress);
            }
            Ok(Report::Done { from, to }) => done = Some(Interpolated { from, to }),
            Err(_) => {}
        }
    })?;
    match (status, done) {
        (status, Some(done)) if status.success() => Ok(done),
        (status, _) => Err(reason(&stderr, status.code())),
    }
}

/// Whether the program now computes the stretches of `video` that its revision `revision`
/// computed the same (`ridrs-refine --unchanged-since`).
#[tauri::command(async)]
pub fn video_interpolate_unchanged(
    app: AppHandle, state: State<'_, Interpolations>, video: String, revision: u32,
) -> Result<bool, String> {
    let held = media::hold(&app, &video)?;
    let video = resolve(held.root(), &video)?;
    unchanged(&state, &program()?, &video, revision)
}

/// Asks the program whether the stretches of `video` of `revision` would come out the same.
fn unchanged(
    jobs: &Interpolations, program: &std::path::Path, video: &std::path::Path, revision: u32,
) -> Result<bool, String> {
    #[derive(Deserialize)]
    struct Answer {
        unchanged: bool,
    }
    let mut command = Command::new(program);
    command
        .args(["--video".as_ref(), video.as_os_str()])
        .args(["--unchanged-since", &revision.to_string()]);
    let mut last = None;
    let (status, stderr) = jobs.run(None, &mut command, |line| {
        if let Ok(answer) = serde_json::from_str::<Answer>(line) {
            last = Some(answer.unchanged);
        }
    })?;
    match last {
        Some(answer) if status.success() => Ok(answer),
        _ => Err(reason(&stderr, status.code())),
    }
}

/// Ends the program of the caller's id, if it runs.
#[tauri::command]
pub fn video_interpolate_cancel(state: State<'_, Interpolations>, id: String) -> Result<(), String> {
    let child = state.0.lock().map_err(|e| e.to_string())?.children.get(&Job::Stretch(id)).cloned();
    if let Some(child) = child {
        let _ = child.lock().map_err(|e| e.to_string())?.kill();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_exit_ends_stretches_and_revision_checks() {
        let jobs = Arc::new(Interpolations::default());
        let workers = [Some("job".into()), None].map(|id| {
            let jobs = jobs.clone();
            std::thread::spawn(move || {
                jobs.run(id, Command::new("sh").args(["-c", "exec 1>&- 2>&-; exec sleep 3"]), |_| {})
            })
        });
        let until = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while jobs.0.lock().unwrap().children.len() < 2 {
            assert!(std::time::Instant::now() < until);
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        jobs.end_all();
        for worker in workers {
            assert!(!worker.join().unwrap().unwrap().0.success());
        }
        assert!(jobs.0.lock().unwrap().children.is_empty());
        assert!(jobs.run(None, &mut Command::new("true"), |_| {}).is_err());
    }

    #[test]
    fn reads_the_progress_and_the_stretch_from_the_program_lines() {
        assert_eq!(serde_json::from_str::<Report>(r#"{"progress":0.42}"#).unwrap(), Report::Progress { progress: 0.42 });
        assert_eq!(
            serde_json::from_str::<Report>(r#"{"from":600.0,"to":610.0,"frames":1200}"#).unwrap(),
            Report::Done { from: 600.0, to: 610.0 }
        );
    }

    #[test]
    fn the_reason_is_the_last_line_of_the_error_output() {
        assert_eq!(reason("warning\nThe video has no video track\n\n", Some(1)), "The video has no video track");
        assert_eq!(reason("", Some(3)), "ridrs-refine ended with 3");
        assert_eq!(reason("", None), "ridrs-refine ended with a signal");
    }

    /// The boxes in `data[from..to]`: type, payload start, end.
    fn boxes(data: &[u8], from: usize, to: usize) -> Vec<([u8; 4], usize, usize)> {
        let mut found = Vec::new();
        let mut at = from;
        while at + 8 <= to {
            let size = u32::from_be_bytes(data[at..at + 4].try_into().unwrap()) as usize;
            let kind: [u8; 4] = data[at + 4..at + 8].try_into().unwrap();
            let (header, size) = match size {
                1 => (16, u64::from_be_bytes(data[at + 8..at + 16].try_into().unwrap()) as usize),
                0 => (8, to - at),
                size => (8, size),
            };
            found.push((kind, at + header, at + size));
            at += size;
        }
        found
    }

    /// Moves the `k`th fragment of a fragmented MP4 `k · gap` s later on its timeline (`tfdt`), as
    /// the 1 ms that a 6.005 s fragment of YouTube's VP9 lacks on its 6.006 s, made larger.
    fn spread_fragments(data: &mut [u8], gap: f64) {
        let top = boxes(data, 0, data.len());
        let moov = top.iter().find(|b| &b.0 == b"moov").unwrap();
        let mdhd = [b"trak", b"mdia", b"mdhd"].iter().fold((moov.1, moov.2), |(from, to), kind| {
            let child = boxes(data, from, to).into_iter().find(|b| &b.0 == *kind).unwrap();
            (child.1, child.2)
        });
        let timescale_at = mdhd.0 + if data[mdhd.0] == 1 { 20 } else { 12 };
        let timescale = u32::from_be_bytes(data[timescale_at..timescale_at + 4].try_into().unwrap());
        let moofs: Vec<_> = top.iter().filter(|b| &b.0 == b"moof").map(|b| (b.1, b.2)).collect();
        for (k, (from, to)) in moofs.into_iter().enumerate() {
            for traf in boxes(data, from, to).into_iter().filter(|b| &b.0 == b"traf") {
                for tfdt in boxes(data, traf.1, traf.2).into_iter().filter(|b| &b.0 == b"tfdt") {
                    let shift = (k as f64 * gap * timescale as f64).round() as u64;
                    let at = tfdt.1 + 4;
                    if data[tfdt.1] == 1 {
                        let time = u64::from_be_bytes(data[at..at + 8].try_into().unwrap()) + shift;
                        data[at..at + 8].copy_from_slice(&time.to_be_bytes());
                    } else {
                        let time = u32::from_be_bytes(data[at..at + 4].try_into().unwrap()) + shift as u32;
                        data[at..at + 4].copy_from_slice(&time.to_be_bytes());
                    }
                }
            }
        }
    }

    /// Real ffmpeg and frame rate conversion (skipped without them): the stretch's times are those
    /// of the container's timeline, which a fragmented MP4 gives by each fragment's `tfdt`, as the
    /// frame player reads it, not the sum of the sample durations before it, as AVFoundation does.
    #[cfg(target_os = "macos")]
    #[test]
    fn the_stretch_has_the_times_of_the_fragments() {
        let program = env!("RIDRS_REFINE_PROGRAM");
        let folder = std::env::temp_dir().join(format!("ridrs-refine-tfdt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        // Without B-frames: every sample is shown at its decode time, the first at 0.
        for (name, codec) in [("h264", ["-c:v", "libx264", "-bf", "0"]), ("vp9", ["-c:v", "libvpx-vp9", "-row-mt", "1"])] {
            let video = folder.join(format!("{name}.mp4"));
            let made = Command::new("ffmpeg")
                .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-t", "5"])
                .args(codec)
                .args(["-g", "30", "-movflags", "frag_keyframe+empty_moov+default_base_moof"])
                .arg(&video)
                .status()
                .is_ok_and(|status| status.success());
            if !made {
                eprintln!("skipped: ffmpeg cannot make the {name} video");
                continue;
            }
            // As made, its fragments follow each other: AVFoundation's times are the container's.
            assert_eq!(unchanged(&Interpolations::default(), program.as_ref(), &video, 1), Ok(true), "{name}");
            // Fragments of 1 s at 0, 1.5, 3, 4.5 and 6 s: 1 to 1.5 s, 2.5 to 3 s, … have no frames.
            let mut bytes = std::fs::read(&video).unwrap();
            spread_fragments(&mut bytes, 0.5);
            std::fs::write(&video, bytes).unwrap();
            // Stretches of revision 1 had AVFoundation's times; those of revision 2 have these.
            assert_eq!(unchanged(&Interpolations::default(), program.as_ref(), &video, 1), Ok(false), "{name}");
            assert_eq!(unchanged(&Interpolations::default(), program.as_ref(), &video, 2), Ok(true), "{name}");
            let out = folder.join(format!("{name}-refined.mp4"));
            let run = Command::new(program)
                .args(["--video".as_ref(), video.as_os_str()])
                .args(["--from", "2.6", "--to", "3.5", "--factor", "2", "--out"])
                .arg(&out)
                .output()
                .unwrap();
            let stderr = String::from_utf8_lossy(&run.stderr);
            if stderr.contains("cannot compute in-between frames") {
                eprintln!("skipped: {}", stderr.trim());
                return;
            }
            assert!(run.status.success(), "{name}: {stderr}");
            let done = String::from_utf8_lossy(&run.stdout).lines().rev().find_map(|line| serde_json::from_str::<Report>(line).ok());
            let Some(Report::Done { from, to }) = done else { panic!("{name}: no stretch") };
            // The first frame at or after 2.6 s is the third fragment's first, at 3 s.
            assert!((from - 3.0).abs() < 0.002 && (to - 3.5).abs() < 0.002, "{name}: from {from}, to {to}");
        }
        let _ = std::fs::remove_dir_all(&folder);
    }
}
