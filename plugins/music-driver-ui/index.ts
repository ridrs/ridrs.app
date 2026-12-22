// SPDX-License-Identifier: AGPL-3.0-or-later

import { definePlugin, musicPositionEvent, uiMusicObservedEvent } from '@ridrs/contracts';

/**
 * The driver of the song of a tabata (ADR 0115), the music sensor: the music leads, so the UI's
 * forecast of when the song reaches its next interval (`ui.music-observed`) is accepted as the
 * external input `music.position`, recorded and injected on replay. The workout player plans its
 * step change for that time.
 */
export default definePlugin({
  start(ctx) {
    ctx.events.subscribe(uiMusicObservedEvent, ({ payload }) => {
      ctx.inputs.accept(musicPositionEvent, {
        videoId: payload.videoId,
        seconds: payload.seconds,
        at: payload.at,
      });
    });
  },
});
