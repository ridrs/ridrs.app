// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;

const ROUTE: &str = "videos/source/route/video.mp4";

struct Fixture {
    dir: tempfile::TempDir,
    places: Arc<Places>,
}

fn put(root: &Path, path: &str, text: &str) {
    let file = root.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}

fn text(root: &Path, path: &str) -> Option<String> {
    fs::read_to_string(root.join(path)).ok()
}

impl Fixture {
    /// A device with a route, its hidden file, a song and an installed plugin; an empty drive.
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let device = dir.path().join("app/media");
        put(&device, ROUTE, "video");
        put(&device, "videos/source/route/refine/refine.json", "{}");
        put(&device, "videos/source/route/.overlay.json", "overlay");
        put(&device, "videos/source/routes.json", "index");
        put(&device, "music/tabata/song.mp3", "song");
        put(&device, "plugins/mine/index.js", "code");
        fs::create_dir(dir.path().join("drive")).unwrap();
        let places = Self::open(dir.path());
        Self { dir, places }
    }

    fn open(dir: &Path) -> Arc<Places> {
        Arc::new(Places::new(dir.join("app/media"), dir.join("app/media-place.json")))
    }

    /// The app started again.
    fn restart(&mut self) {
        self.places = Self::open(self.dir.path());
    }

    fn device(&self) -> PathBuf {
        self.dir.path().join("app/media")
    }

    fn drive(&self) -> PathBuf {
        fs::canonicalize(self.dir.path()).unwrap().join("drive")
    }

    fn folder(&self) -> PathBuf {
        self.drive().join(FOLDER)
    }

    fn choose(&self) {
        self.places.choose(&self.drive()).unwrap();
    }

    fn root(&self, path: &str) -> PathBuf {
        self.places.hold(path).unwrap().root().to_path_buf()
    }

    fn step(&self, step: Step) {
        let mut guard = self.places.lock().unwrap();
        let inner = guard.as_mut().unwrap();
        let saved = Saved { step: Some(step), ..inner.saved.clone() };
        self.places.save(inner, saved).unwrap();
    }
}

#[test]
fn moves_videos_and_music_and_leaves_the_plugins() {
    let mut f = Fixture::new();
    f.choose();
    assert_eq!(f.places.read().unwrap().rest, Some("waiting"));
    // Nothing moved yet: used where it lies. What is new goes to the new place.
    assert_eq!(f.root(ROUTE), f.device());
    assert_eq!(f.root("videos/source/new/video.mp4"), f.folder());
    assert_eq!(f.root("plugins/mine/index.js"), f.device());

    let mut heard = Vec::new();
    assert_eq!(f.places.move_rest(|done, of| heard.push((done, of))), Ok(true));
    assert_eq!(heard.last(), Some(&(1, 1)));
    for (path, content) in [
        (ROUTE, "video"),
        ("videos/source/route/refine/refine.json", "{}"),
        ("videos/source/route/.overlay.json", "overlay"),
        ("videos/source/routes.json", "index"),
        ("music/tabata/song.mp3", "song"),
    ] {
        assert_eq!(text(&f.folder(), path).as_deref(), Some(content), "{path}");
        assert_eq!(f.root(path), f.folder(), "{path}");
    }
    assert!(!f.device().join("videos").exists());
    assert!(!f.device().join("music").exists());
    assert!(!f.folder().join(STAGING).exists());
    assert_eq!(text(&f.device(), "plugins/mine/index.js").as_deref(), Some("code"));
    assert!(!f.folder().join("plugins").exists());

    f.restart();
    let place = f.places.read().unwrap();
    assert_eq!((place.external, place.connected, place.rest), (true, true, None));
    assert_eq!(f.root(ROUTE), f.folder());
}

#[test]
fn moves_back_to_the_device() {
    let f = Fixture::new();
    f.choose();
    f.places.move_rest(|_, _| {}).unwrap();
    f.places.use_device().unwrap();
    assert_eq!(f.root(ROUTE), f.folder());
    assert_eq!(f.places.move_rest(|_, _| {}), Ok(true));
    assert_eq!(text(&f.device(), ROUTE).as_deref(), Some("video"));
    assert!(!f.folder().join("videos").exists());
    assert_eq!(f.places.read().unwrap().external, false);
}

#[test]
fn a_drive_that_is_gone_fails_and_gets_no_folder_on_the_device() {
    let f = Fixture::new();
    f.choose();
    f.places.move_rest(|_, _| {}).unwrap();
    let away = f.dir.path().join("away");
    fs::rename(f.drive(), &away).unwrap();
    assert!(!f.places.read().unwrap().connected);
    assert!(f.places.hold(ROUTE).err().unwrap().contains("not connected"));
    assert!(f.places.hold("videos/source/new/video.mp4").is_err());
    assert!(f.places.spread("videos/source").is_err());
    // An empty folder in its place, such as its mount point, is not the drive.
    fs::create_dir_all(f.folder()).unwrap();
    assert!(f.places.hold(ROUTE).is_err());
    assert!(f.places.hold("plugins/mine/index.js").is_ok());
    fs::remove_dir_all(f.drive()).unwrap();
    fs::rename(&away, f.drive()).unwrap();
    assert_eq!(f.root(ROUTE), f.folder());
}

#[test]
fn a_drive_gone_for_good_can_be_left_and_a_renamed_one_found_again() {
    let f = Fixture::new();
    f.choose();
    f.places.move_rest(|_, _| {}).unwrap();
    let renamed = f.drive().with_file_name("renamed");
    fs::rename(f.drive(), &renamed).unwrap();
    f.places.choose(&renamed).unwrap();
    assert_eq!(f.places.read().unwrap().rest, None);
    assert_eq!(f.root(ROUTE), renamed.join(FOLDER));

    let away = f.dir.path().join("away");
    fs::rename(&renamed, &away).unwrap();
    f.places.use_device().unwrap();
    let place = f.places.read().unwrap();
    assert_eq!((place.external, place.rest), (false, None));
    assert_eq!(text(&away.join(FOLDER), ROUTE).as_deref(), Some("video"));
}

#[test]
fn a_drive_gone_during_the_move_deletes_nothing() {
    let f = Fixture::new();
    f.choose();
    let away = f.dir.path().join("away");
    fs::rename(f.drive(), &away).unwrap();
    assert!(f.places.move_rest(|_, _| {}).unwrap_err().contains("not connected"));
    assert_eq!(text(&f.device(), ROUTE).as_deref(), Some("video"));
    assert_eq!(f.root(ROUTE), f.device());
}

#[test]
fn what_is_used_stays_until_it_is_free() {
    let f = Fixture::new();
    f.choose();
    let held = f.places.hold(ROUTE).unwrap();
    let places = f.places.clone();
    let moving = std::thread::spawn(move || places.move_rest(|_, _| {}));
    // The others are moved meanwhile.
    while f.root("music/tabata/song.mp3") != f.folder() {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(text(&f.device(), ROUTE).as_deref(), Some("video"));
    // What its user writes is moved with it.
    put(held.root(), "videos/source/route/late.txt", "late");
    drop(held);
    assert_eq!(moving.join().unwrap(), Ok(true));
    assert_eq!(text(&f.folder(), "videos/source/route/late.txt").as_deref(), Some("late"));
}

#[test]
fn a_unit_used_or_changed_after_its_copy_is_not_switched() {
    let f = Fixture::new();
    f.choose();
    let (from, to, unit) = (f.device(), f.folder(), "videos/source/route");
    let mut copied = Files::new();
    let staging = to.join(STAGING);
    assert!(f.places.copy(&from, &staging, unit, &mut copied, &mut |_| {}).unwrap());
    let held = f.places.hold(ROUTE).unwrap();
    assert_eq!(f.places.switch(&from, &to, unit, &copied), Ok(Switch::Busy));
    drop(held);
    put(&from, "videos/source/route/late.txt", "late");
    assert_eq!(f.places.switch(&from, &to, unit, &copied), Ok(Switch::Changed));
    fs::remove_file(from.join("videos/source/route/refine/refine.json")).unwrap();
    assert!(f.places.copy(&from, &staging, unit, &mut copied, &mut |_| {}).unwrap());
    assert_eq!(f.places.switch(&from, &to, unit, &copied), Ok(Switch::Done));
    assert_eq!(text(&to, "videos/source/route/late.txt").as_deref(), Some("late"));
    assert!(!to.join("videos/source/route/refine/refine.json").exists());
}

#[test]
fn a_cancelled_move_keeps_everything_in_use_and_goes_on_later() {
    let mut f = Fixture::new();
    f.choose();
    let places = f.places.clone();
    // Cancelled with the first unit moved.
    let moved = f.places.move_rest(|done, _| {
        if done > 0 {
            places.cancel();
        }
    });
    assert_eq!(moved, Ok(false));
    assert!(!f.folder().join(STAGING).exists());
    f.restart();
    assert_eq!(f.places.read().unwrap().rest, Some("stopped"));
    for (path, content) in [(ROUTE, "video"), ("music/tabata/song.mp3", "song")] {
        assert_eq!(text(&f.root(path), path).as_deref(), Some(content));
    }
    assert_eq!(f.places.move_rest(|_, _| {}), Ok(true));
    assert_eq!(f.places.read().unwrap().rest, None);
    assert_eq!(text(&f.folder(), ROUTE).as_deref(), Some("video"));
}

#[test]
fn an_unfinished_move_can_only_go_on_or_back() {
    let f = Fixture::new();
    f.choose();
    put(&f.folder(), "videos/source/new/video.mp4", "new");
    let other = f.dir.path().join("other");
    fs::create_dir(&other).unwrap();
    assert!(f.places.choose(&other).unwrap_err().contains("move the rest first"));
    f.places.use_device().unwrap();
    assert_eq!(f.root("videos/source/new/video.mp4"), f.folder());
    assert_eq!(f.places.move_rest(|_, _| {}), Ok(true));
    assert_eq!(text(&f.device(), "videos/source/new/video.mp4").as_deref(), Some("new"));
    assert_eq!(text(&f.device(), ROUTE).as_deref(), Some("video"));
}

#[test]
fn a_crash_while_copies_are_placed_keeps_the_original() {
    let mut f = Fixture::new();
    f.choose();
    put(&f.folder(), "videos/source/route/video.mp4", "ha");
    f.step(Step::Placing("videos/source/route".into()));
    f.restart();
    assert_eq!(f.root(ROUTE), f.device());
    assert!(!f.folder().join(ROUTE).exists());
    assert_eq!(f.places.move_rest(|_, _| {}), Ok(true));
    assert_eq!(text(&f.folder(), ROUTE).as_deref(), Some("video"));
}

#[test]
fn a_crash_while_the_original_is_deleted_keeps_the_copy() {
    let mut f = Fixture::new();
    f.choose();
    put(&f.folder(), ROUTE, "video, used since");
    fs::remove_dir_all(f.device().join("videos/source/route/refine")).unwrap();
    f.step(Step::Leaving("videos/source/route".into()));
    f.restart();
    assert_eq!(f.root(ROUTE), f.folder());
    assert!(!f.device().join("videos/source/route").exists());
    assert!(f.device().join("videos/source/routes.json").exists());
    assert_eq!(f.places.move_rest(|_, _| {}), Ok(true));
    assert_eq!(text(&f.folder(), ROUTE).as_deref(), Some("video, used since"));
}

#[test]
fn refuses_folders_it_cannot_use_and_never_replaces_media() {
    let f = Fixture::new();
    assert!(f.places.choose(&f.device()).unwrap_err().contains("belongs to ridrs"));
    let percent = f.drive().join("100%");
    fs::create_dir(&percent).unwrap();
    assert!(f.places.choose(&percent).unwrap_err().contains('%'));
    put(&f.folder(), ROUTE, "another");
    assert!(f.places.choose(&f.drive()).unwrap_err().contains("already holds videos/source/route"));
    assert!(!f.places.read().unwrap().external);
    assert_eq!(text(&f.folder(), ROUTE).as_deref(), Some("another"));
    assert_eq!(text(&f.device(), ROUTE).as_deref(), Some("video"));
    // A folder in a media place is none of its own.
    assert!(f.places.choose(&f.folder().join("videos")).unwrap_err().contains("belongs to ridrs"));
}

#[test]
fn a_folder_of_the_places_name_is_the_place_itself() {
    let f = Fixture::new();
    // What a choice that failed left behind.
    put(&f.folder(), ".ridrs-media.json.part", "{");
    f.places.choose(&f.folder()).unwrap();
    assert_eq!(f.places.read().unwrap().path, f.folder().to_string_lossy());
    assert!(!f.folder().join(FOLDER).exists());
    assert!(!f.folder().join(".ridrs-media.json.part").exists());
}

#[test]
fn a_file_that_cannot_be_replaced_leaves_no_part() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    fs::create_dir(&path).unwrap();
    assert!(replace(&path, b"{}").is_err());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn a_state_that_cannot_be_read_is_no_fresh_start() {
    let mut f = Fixture::new();
    fs::write(f.dir.path().join("app/media-place.json"), "{").unwrap();
    f.restart();
    assert!(f.places.hold(ROUTE).is_err());
    assert!(f.places.read().is_err());
    assert!(f.places.hold("plugins/mine/index.js").is_ok());
}

#[test]
fn a_programs_paths_follow_the_place_and_hold_it() {
    let f = Fixture::new();
    f.choose();
    let device = f.device();
    let args = |path: &str| vec!["-o".to_owned(), format!("{}/{path}", device.display())];
    let (placed, held) = f.places.hold_arguments(args("music/tabata/new.%(ext)s")).unwrap();
    assert_eq!(placed, ["-o".to_owned(), format!("{}/music/tabata/new.%(ext)s", f.folder().display())]);
    drop(held);
    let (placed, held) = f.places.hold_arguments(args(ROUTE)).unwrap();
    assert_eq!(placed, args(ROUTE));
    assert!(f.places.lock().unwrap().as_ref().unwrap().uses("videos/source/route"));
    drop(held);
    assert!(!f.places.lock().unwrap().as_ref().unwrap().uses("videos/source/route"));
    let (placed, _) = f.places.hold_arguments(args("../secrets.bin")).unwrap();
    assert_eq!(placed, args("../secrets.bin"));
}

#[test]
fn a_rename_within_the_rest_stays_there_and_moves_on() {
    let f = Fixture::new();
    f.choose();
    let (source, target) = f.places.hold_both(ROUTE, "videos/other/renamed").unwrap();
    assert_eq!(source.root(), target.root());
    drop((source, target));
    assert_eq!(f.root("videos/other/renamed"), f.device());
    assert_eq!(f.places.move_rest(|_, _| {}), Ok(true));
}

#[test]
fn a_download_and_its_route_are_one_unit() {
    let unit = Some("videos/source/route".to_owned());
    for path in ["videos/source/route/a/b.mp4", "videos/source/route.zip", "videos/source/route.zip.part.json"] {
        assert_eq!(unit_of(path), unit, "{path}");
    }
    assert_eq!(unit_of("videos/source"), None);
    assert_eq!(unit_of("plugins/a/b"), None);
    assert_eq!(unit_of("videos/source/.hidden"), None);
}

#[cfg(unix)]
#[test]
fn a_link_is_not_moved_and_what_it_names_stays() {
    let f = Fixture::new();
    put(f.dir.path(), "mine/video.mp4", "mine");
    std::os::unix::fs::symlink(f.dir.path().join("mine"), f.device().join("videos/source/route/link")).unwrap();
    f.choose();
    assert!(f.places.move_rest(|_, _| {}).unwrap_err().contains("no links"));
    assert!(!f.folder().join(STAGING).exists());
    assert_eq!(text(f.dir.path(), "mine/video.mp4").as_deref(), Some("mine"));
    assert_eq!(text(&f.root(ROUTE), ROUTE).as_deref(), Some("video"));
}

#[tokio::test]
async fn a_paused_move_survives_reload_and_app_exit_stops_both_waiters() {
    use crate::relocation::Relocation;
    let f = Fixture::new();
    f.choose();
    f.places.pause(true);
    let moves = Relocation::default();
    let first = moves.start_or_join(f.places.clone()).unwrap();
    let reload = moves.start_or_join(f.places.clone()).unwrap();
    moves.end(Some(&f.places));
    assert!(!first.wait(|_| {}).await.unwrap());
    assert!(!reload.wait(|_| {}).await.unwrap());
    assert!(moves.start_or_join(f.places.clone()).is_err());
    assert_eq!(text(&f.device(), ROUTE).as_deref(), Some("video"));

    let next = Fixture::open(f.dir.path());
    let moving = Relocation::default().start_or_join(next).unwrap();
    assert!(moving.wait(|_| {}).await.unwrap());
    assert_eq!(text(&f.folder(), ROUTE).as_deref(), Some("video"));
}

#[test]
fn a_stream_save_moves_with_its_route_only_after_the_last_reader_releases_it() {
    use crate::stream::tests::{data, serve, server, source, streams};
    let mut f = Fixture::new();
    let path = "videos/source/route/saved.mp4";
    let streams = streams();
    let cache = f.device().join("streams/cache");
    streams.open(path, &cache, source(&serve(server()), "a"), |_| {}).unwrap();
    f.choose();
    let reader = f.places.hold(ROUTE).unwrap();
    let writer = f.places.hold(path).unwrap();
    let places = f.places.clone();
    let moving = std::thread::spawn(move || places.move_rest(|_, _| {}));
    let until = std::time::Instant::now() + Duration::from_secs(5);
    while f.root("music/tabata/song.mp3") != f.folder() {
        assert!(std::time::Instant::now() < until);
        std::thread::sleep(Duration::from_millis(10));
    }
    streams.save_stream(path, &writer.root().join(path), || false, |_, _| {}).unwrap();
    drop(writer);
    assert_eq!(f.root(path), f.device());
    assert!(!moving.is_finished());
    drop(reader);
    assert_eq!(moving.join().unwrap(), Ok(true));
    assert_eq!(streams.read(path, 10, 20, 0).unwrap(), data()[10..30]);
    streams.close(path);
    f.restart();
    assert_eq!(f.root(path), f.folder());
    assert_eq!(fs::read(f.folder().join(path)).unwrap(), data());
    assert!(!f.device().join(path).exists());
    assert!(cache.is_file());
}
