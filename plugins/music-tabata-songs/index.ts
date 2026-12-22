// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  type MusicAudio,
  type MusicSong,
  musicSongFetchService,
  musicSongState,
  musicSongTimingService,
  netHttpCapability,
  processRunCapability,
  storageMediaCapability,
} from '@ridrs/contracts';
import {
  audioArgs,
  CATALOG_URL,
  catalogSongs,
  downloadProgress,
  type SongTiming,
  songTiming,
  timelineUrl,
} from './catalog.ts';

const folder = 'music/tabata';
const mediaPath = (videoId: string) => `${folder}/${videoId}.mp3`;

// The public catalog of ridrs Workouts as the app state `music.song`, one key per song. A song's
// audio stays on YouTube unless the device can download it: `process.run` with yt-dlp, granted to
// the installed YouTube downloader (ADR 0106; grants are per app). Then `music.song-fetch` saves
// it as an MP3 in the media storage, and the song is `ready` with the URL the UI plays it from.
export default definePlugin({
  start(ctx) {
    const http = ctx.capabilities.find(netHttpCapability);
    const media = ctx.capabilities.find(storageMediaCapability);
    const programs = ctx.capabilities.find(processRunCapability);
    const songs = new Map<string, Omit<MusicSong, 'audio'>>();
    const audio = new Map<string, MusicAudio>();
    const timings = new Map<string, SongTiming>();
    let downloadable = false;

    const show = (videoId: string) => {
      const song = songs.get(videoId);
      if (song)
        ctx.state.set(musicSongState, videoId, {
          ...song,
          audio: audio.get(videoId) ?? { state: 'none', downloadable },
        });
    };
    const failed = (error: unknown) =>
      ctx.logger.error({ error }, 'music-tabata-songs: unexpected failure');
    const json = async (url: string): Promise<unknown> => {
      if (!http) throw new Error('There is no network');
      const answer = await http.request({ method: 'GET', url });
      if (answer.status !== 200) throw new Error(`ridrs Workouts answered ${answer.status}`);
      return JSON.parse(answer.body);
    };
    const songOf = (key: string) => {
      const song = songs.get(key);
      if (!song) throw new Error(`There is no song "${key}"`);
      return song;
    };

    ctx.services.provide(musicSongTimingService, async ({ key }) => {
      songOf(key);
      const known = timings.get(key) ?? songTiming(await json(timelineUrl(key)));
      if (!known) throw new Error(`ridrs Workouts has no timeline of "${key}"`);
      timings.set(key, known);
      return { ...known };
    });

    ctx.services.provide(musicSongFetchService, ({ key }) => {
      songOf(key);
      const now = audio.get(key);
      if (now?.state === 'ready' || now?.state === 'fetching') return {};
      if (!programs || !media || !downloadable)
        throw new Error('This device cannot download songs: it needs the YouTube downloader');
      audio.set(key, { state: 'fetching' });
      show(key);
      const output = media.location(`${folder}/${key}`);
      programs
        .run(
          { program: 'yt-dlp', args: audioArgs(key, output), key: `music-tabata-songs:${key}` },
          (line) => {
            const progress = downloadProgress(line);
            if (progress === undefined) return;
            audio.set(key, { state: 'fetching', progress });
            show(key);
          },
        )
        .then(async ({ code }) => {
          const there = code === 0 && (await media.exists(mediaPath(key)));
          audio.set(
            key,
            there
              ? { state: 'ready', url: media.url(mediaPath(key)) }
              : { state: 'failed', reason: `yt-dlp ended with ${code}`, downloadable },
          );
          show(key);
        })
        .catch((error: unknown) => {
          audio.set(key, {
            state: 'failed',
            reason: error instanceof Error ? error.message : String(error),
            downloadable,
          });
          show(key);
        });
      return {};
    });

    const load = async () => {
      if (programs) {
        downloadable = await programs.run({ program: 'yt-dlp', args: ['--version'] }).then(
          ({ code }) => code === 0,
          () => false,
        );
      }
      let found: Omit<MusicSong, 'audio'>[];
      try {
        found = catalogSongs(await json(CATALOG_URL));
      } catch (error) {
        ctx.logger.warn({ error }, 'music-tabata-songs: no catalog from ridrs Workouts');
        return;
      }
      for (const song of found) {
        songs.set(song.videoId, song);
        // The drive of the media may not be connected (ADR 0131): the songs are listed all the same.
        if (media && (await media.exists(mediaPath(song.videoId)).catch(() => false)))
          audio.set(song.videoId, { state: 'ready', url: media.url(mediaPath(song.videoId)) });
        show(song.videoId);
      }
    };
    // Without HTTP there is no catalog to load and no reason to probe yt-dlp.
    if (http) load().catch(failed);
  },
});
