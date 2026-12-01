<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0131: A Place for Downloaded Media

Status: proposed on 2026-12-01, on the maintainer's request to keep downloaded videos and audio on an external drive, with all media moved there as a job the moment the place is chosen. Builds on [ADR 0067](0067-native-media-downloads-and-archives.md), [ADR 0112](0112-programs-that-outlive-a-reload.md) and [ADR 0114](0114-background-jobs.md).

## Context

Downloaded videos fill the device: more than 120 GB on the maintainer's Mac, whose disk was full. They lie in `media` in the app data directory, which also holds installed plugins (ADR 0106). Moving that much takes long, so it must survive a ride, a reload, a restart, a crash and a drive that is unplugged, without losing a file. Downloads, yt-dlp, imports and the refinement write to the same folders meanwhile.

## Decision

- **Videos and music move; plugins do not.** `videos/` and `music/` lie in the chosen place. Installed plugins are code the app runs: they stay in the app's own folder, as does anything else.
- **Only the rider names a folder**, in the system's dialog opened from Rust (as ADR 0090). No command takes a path of the device. The media lies in `ridrs-media` below the chosen folder, apart from the rider's own files, or in the chosen folder itself where it has that name.
- **A marker says which folder it is.** `.ridrs-media.json` holds an id, which the app keeps beside the path (`media-place.json` in the app data directory). A folder without that id is not connected: every access to its media fails, and nothing is created on the device under a missing drive's path. The same id under another path is the same place, such as a renamed drive.
- **The move goes unit by unit** (`ridrs-media/src/place.rs`). A unit is what shares its name up to the first dot in `videos/<source>/` or `music/<collection>/`: a route's folder with its download's parts. It is copied to `.moving`, flushed and compared; then, once nothing uses it and it did not change, renamed into place; only then is the original deleted. A unit not moved yet is used where it was, and new media goes to the new place. The last two steps are noted before they begin: after a crash one is undone, the other completed. The comparison is by size, not by content.
- **A network drive is flushed with `fsync`.** On a Mac `File::sync_all` is `F_FULLFSYNC`, which a share (SMB) refuses with error 45. Only where a drive does not know that flush, `fsync` takes its place, for downloads too: it sends what was written to the server, whose own cache is out of reach. Any other failure of a flush stops the move before an original is deleted. `fsync` comes from `rustix`, which the app already contains through other crates; std has no plain `fsync` on a Mac.
- **Every operation holds its unit** until it ends: downloads, unpacking, imports, the refinement and programs. A unit in use is moved later.
- **`MediaFiles.location` stays below the app's own folder.** It is synchronous, and installed plugins pass it to programs. `process_run` turns an argument below that folder into where the media lies as the program starts, so the installed YouTube downloader needs no change. A chosen path must not contain `%`, which yt-dlp reads as a pattern.
- **Nothing is replaced.** A folder that already holds one of the units is refused. An unfinished move can go on or back, not to a third place. A place that is gone can be left without a move: its media stays there, and is found again when its folder is chosen again.
- **Contract:** the capability `storage.media-places`, provided by `storage-media-tauri`; the state `storage.media-place` and the service `storage.set-media-place` (`choose`, `device`, `move-on`), owned by the plugin `media-place`.
- **The job** is `media-place:move`, kind `move-media`, named after the place. It is held while a ride runs. Cancel leaves both places in use, and the settings offer to move the rest. A move that was not cancelled goes on at the next start. After a reload the page joins the move under way.

## Consequences

- The settings have a section for the place. It is absent where nothing provides the capability, as in the headless app.
- Copying within one APFS volume clones files and takes no space. Between drives each unit needs its size free in the new place before its original goes. Free space is not checked first: a full drive fails the job with its reason, and everything stays usable.
- A drive connected after the start is usable at once, but the sources look for their routes only at the start: the settings ask for a restart.
- Without its drive, a downloaded route is offered as one to download, and that download fails with the reason.
- Links inside the media fail the move: following them could copy or delete the rider's own files.
- The Rust tests cover the move, crashes, a missing drive and media in use. The scenarios cover the job and the settings with a test place.
