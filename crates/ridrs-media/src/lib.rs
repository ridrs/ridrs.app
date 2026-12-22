// SPDX-License-Identifier: AGPL-3.0-or-later

//! Large media for the native app (docs/ideas/video-sources.md): `storage.media`, `data.fetch`
//! and `data.archive` below `media` in the app data directory, the entries of a video route's
//! folder and its `.ride` package (`ride`, ADR 0094), and the `ridrs-media://` scheme that serves
//! it to the WebView, and the videos it streams into a cache on the device (`stream`, ADR 0178).

pub mod archive;
pub mod commands;
pub mod fetch;
pub mod files;
pub mod flush;
mod partial;
pub mod paths;
pub mod peek;
pub mod place;
mod progress;
pub mod protocol;
mod relocation;
pub mod ride;
pub mod stream;
pub mod stream_cache;
mod transfers;
