//! The ridrs Scenic round trip (docs/FEATURE_atlas.md): read a job file (`<id>.v2g.json`), download the atlas route as the
//! project's route hint, write the result file (`<id>.scenic.json`). The job and the payload are built and checked in the frontend
//! (src/atlas.ts); this module only moves bytes, with limits.
use crate::ctx::Ctx;
use serde_json::{json, Value};
use std::io::Read;
use std::path::Path;
use std::time::Duration;

const UA: &str = "video2gpx/0.1 (desktop beta; open-source tool)";
const MAX_JOB: u64 = 1_000_000;
const MAX_HINT: u64 = 30_000_000;
const MAX_RESULT: usize = 8_000_000;

/// Both passes use the same sidecar. The archive is produced only for the reviewed revision.
pub fn continuous(ctx: &Ctx, project: &str, request: Value, dest: Option<String>) -> Result<Value, String> {
    use std::io::Write;
    use std::process::Stdio;
    let app = crate::projects::load(ctx, project)?;
    let out = ctx.project_dir(project)?.join("out");
    let s = crate::settings::load(ctx);
    let mut command = crate::pipeline::pipeline_cmd(ctx, &s);
    command.arg("continuous").arg("--out").arg(&out).arg("--dem-dir").arg(ctx.dem_dir());
    if let Some(path) = dest {
        if !path.to_lowercase().ends_with(".zip") || !Path::new(&path).is_absolute() {
            return Err("Bitte eine ZIP-Datei auswählen.".into());
        }
        if !request["video_id"].is_string() || request["video_id"] != app["atlas"]["video_id"] {
            return Err("Der Scenic-Auftrag hat sich geändert.".into());
        }
        command.arg("--dest").arg(path);
    }
    let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("Pipeline nicht startbar: {e}"))?;
    let sent = child.stdin.take().ok_or("Keine Eingabe")?.write_all(request.to_string().as_bytes());
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    for line in String::from_utf8_lossy(&output.stdout).lines().rev() {
        if let Ok(value) = serde_json::from_str::<Value>(line) {
            if value["type"] == "result" && output.status.success() && sent.is_ok() {
                return Ok(value);
            }
            if value["level"] == "error" {
                return Err(value["message"].as_str().unwrap_or("Export fehlgeschlagen").into());
            }
        }
    }
    Err(format!("Video2GPX-Pipeline prüfen: {}", String::from_utf8_lossy(&output.stderr).lines().last().unwrap_or("keine Antwort")))
}

/// The review needs frames of the original, not the low-resolution playback proxy.
/// showinfo reports the actual presentation time of the frame returned by the seek.
pub fn road_frame(ctx: &Ctx, project: &str, t: f64) -> Result<Value, String> {
    let app = crate::projects::load(ctx, project)?;
    let path = app["video"].as_str().ok_or("Kein Video")?;
    if !t.is_finite() || t < 0. || !Path::new(path).is_file() {
        return Err("Videodatei oder Zeit ungültig.".into());
    }
    let ff = crate::settings::ffmpeg(&crate::settings::load(ctx)).ok_or("ffmpeg fehlt")?;
    let o = std::process::Command::new(ff)
        .args(["-nostdin", "-hide_banner", "-copyts", "-start_at_zero", "-ss", &format!("{t:.6}"), "-i", path,
               "-an", "-frames:v", "1", "-vf", "scale=640:-2,settb=1/1000000,showinfo",
               "-fps_mode", "passthrough", "-f", "image2pipe", "-vcodec", "mjpeg", "-"])
        .output().map_err(|e| e.to_string())?;
    let pts = String::from_utf8_lossy(&o.stderr).lines().filter(|l| l.contains("showinfo"))
        .find_map(|l| l.split_once(" pts:")?.1.split_whitespace().next()?.parse::<i64>().ok());
    if !o.status.success() || !o.stdout.starts_with(&[0xff, 0xd8]) {
        return Err("Originalbild nicht lesbar.".into());
    }
    Ok(json!({"t": pts.ok_or("Zeitstempel fehlt")? as f64 / 1e6, "jpeg":o.stdout}))
}

/// The text of a job file; only `*.v2g.json`, at most 1 MB.
pub fn job_read(path: &str) -> Result<String, String> {
    if !path.to_lowercase().ends_with(".v2g.json") {
        return Err("Nur Job-Dateien von ridrs Scenic (.v2g.json) lassen sich so öffnen.".into());
    }
    let meta = std::fs::metadata(path).map_err(|e| format!("Job-Datei nicht lesbar: {e}"))?;
    if meta.len() > MAX_JOB {
        return Err("Die Job-Datei ist zu groß (über 1 MB).".into());
    }
    std::fs::read_to_string(path).map_err(|e| format!("Job-Datei nicht lesbar: {e}"))
}

/// A file name for the hint folder: letters, digits, `-`, `_`, `.`; must end in `.gpx`.
fn hint_name(name: &str) -> Result<String, String> {
    let ok = !name.is_empty() && name.len() <= 80 && name.ends_with(".gpx") && !name.starts_with('.') && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if ok { Ok(name.to_string()) } else { Err("Ungültiger Name des Routenhinweises".into()) }
}

/// Only plain http(s) URLs without spaces or control characters (the job comes from a file).
fn check_url(url: &str) -> Result<(), String> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) || url.chars().any(|c| c.is_whitespace() || c.is_control()) || url.len() > 2000 {
        return Err("Die Routenadresse der Job-Datei ist keine http(s)-Adresse.".into());
    }
    Ok(())
}

/// Checks a downloaded hint: text, at most 30 MB, a GPX document.
fn check_gpx(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() as u64 > MAX_HINT {
        return Err("Die Route ist zu groß für einen Routenhinweis (über 30 MB).".into());
    }
    let text = String::from_utf8(bytes.to_vec()).map_err(|_| "Die Route ist keine Textdatei (GPX).".to_string())?;
    if !text.contains("<gpx") {
        return Err("Die Antwort von ridrs Scenic ist keine GPX-Datei.".into());
    }
    Ok(text)
}

/// Downloads the atlas route (job `route_gpx`) into the project's hint folder, replacing a previous hint, as `hint_import` does for a local file.
pub fn hint_download(ctx: &Ctx, project: &str, url: &str, name: &str) -> Result<Value, String> {
    check_url(url)?;
    let name = hint_name(name)?;
    let dir = ctx.project_dir(project)?.join("hint");
    let resp = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(60))
        .user_agent(UA)
        .build()
        .get(url)
        .call()
        .map_err(|e| format!("Route nicht geladen ({url}): {e}"))?;
    let mut buf = Vec::new();
    resp.into_reader().take(MAX_HINT + 1).read_to_end(&mut buf).map_err(|e| format!("Route nicht geladen: {e}"))?;
    let text = check_gpx(&buf)?;
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dst = dir.join(&name);
    std::fs::write(&dst, &text).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))?;
    Ok(json!({"name": name, "path": dst, "text": text}))
}

/// Writes the result file chosen in the save dialog: `*.scenic.json`, a JSON object, at most 8 MB.
pub fn result_write(dest: &str, text: &str) -> Result<Value, String> {
    if !dest.to_lowercase().ends_with(".scenic.json") {
        return Err("Die Datei für ridrs Scenic muss auf .scenic.json enden.".into());
    }
    if text.len() > MAX_RESULT {
        return Err("Das Ergebnis ist zu groß für ridrs Scenic (über 8 MB).".into());
    }
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Object(_)) => {}
        _ => return Err("Das Ergebnis ist kein JSON-Objekt.".into()),
    }
    if let Some(parent) = Path::new(dest).parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err("Der Zielordner existiert nicht.".into());
        }
    }
    std::fs::write(dest, text).map_err(|e| format!("Speichern fehlgeschlagen: {e}"))?;
    Ok(json!({"path": dest, "bytes": text.len()}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_files_only() {
        assert!(job_read("/tmp/x.json").unwrap_err().contains(".v2g.json"));
        assert!(job_read("/nonexistent/x.v2g.json").unwrap_err().contains("nicht lesbar"));
    }

    #[test]
    fn hint_names_and_urls_are_checked() {
        assert_eq!(hint_name("V2Gexample1.gpx").unwrap(), "V2Gexample1.gpx");
        for bad in ["../x.gpx", "a/b.gpx", "x.kml", ".gpx", ""] {
            assert!(hint_name(bad).is_err(), "{bad}");
        }
        assert!(check_url("https://atlas.example.org/gpx/x.gpx").is_ok());
        for bad in ["file:///etc/passwd", "ftp://x", "https://a b", "-https://x"] {
            assert!(check_url(bad).is_err(), "{bad}");
        }
        assert!(check_gpx(b"<?xml version=\"1.0\"?><gpx></gpx>").is_ok());
        assert!(check_gpx(b"<html></html>").is_err());
        assert!(check_gpx(&[0xff, 0xfe]).is_err());
    }

    #[test]
    fn result_is_a_json_object_with_the_right_name() {
        let dir = std::env::temp_dir().join(format!("v2g-atlas-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ok = dir.join("V2Gexample1.scenic.json");
        assert_eq!(result_write(ok.to_str().unwrap(), "{\"video_id\":\"x\"}").unwrap()["bytes"], 16);
        let dense = format!("{{\"data\":\"{}\"}}", "x".repeat(3_000_000));
        assert_eq!(result_write(ok.to_str().unwrap(), &dense).unwrap()["bytes"], dense.len());
        assert!(result_write(ok.to_str().unwrap(), &" ".repeat(MAX_RESULT + 1)).unwrap_err().contains("8 MB"));
        assert!(result_write(dir.join("x.json").to_str().unwrap(), "{}").is_err());
        assert!(result_write(ok.to_str().unwrap(), "[1]").is_err());
        assert!(result_write(dir.join("missing/x.scenic.json").to_str().unwrap(), "{}").is_err());
        let _ = std::fs::remove_dir_all(dir);
    }
}
