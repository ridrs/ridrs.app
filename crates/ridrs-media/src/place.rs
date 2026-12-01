// SPDX-License-Identifier: AGPL-3.0-or-later

//! Where the media lies (ADR 0131): `videos` and `music` in the app's own folder or in one the
//! rider chose, everything else (installed plugins: code) always in the app's own.
//!
//! A new place gets all media, one unit at a time. A unit is what belongs together below
//! `videos/<source>/` or `music/<collection>/`: the entries whose names agree up to the first dot,
//! such as a route's folder and its download `<route>.zip.part`. A unit still to be moved is used
//! in the place before, any other in the place. Its move:
//!
//! 1. Its files are copied to `.moving` in the new place and flushed, while it stays in use.
//! 2. Once nothing uses it and it is as it was copied, the copies are renamed into place and the
//!    unit is used there. No one sees a unit half moved.
//! 3. Only then is it deleted in the place before.
//!
//! Steps 2 and 3 are noted in the state file before they begin, so that after a crash the one is
//! undone and the other completed. Nothing in the new place is ever replaced.

use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::flush::flush;
use crate::paths::resolve;

/// The top folders of the media storage that lie in the chosen place.
const AREAS: [&str; 2] = ["videos", "music"];
/// The folder made in the one the rider chose: their own files never mix with the media.
const FOLDER: &str = "ridrs-media";
/// Says that a folder is a media place, and which: an empty mount point has none.
const MARKER: &str = ".ridrs-media.json";
/// The copies of units on their way.
const STAGING: &str = ".moving";

const WAIT: Duration = Duration::from_millis(200);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum Home {
    /// The app's own folder.
    Device,
    /// A folder the rider chose; `id` is its marker's.
    Folder { path: PathBuf, id: String },
}

/// What a crash would leave half done, by its unit.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Step {
    /// Its copies are being renamed into the place: undone after a crash.
    Placing(String),
    /// It is used in the place and being deleted in the one before: completed after a crash.
    Leaving(String),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Saved {
    home: Home,
    /// The place before, while units may be left there.
    from: Option<Home>,
    /// The rider cancelled the move: it goes on only when they say so.
    stopped: bool,
    step: Option<Step>,
}

#[derive(Serialize, Deserialize)]
struct Marker {
    id: String,
}

struct Inner {
    saved: Saved,
    /// The units left in the place before; `None` until that place could be read.
    pending: Option<BTreeSet<String>>,
    /// How many operations use each unit now.
    using: HashMap<String, usize>,
    moving: bool,
}

/// The place as the app shows it.
#[derive(Debug, PartialEq, Serialize)]
pub struct Place {
    path: String,
    external: bool,
    connected: bool,
    rest: Option<&'static str>,
}

pub struct Places {
    device: PathBuf,
    state: PathBuf,
    inner: Mutex<Option<Inner>>,
    /// A unit is no longer used.
    released: Condvar,
    paused: AtomicBool,
    cancelled: AtomicBool,
}

/// The root a media path lies below now. While it is held, its unit stays where it is.
pub struct Held {
    root: PathBuf,
    unit: Option<String>,
    places: Arc<Places>,
}

impl Held {
    pub fn root(&self) -> &Path {
        &self.root
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        let Some(unit) = &self.unit else { return };
        let mut inner = self.places.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(inner) = inner.as_mut() {
            if let Some(count) = inner.using.get_mut(unit) {
                *count -= 1;
                if *count == 0 {
                    inner.using.remove(unit);
                }
            }
        }
        self.places.released.notify_all();
    }
}

/// How a unit's switch to the new place ended.
#[derive(Debug, PartialEq)]
enum Switch {
    Done,
    /// Something uses it.
    Busy,
    /// It changed since it was copied.
    Changed,
}

/// A unit's files as copied: their size and time, by their path below the root.
type Files = BTreeMap<String, (u64, Option<SystemTime>)>;

fn at(path: &Path) -> impl Fn(io::Error) -> String + '_ {
    move |e| format!("{}: {e}", path.display())
}

/// What a name has in common with the others of its unit.
fn stem(name: &str) -> &str {
    name.split('.').next().unwrap_or(name)
}

fn in_area(path: &str) -> bool {
    path.split('/').next().is_some_and(|area| AREAS.contains(&area))
}

/// The unit of a media path, such as `videos/video-source-local/my-route`.
fn unit_of(path: &str) -> Option<String> {
    let mut segments = path.split('/');
    let (area, owner, name) = (segments.next()?, segments.next()?, segments.next()?);
    let stem = stem(name);
    (AREAS.contains(&area) && !stem.is_empty()).then(|| format!("{area}/{owner}/{stem}"))
}

/// The entries of a folder by their names, hidden ones left out; none of a missing folder.
/// Any other failure is one: a folder that cannot be read is not an empty one.
fn list(dir: &Path) -> Result<Vec<String>, String> {
    let entries = match fs::read_dir(dir) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries.map_err(at(dir))?,
    };
    let mut names = Vec::new();
    for entry in entries {
        let name = entry.map_err(at(dir))?.file_name();
        let name = name.to_str().ok_or_else(|| format!("{}: a name is not UTF-8", dir.display()))?;
        if !name.starts_with('.') {
            names.push(name.to_owned());
        }
    }
    Ok(names)
}

/// Every unit below `root`.
fn scan(root: &Path) -> Result<BTreeSet<String>, String> {
    let mut units = BTreeSet::new();
    for area in AREAS {
        for owner in list(&root.join(area))? {
            let dir = root.join(area).join(&owner);
            if !dir.is_dir() {
                continue;
            }
            units.extend(list(&dir)?.iter().map(|name| format!("{area}/{owner}/{}", stem(name))));
        }
    }
    Ok(units)
}

/// The entries of `unit` below `root`, as paths below it.
fn entries_of(root: &Path, unit: &str) -> Result<Vec<String>, String> {
    let (folder, wanted) = unit.rsplit_once('/').ok_or("no unit")?;
    Ok(list(&root.join(folder))?
        .into_iter()
        .filter(|name| stem(name) == wanted)
        .map(|name| format!("{folder}/{name}"))
        .collect())
}

/// Every file of `unit` below `root`, hidden ones in its folders too (but `._*`), and its folders.
fn files_of(root: &Path, unit: &str) -> Result<(Files, Vec<String>), String> {
    let mut files = Files::new();
    let mut folders = Vec::new();
    let mut open = entries_of(root, unit)?;
    while let Some(path) = open.pop() {
        let file = root.join(&path);
        let kind = fs::symlink_metadata(&file).map_err(at(&file))?;
        if kind.is_dir() {
            for entry in fs::read_dir(&file).map_err(at(&file))? {
                let name = entry.map_err(at(&file))?.file_name();
                let name = name.to_str().ok_or_else(|| format!("{}: a name is not UTF-8", file.display()))?;
                // What macOS itself keeps beside the files of a drive without its attributes, such
                // as exFAT: it comes and goes with them.
                if !name.starts_with("._") {
                    open.push(format!("{path}/{name}"));
                }
            }
            folders.push(path);
        } else if kind.is_file() {
            files.insert(path, (kind.len(), kind.modified().ok()));
        } else {
            return Err(format!("{}: only files and folders can be moved, no links", file.display()));
        }
    }
    folders.sort();
    Ok((files, folders))
}

/// A file or a folder with everything in it; a missing one is fine.
fn delete(path: &Path) -> Result<(), String> {
    // Something in a folder may go by itself meanwhile (`._*` on exFAT): only a path that is gone
    // is deleted.
    for _ in 0..8 {
        let result = match fs::symlink_metadata(path) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(e) => Err(e),
            Ok(kind) if kind.is_dir() => fs::remove_dir_all(path),
            Ok(_) => fs::remove_file(path),
        };
        match result {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(at(path)(e)),
            _ => {}
        }
    }
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        _ => Err(format!("{}: could not be deleted", path.display())),
    }
}

fn delete_unit(root: &Path, unit: &str) -> Result<(), String> {
    entries_of(root, unit)?.iter().try_for_each(|entry| delete(&root.join(entry)))
}

#[cfg(unix)]
fn one_volume(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    matches!((fs::metadata(a), fs::metadata(b)), (Ok(a), Ok(b)) if a.dev() == b.dev())
}

#[cfg(not(unix))]
fn one_volume(_: &Path, _: &Path) -> bool {
    false
}

/// Writes a small file so that it is the old one or the new one after a crash.
fn replace(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let part = path.with_extension("json.part");
    let written = File::create(&part)
        .and_then(|mut file| file.write_all(bytes).and_then(|()| flush(&file)))
        .and_then(|()| fs::rename(&part, path));
    if written.is_err() {
        let _ = fs::remove_file(&part);
    }
    written.map_err(at(path))
}

fn marker(folder: &Path) -> Option<String> {
    let marker: Marker = serde_json::from_slice(&fs::read(folder.join(MARKER)).ok()?).ok()?;
    Some(marker.id)
}

impl Inner {
    fn uses(&self, unit: &str) -> bool {
        self.using.contains_key(unit)
    }
}

impl Places {
    /// The place of the media whose own folder in the app is `device`, kept in the file `state`.
    pub fn new(device: PathBuf, state: PathBuf) -> Self {
        Self {
            device,
            state,
            inner: Mutex::new(None),
            released: Condvar::new(),
            paused: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
        }
    }

    /// The app's own folder: where `MediaFiles.location` is, wherever the media lies.
    pub fn device(&self) -> &Path {
        &self.device
    }

    fn root_of<'a>(&'a self, home: &'a Home) -> &'a Path {
        match home {
            Home::Device => &self.device,
            Home::Folder { path, .. } => path,
        }
    }

    fn connected(&self, home: &Home) -> bool {
        match home {
            Home::Device => true,
            Home::Folder { path, id } => marker(path).as_ref() == Some(id),
        }
    }

    /// The root of `home`, or an error while it is not connected. Nothing is created there
    /// otherwise: a missing drive's path would be a folder on this device.
    fn reach(&self, home: &Home) -> Result<PathBuf, String> {
        let root = self.root_of(home);
        if self.connected(home) {
            Ok(root.to_path_buf())
        } else {
            Err(format!("The media folder {} is not connected", root.display()))
        }
    }

    fn save(&self, inner: &mut Inner, saved: Saved) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(&saved).map_err(|e| e.to_string())?;
        if let Some(folder) = self.state.parent() {
            fs::create_dir_all(folder).map_err(at(folder))?;
        }
        replace(&self.state, &bytes)?;
        inner.saved = saved;
        Ok(())
    }

    /// The state, read on first use. One that cannot be read fails everything below `AREAS`:
    /// with another place assumed, media would seem gone and new media would land apart.
    fn lock(&self) -> Result<MutexGuard<'_, Option<Inner>>, String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if guard.is_none() {
            let saved = match fs::read(&self.state) {
                Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| format!("{}: {e}", self.state.display()))?,
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    Saved { home: Home::Device, from: None, stopped: false, step: None }
                }
                Err(e) => return Err(at(&self.state)(e)),
            };
            *guard = Some(Inner { saved, pending: None, using: HashMap::new(), moving: false });
        }
        let inner = guard.as_mut().expect("read above");
        // A step a crash left half done is settled as soon as its place can be reached.
        if !inner.moving {
            let _ = self.settle(inner);
        }
        self.find_pending(inner)?;
        Ok(guard)
    }

    /// Undoes or completes the step a crash or a failure left half done.
    fn settle(&self, inner: &mut Inner) -> Result<(), String> {
        let Some(step) = inner.saved.step.clone() else { return Ok(()) };
        match &step {
            Step::Placing(unit) => delete_unit(&self.reach(&inner.saved.home)?, unit)?,
            Step::Leaving(unit) => {
                if let Some(from) = &inner.saved.from {
                    delete_unit(&self.reach(from)?, unit)?;
                }
            }
        }
        self.save(inner, Saved { step: None, ..inner.saved.clone() })
    }

    /// Finds the units left in the place before, once it can be reached.
    fn find_pending(&self, inner: &mut Inner) -> Result<(), String> {
        let Some(from) = &inner.saved.from else { return Ok(()) };
        if inner.pending.is_some() || !self.connected(from) {
            return Ok(());
        }
        let mut pending = scan(self.root_of(from))?;
        if let Some(Step::Leaving(unit)) = &inner.saved.step {
            pending.remove(unit);
        }
        inner.pending = Some(pending);
        Ok(())
    }

    /// Where the unit lies now.
    fn find(&self, inner: &Inner, unit: &str) -> Result<PathBuf, String> {
        let home = &inner.saved.home;
        let Some(from) = &inner.saved.from else { return self.reach(home) };
        match &inner.pending {
            Some(pending) if pending.contains(unit) => self.reach(from),
            Some(_) => self.reach(home),
            // The place before is not connected, and what is left there is unknown: only what is
            // in the new place for sure can be used.
            None => {
                let root = self.reach(home)?;
                let placing = inner.saved.step == Some(Step::Placing(unit.to_owned()));
                if placing || entries_of(&root, unit)?.is_empty() {
                    return self.reach(from);
                }
                Ok(root)
            }
        }
    }

    fn take(self: &Arc<Self>, inner: &mut Inner, root: PathBuf, unit: String) -> Held {
        *inner.using.entry(unit.clone()).or_insert(0) += 1;
        Held { root, unit: Some(unit), places: self.clone() }
    }

    /// The root `path` lies below now, held there until the answer is dropped.
    pub fn hold(self: &Arc<Self>, path: &str) -> Result<Held, String> {
        resolve(&self.device, path)?;
        if !in_area(path) {
            return Ok(Held { root: self.device.clone(), unit: None, places: self.clone() });
        }
        let mut guard = self.lock()?;
        let inner = guard.as_mut().expect("locked");
        match unit_of(path) {
            Some(unit) => {
                let root = self.find(inner, &unit)?;
                Ok(self.take(inner, root, unit))
            }
            None => Ok(Held { root: self.reach(&inner.saved.home)?, unit: None, places: self.clone() }),
        }
    }

    /// Both roots of a move within the media, which are one: a unit that does not exist yet comes
    /// to be where the one moved to it lies, and is moved on with the rest.
    pub fn hold_both(self: &Arc<Self>, from: &str, to: &str) -> Result<(Held, Held), String> {
        let source = self.hold(from)?;
        let target = self.hold(to)?;
        if source.root == target.root {
            return Ok((source, target));
        }
        let apart = || format!("{from} and {to} lie in different places");
        let unit = target.unit.clone().ok_or_else(apart)?;
        let in_rest = source.unit.clone().ok_or_else(apart)?;
        {
            let mut guard = self.lock()?;
            let inner = guard.as_mut().expect("locked");
            let alone = inner.using.get(&unit) == Some(&1);
            let pending = inner.pending.as_mut().ok_or_else(apart)?;
            if !alone || !pending.contains(&in_rest) || !entries_of(&target.root, &unit)?.is_empty() {
                return Err(apart());
            }
            pending.insert(unit);
        }
        drop(target);
        let target = self.hold(to)?;
        Ok((source, target))
    }

    /// The roots a folder above the units, such as `videos/video-source-local`, is spread over.
    pub fn spread(&self, folder: &str) -> Result<Vec<PathBuf>, String> {
        resolve(&self.device, folder)?;
        if !in_area(folder) {
            return Ok(vec![self.device.clone()]);
        }
        let guard = self.lock()?;
        let saved = &guard.as_ref().expect("locked").saved;
        let mut roots = vec![self.reach(&saved.home)?];
        if let Some(from) = &saved.from {
            roots.push(self.reach(from)?);
        }
        Ok(roots)
    }

    /// Whether `path` names a unit or something in one, which lies in one place.
    pub fn in_one_place(path: &str) -> bool {
        unit_of(path).is_some() || !in_area(path)
    }

    /// The arguments of a program with each path of the app's own media folder, as
    /// `MediaFiles.location` makes them, turned into where that media lies now. The media stays
    /// there while the program runs: until the second answer is dropped.
    pub fn hold_arguments(self: &Arc<Self>, args: Vec<String>) -> Result<(Vec<String>, Vec<Held>), String> {
        let prefix = format!("{}/", self.device.display());
        let mut held = Vec::new();
        let mut placed = Vec::new();
        for arg in args {
            match arg.strip_prefix(&prefix).filter(|path| resolve(&self.device, path).is_ok()) {
                Some(path) => {
                    let place = self.hold(path)?;
                    placed.push(format!("{}/{path}", place.root.display()));
                    held.push(place);
                }
                None => placed.push(arg),
            }
        }
        Ok((placed, held))
    }

    pub fn read(&self) -> Result<Place, String> {
        let guard = self.lock()?;
        let saved = &guard.as_ref().expect("locked").saved;
        Ok(Place {
            path: self.root_of(&saved.home).to_string_lossy().into_owned(),
            external: saved.home != Home::Device,
            connected: self.connected(&saved.home),
            rest: saved.from.as_ref().map(|_| if saved.stopped { "stopped" } else { "waiting" }),
        })
    }

    /// Makes `ridrs-media` in the folder the rider chose the place, or the chosen folder itself
    /// where it has that name or is such a place already. Moves nothing yet.
    pub fn choose(&self, chosen: &Path) -> Result<(), String> {
        let chosen = fs::canonicalize(chosen).map_err(at(chosen))?;
        fs::create_dir_all(&self.device).map_err(at(&self.device))?;
        let own = fs::canonicalize(&self.device).map_err(at(&self.device))?;
        let named = chosen.file_name().is_some_and(|name| name == FOLDER);
        let path = if named || marker(&chosen).is_some() { chosen } else { chosen.join(FOLDER) };
        // A program takes its output's path as a pattern, where a percent sign means something.
        if path.to_str().is_none_or(|path| path.contains('%')) {
            return Err("The path of the folder has characters ridrs cannot use, such as %".into());
        }
        let nested = path.ancestors().skip(1).any(|folder| marker(folder).is_some());
        if nested || path.starts_with(&own) || own.starts_with(&path) {
            return Err("This folder belongs to ridrs: choose another one".into());
        }
        fs::create_dir_all(&path).map_err(at(&path))?;
        let id = match marker(&path) {
            Some(id) => id,
            None if path.join(MARKER).exists() => return Err(format!("{}: unreadable", path.join(MARKER).display())),
            None => {
                let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?;
                let id = format!("{:x}-{:x}", now.as_nanos(), std::process::id());
                let bytes = serde_json::to_vec(&Marker { id: id.clone() }).map_err(|e| e.to_string())?;
                replace(&path.join(MARKER), &bytes)?;
                id
            }
        };
        self.set(Home::Folder { path, id })
    }

    /// Makes the app's own folder the place. Moves nothing yet.
    pub fn use_device(&self) -> Result<(), String> {
        self.set(Home::Device)
    }

    fn set(&self, next: Home) -> Result<(), String> {
        let mut guard = self.lock()?;
        let inner = guard.as_mut().expect("locked");
        if inner.moving {
            return Err("The media is being moved".into());
        }
        let mut saved = inner.saved.clone();
        if saved.home == next {
            return Ok(());
        }
        // The same folder under another path, such as a renamed drive: found again, nothing moves.
        let same = |known: &Home| match (known, &next) {
            (Home::Folder { id, path }, Home::Folder { id: next_id, path: next_path }) => {
                id == next_id && path != next_path
            }
            _ => false,
        };
        let known = if same(&saved.home) {
            Some(&mut saved.home)
        } else {
            saved.from.as_mut().filter(|from| same(from))
        };
        if let Some(known) = known {
            if self.connected(known) {
                return Err(format!("This is a copy of {}", self.root_of(known).display()));
            }
            *known = next;
            self.save(inner, saved)?;
            inner.pending = None;
            let _ = self.settle(inner);
            return self.find_pending(inner);
        }
        let back = saved.from.as_ref() == Some(&next);
        if !self.connected(&saved.home) && saved.from.is_none() {
            // Nothing can be moved from a drive that is gone; its media stays there, and
            // choosing its folder again brings it back.
            self.reach(&next)?;
            return self.save(inner, Saved { home: next, from: None, stopped: false, step: None });
        }
        if saved.from.is_some() && !back {
            return Err("Some media still lies in the place before: move the rest first".into());
        }
        self.settle(inner)?;
        let (here, there) = (self.reach(&inner.saved.home)?, self.reach(&next)?);
        let pending = scan(&here)?;
        if let Some(unit) = pending.intersection(&scan(&there)?).next() {
            return Err(format!("{} already holds {unit}: nothing was moved", there.display()));
        }
        // Used now, it would be used in the place before while its operation is under way in the
        // next: only on the way back, where units of both places may be in use.
        if back && !inner.using.is_empty() {
            return Err("Media is in use: try again when downloads and in-between frames are done".into());
        }
        let home = inner.saved.home.clone();
        // A unit used now and not there yet, such as a download about to write its first bytes,
        // stays where its operation writes.
        let pending = pending.into_iter().chain(inner.using.keys().cloned()).collect();
        self.save(inner, Saved { home: next, from: Some(home), stopped: false, step: None })?;
        inner.pending = Some(pending);
        Ok(())
    }

    /// Holds the move, or lets it go on.
    pub fn pause(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
        self.released.notify_all();
    }

    /// Stops the move under way.
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
        self.released.notify_all();
    }

    /// Before a move that can be cancelled from now on.
    pub fn prepare(&self) {
        self.cancelled.store(false, Ordering::Relaxed);
    }

    /// Waits while the move is held; `false` once it is cancelled.
    fn go_on(&self) -> bool {
        while self.paused.load(Ordering::Relaxed) && !self.cancelled.load(Ordering::Relaxed) {
            std::thread::sleep(WAIT);
        }
        !self.cancelled.load(Ordering::Relaxed)
    }

    /// Moves every unit left in the place before; `progress` hears of the bytes moved and of all.
    /// Answers whether all were moved: `false` after a cancel. One move runs at a time.
    pub fn move_rest(&self, progress: impl FnMut(u64, u64)) -> Result<bool, String> {
        {
            let mut guard = self.lock()?;
            let inner = guard.as_mut().expect("locked");
            if inner.moving {
                return Err("The media is being moved".into());
            }
            inner.moving = true;
        }
        let result = self.move_units(progress);
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(inner) = guard.as_mut() {
            inner.moving = false;
            // Half a copy would only take space, such as on the drive that is full.
            if let (Err(_), Ok(to)) = (&result, self.reach(&inner.saved.home)) {
                let _ = delete(&to.join(STAGING));
            }
        }
        result
    }

    fn move_units(&self, mut progress: impl FnMut(u64, u64)) -> Result<bool, String> {
        let (from, to, units) = {
            let mut guard = self.lock()?;
            let inner = guard.as_mut().expect("locked");
            let Some(from) = inner.saved.from.clone() else { return Ok(true) };
            let (from, to) = (self.reach(&from)?, self.reach(&inner.saved.home)?);
            self.settle(inner)?;
            if inner.saved.stopped {
                self.save(inner, Saved { stopped: false, ..inner.saved.clone() })?;
            }
            (from, to, inner.pending.clone().unwrap_or_default())
        };
        let staging = to.join(STAGING);
        delete(&staging)?;
        let mut total = 0;
        for unit in &units {
            total += files_of(&from, unit)?.0.values().map(|(size, _)| size).sum::<u64>();
        }
        let mut moved = 0;
        progress(0, total.max(1));
        let mut copies: HashMap<String, Files> = HashMap::new();
        let mut queue: VecDeque<String> = units.into_iter().collect();
        let mut busy = 0;
        loop {
            if !self.go_on() {
                let mut guard = self.lock()?;
                let inner = guard.as_mut().expect("locked");
                self.save(inner, Saved { stopped: true, ..inner.saved.clone() })?;
                drop(guard);
                delete(&staging)?;
                return Ok(false);
            }
            let Some(unit) = queue.pop_front() else {
                // What came to be in the place before meanwhile is moved as well.
                let left = self.left(&from)?;
                if left.is_empty() {
                    break;
                }
                queue.extend(left);
                continue;
            };
            let in_use = self.lock()?.as_ref().expect("locked").uses(&unit);
            let switched = if in_use {
                Switch::Busy
            } else {
                let copied = copies.entry(unit.clone()).or_default();
                let mut tell = |bytes: u64| progress((moved + bytes).min(total), total.max(1));
                if !self.copy(&from, &staging, &unit, copied, &mut tell)? {
                    queue.push_front(unit);
                    continue;
                }
                self.switch(&from, &to, &unit, copied)?
            };
            match switched {
                Switch::Done => {
                    let files = copies.remove(&unit).unwrap_or_default();
                    moved += files.values().map(|(size, _)| size).sum::<u64>();
                    progress(moved.min(total), total.max(1));
                    busy = 0;
                    let mut guard = self.lock()?;
                    self.settle(guard.as_mut().expect("locked"))?;
                }
                Switch::Changed => queue.push_front(unit),
                Switch::Busy => {
                    // The others first; then wait for one to be free.
                    queue.push_back(unit);
                    busy += 1;
                    if busy >= queue.len() {
                        busy = 0;
                        let guard = self.lock()?;
                        let _ = self.released.wait_timeout(guard, WAIT * 5);
                    }
                }
            }
        }
        delete(&staging)?;
        // The folders of the units, where nothing else is in them.
        for area in AREAS {
            for owner in list(&from.join(area))? {
                let _ = fs::remove_dir(from.join(area).join(owner));
            }
            let _ = fs::remove_dir(from.join(area));
        }
        progress(1, 1);
        Ok(true)
    }

    /// The units left in the place before, found anew; with none, the move is over.
    fn left(&self, from: &Path) -> Result<BTreeSet<String>, String> {
        let mut guard = self.lock()?;
        let inner = guard.as_mut().expect("locked");
        self.reach(inner.saved.from.as_ref().ok_or("no move")?)?;
        let mut left = scan(from)?;
        // Used and not written yet: not over before its operation is.
        left.extend(inner.pending.iter().flatten().filter(|unit| inner.using.contains_key(*unit)).cloned());
        if left.is_empty() {
            self.save(inner, Saved { from: None, stopped: false, step: None, ..inner.saved.clone() })?;
            inner.pending = None;
        } else {
            inner.pending = Some(left.clone());
        }
        Ok(left)
    }

    /// Brings the copy of `unit` in `staging` up to date; `copied` holds what it has. `false` when
    /// the move was cancelled.
    fn copy(
        &self,
        from: &Path,
        staging: &Path,
        unit: &str,
        copied: &mut Files,
        tell: &mut impl FnMut(u64),
    ) -> Result<bool, String> {
        let (files, folders) = files_of(from, unit)?;
        for path in copied.keys().filter(|path| !files.contains_key(*path)) {
            delete(&staging.join(path))?;
        }
        copied.retain(|path, _| files.contains_key(path));
        for folder in &folders {
            fs::create_dir_all(staging.join(folder)).map_err(at(staging))?;
        }
        for (path, stamp) in &files {
            if copied.get(path) == Some(stamp) {
                continue;
            }
            copied.remove(path);
            let done: u64 = copied.values().map(|(size, _)| size).sum();
            let (source, target) = (from.join(path), staging.join(path));
            if let Some(folder) = target.parent() {
                fs::create_dir_all(folder).map_err(at(folder))?;
            }
            let result = self.copy_file(&source, &target, &mut |bytes| tell(done + bytes));
            if result == Ok(false) {
                return Ok(false);
            }
            let unchanged =
                fs::metadata(&source).is_ok_and(|now| now.len() == stamp.0 && now.modified().ok() == stamp.1);
            // Gone or changed while it was copied, such as a download's part: the switch finds the
            // copy incomplete, and it is copied again.
            if !unchanged {
                self.reach_from()?;
                continue;
            }
            result?;
            if fs::metadata(&target).map_err(at(&target))?.len() != stamp.0 {
                return Err(format!("{}: the copy is not complete", target.display()));
            }
            copied.insert(path.clone(), *stamp);
        }
        Ok(true)
    }

    /// Fails when the place before is gone: its files only seem to have changed.
    fn reach_from(&self) -> Result<(), String> {
        let guard = self.lock()?;
        let saved = &guard.as_ref().expect("locked").saved;
        self.reach(saved.from.as_ref().ok_or("no move")?).map(|_| ())
    }

    /// Copies a file and flushes it to its drive; `false` when the move was cancelled. On one
    /// volume a clone where the system can: it takes no space.
    fn copy_file(&self, source: &Path, target: &Path, tell: &mut impl FnMut(u64)) -> Result<bool, String> {
        if !self.go_on() {
            return Ok(false);
        }
        let folder = target.parent().ok_or("no folder")?;
        if one_volume(source, folder) {
            tell(fs::copy(source, target).map_err(at(target))?);
            return Ok(true);
        }
        let mut input = File::open(source).map_err(at(source))?;
        let mut output = File::create(target).map_err(at(target))?;
        let mut buffer = vec![0; 1 << 20];
        let mut done = 0;
        loop {
            if !self.go_on() {
                return Ok(false);
            }
            let read = match input.read(&mut buffer) {
                Ok(0) => break,
                Ok(read) => read,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(at(source)(e)),
            };
            output.write_all(&buffer[..read]).map_err(at(target))?;
            done += read as u64;
            tell(done);
        }
        flush(&output).map_err(at(target))?;
        Ok(true)
    }

    /// Uses `unit` in the new place from now on, if it is as `copied` has it and nothing uses it.
    /// Its deletion in the place before is the step `Leaving`, which `settle` completes.
    fn switch(&self, from: &Path, to: &Path, unit: &str, copied: &Files) -> Result<Switch, String> {
        let mut guard = self.lock()?;
        let inner = guard.as_mut().expect("locked");
        if inner.uses(unit) {
            return Ok(Switch::Busy);
        }
        // Both must still be there: a place that is gone would look like an empty one.
        self.reach(inner.saved.from.as_ref().ok_or("no move")?)?;
        self.reach(&inner.saved.home)?;
        if &files_of(from, unit)?.0 != copied {
            return Ok(Switch::Changed);
        }
        if !entries_of(to, unit)?.is_empty() {
            return Err(format!("{} already holds {unit}", to.display()));
        }
        self.save(inner, Saved { step: Some(Step::Placing(unit.to_owned())), ..inner.saved.clone() })?;
        let staging = to.join(STAGING);
        let placed = entries_of(&staging, unit).and_then(|entries| {
            for entry in &entries {
                let target = to.join(entry);
                let folder = target.parent().ok_or("no folder")?;
                fs::create_dir_all(folder).map_err(at(folder))?;
                fs::rename(staging.join(entry), &target).map_err(at(&target))?;
            }
            self.flush(to)?;
            // What is deleted next must be here, file by file.
            let there = files_of(to, unit)?.0;
            let whole = copied.iter().all(|(path, (size, _))| there.get(path).is_some_and(|(found, _)| found == size));
            if whole { Ok(()) } else { Err(format!("{unit}: the copy is not complete")) }
        });
        let left = placed.and_then(|()| {
            self.save(inner, Saved { step: Some(Step::Leaving(unit.to_owned())), ..inner.saved.clone() })
        });
        if let Err(error) = left {
            // Still used in the place before: undone now, or as soon as the place is reached.
            let _ = self.settle(inner);
            return Err(error);
        }
        if let Some(pending) = inner.pending.as_mut() {
            pending.remove(unit);
        }
        Ok(Switch::Done)
    }

    /// Flushes the new place's drive, the renames included: a file written and flushed after them
    /// (on a Mac a full flush is of the whole drive; a network drive renames on its server).
    fn flush(&self, to: &Path) -> Result<(), String> {
        let file = to.join(STAGING).join(".flushed");
        fs::create_dir_all(to.join(STAGING)).map_err(at(to))?;
        let mut flushed = File::create(&file).map_err(at(&file))?;
        flushed.write_all(b"1").and_then(|()| flush(&flushed)).map_err(at(&file))
    }
}

#[cfg(test)]
mod tests;
