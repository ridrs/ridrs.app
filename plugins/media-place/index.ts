// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  definePlugin,
  type Job,
  jobCancelService,
  jobDismissService,
  jobIsOver,
  jobPauseService,
  jobResumeService,
  jobState,
  MEDIA_PLACE_KEY,
  mediaPlaceSetService,
  mediaPlaceState,
  mediaPlacesCapability,
} from '@ridrs/contracts';

const JOB = 'media-place:move';

// Where downloaded videos and music lie (ADR 0131), as the app state `storage.media-place`. A new
// place gets all media at once: the move is a background job (ADR 0114), held while a ride runs or
// the rider has paused it.
// One not finished goes on at the next start, unless the rider cancelled it. After a reload of
// the page the storage joins the move under way (ADR 0112).
export default definePlugin({
  async start(ctx) {
    const places = ctx.capabilities.find(mediaPlacesCapability);
    let moving: AbortController | undefined;
    let changing = false;
    let riding = false;
    /** Whether the rider paused the move under way. */
    let held = false;
    /** Says the job under way anew, after a ride began or ended or the rider paused or resumed it. */
    let refreshJob: (() => void) | undefined;

    const warn = (what: string) => (error: unknown) =>
      ctx.logger.warn({ error }, `media-place: ${what}`);
    const setJob = (job: Omit<Job, 'kind' | 'meta'>) =>
      ctx.state.set(jobState, JOB, { kind: 'move-media', meta: {}, ...job });

    ctx.services.provide(jobCancelService, () => {
      moving?.abort(new Error('The move was cancelled'));
      return {};
    });
    const hold = async (wanted: boolean) => {
      if (!moving || held === wanted) return {};
      held = wanted;
      try {
        await places?.pause(riding || held);
      } catch (error) {
        held = !wanted;
        throw error;
      } finally {
        refreshJob?.();
      }
      return {};
    };
    ctx.services.provide(jobPauseService, () => hold(true));
    ctx.services.provide(jobResumeService, () => hold(false));
    ctx.services.provide(jobDismissService, () => {
      const job = ctx.state.get(jobState, JOB);
      if (job && jobIsOver(job)) ctx.state.remove(jobState, JOB);
      return {};
    });

    if (!places) {
      ctx.services.provide(mediaPlaceSetService, () => {
        throw new Error('This app cannot move its media');
      });
      return;
    }

    const show = async () => {
      const place = await places.read();
      ctx.state.set(mediaPlaceState, MEDIA_PLACE_KEY, { ...place, moving: moving !== undefined });
      return place;
    };

    /** Moves the rest to the place `name`, as the job; every outcome is the job's. */
    const move = async (name: string, controller: AbortController) => {
      let progress = 0;
      const showRunning = () =>
        setJob({
          name,
          status: riding || held ? 'paused' : 'running',
          progress,
          cancellable: true,
          pause: held ? 'paused' : 'pausable',
        });
      refreshJob = showRunning;
      showRunning();
      let ended: Omit<Job, 'kind' | 'meta'>;
      try {
        const all = await places.move((share) => {
          const now = Math.floor(Math.min(Math.max(share, 0), 1) * 100) / 100;
          if (now === progress || moving !== controller) return;
          progress = now;
          showRunning();
        }, controller.signal);
        ended = all
          ? { name, status: 'done', progress: 1, cancellable: false }
          : { name, status: 'cancelled', cancellable: false };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        ended = { name, status: 'failed', reason: reason || 'Unknown error', cancellable: false };
      }
      moving = undefined;
      refreshJob = undefined;
      if (held) {
        // Cancelled or failed while paused: the next move is not.
        held = false;
        await places.pause(riding).catch(warn('the next move could not be let go on'));
      }
      setJob(ended);
      await show();
    };
    const begin = async () => {
      const controller = new AbortController();
      moving = controller;
      try {
        const place = await show();
        move(place.path, controller).catch(warn('the place could not be read after the move'));
      } catch (error) {
        moving = undefined;
        throw error;
      }
    };

    ctx.services.provide(mediaPlaceSetService, async ({ action }) => {
      if (moving || changing) throw new Error('The media is being moved');
      changing = true;
      try {
        if (action === 'choose' && !(await places.choose())) return { changed: false };
        if (action === 'device') await places.useDevice();
        // Only a place with media left to move has a job: the same place chosen again has none.
        if ((await show()).rest) await begin();
        return { changed: true };
      } finally {
        changing = false;
      }
    });

    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      const now = payload.state === 'running' || payload.state === 'paused';
      if (now === riding) return;
      riding = now;
      places.pause(riding || held).catch(warn('the move could not be held or go on'));
      refreshJob?.();
    });

    // The app starts whatever the place says: without it the section in the settings is absent.
    // After a reload the move under way may still be held for a ride that has ended.
    await places.pause(riding).catch(warn('the move could not go on'));
    try {
      if ((await show()).rest === 'waiting') await begin();
    } catch (error) {
      warn('the place could not be read')(error);
    }
  },
});
