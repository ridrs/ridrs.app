// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  athleteProfileUpdateService,
  dataLibrarySourcesState,
  definePlugin,
  linkIdOf,
  recordingRideState,
  trainingAccountState,
  trainingCalendarMoveService,
  trainingCalendarPlanService,
  trainingCalendarRemoveService,
  trainingConnectService,
  trainingDisconnectService,
  trainingHistoryRemoveService,
  trainingLibraryLoadService,
  trainingLibraryState,
  trainingRangeLoadService,
  trainingRefreshService,
  trainingUploadService,
} from '@ridrs/contracts';
import { accountSessions, startUpload } from '@ridrs/remote-provider';
import { connect, disconnect } from './account.ts';
import { lastSources, libraryExcluded, setSources } from './cache.ts';
import { removeActivity, writeCalendar } from './calendar.ts';
import { startUp } from './load.ts';
import { accountMailbox } from './mailbox.ts';
import { type Env, SERVICE } from './model.ts';
import { writeProfile } from './profile.ts';
import { uploadActivity } from './upload.ts';
import { workQueue } from './work-queue.ts';

/**
 * The rider's intervals.icu account, athlete profile and plan (ADR 0048, 0075, 0077). Signs in with PKCE as a public client,
 * keeps the token in `storage.secrets`, and loads the athlete and the planned cycling workouts
 * at start, after a saved ride and on request. The account, the plan and every upload are app
 * state beside the bus (ADR 0068): the keys `intervals.icu` of `training.account`, of the
 * athlete profile and of the calendar (the data types of ADR 0075, which the rider chooses a
 * source of), and a ride's session id in `training.upload`; the token never is. Connect,
 * disconnect, refresh and upload are services that answer once the work started: none of them
 * is recorded, so a continued ride never does them again. The last plan is cached in app files
 * for a start without network. Every request goes through the gateway (ADR 0078).
 */
export default definePlugin({
  start(ctx) {
    const begin = accountSessions(ctx, SERVICE);
    function open() {
      const session = begin();
      const env: Env = {
        ...session,
        held: { ftpField: 'ftp', libraryDocs: {}, links: {} },
        uncertain: new Set(),
      };
      const queue = workQueue(env);
      const updates = accountMailbox(env, queue.want);
      return { env, queue, updates };
    }
    let current = open();
    let disconnecting: Promise<void> | undefined;
    ctx.services.provide(trainingConnectService, () => {
      const login = () => {
        if (
          ctx.signal.aborted ||
          ctx.state.get(trainingAccountState, SERVICE)?.state === 'connecting'
        )
          return;
        current = open();
        const { env, queue, updates } = current;
        setSources(env.ctx, 'loading');
        queue.run(() => connect(env, updates));
      };
      if (disconnecting) void disconnecting.then(login);
      else login();
      return {};
    });
    ctx.services.provide(trainingDisconnectService, () => {
      if (disconnecting) return {};
      current = open();
      const { env, updates } = current;
      disconnecting = disconnect(env, updates.mailbox)
        .catch((error: unknown) => {
          ctx.logger.error({ error }, 'intervals.icu: disconnecting failed');
        })
        .finally(() => {
          disconnecting = undefined;
        });
      return {};
    });
    ctx.services.provide(trainingUploadService, ({ sessionId, file, name }) => {
      const { env, updates } = current;
      startUpload(env.ctx, SERVICE, sessionId, () => {
        updates.sentExternalIds.add(linkIdOf(sessionId));
        return uploadActivity(env, sessionId, file, name);
      });
      return {};
    });
    ctx.services.provide(athleteProfileUpdateService, ({ key: _key, ...change }) =>
      writeProfile(current.env, change),
    );

    ctx.services.provide(trainingCalendarPlanService, ({ key: _key, ...plan }) =>
      writeCalendar(current.env, { plan }),
    );
    ctx.services.provide(trainingCalendarMoveService, ({ key: _key, ...move }) =>
      writeCalendar(current.env, { move }),
    );
    ctx.services.provide(trainingCalendarRemoveService, ({ key: _key, ...remove }) =>
      writeCalendar(current.env, { remove }),
    );
    ctx.services.provide(trainingHistoryRemoveService, ({ id }) => removeActivity(current.env, id));

    ctx.services.provide(trainingRefreshService, () => {
      current.queue.refresh();
      return {};
    });
    ctx.services.provide(trainingLibraryLoadService, () => {
      if (!libraryExcluded(current.env.ctx)) current.queue.want(['library']);
      return {};
    });
    // Left out, the library steps back; included again, it is offered again as it was.
    ctx.state.watch(dataLibrarySourcesState, () => {
      const last = lastSources.get(current.env.ctx);
      if (last) {
        setSources(...last);
      }
    });
    // The libraries of other providers: a changed workout updates its entries planned here.
    ctx.state.watch(trainingLibraryState, ({ changed }) => {
      if (changed.some((key) => key !== SERVICE)) {
        current.queue.follow();
      }
    });

    ctx.services.provide(trainingRangeLoadService, ({ oldest, newest }) => {
      current.queue.range(oldest, newest);
      return {};
    });
    // A saved ride may complete a planned workout: read the plan again once one is saved. The
    // first delivery is every ride of the run so far; the plan loads at start anyway.
    let first = true;
    ctx.state.watch(recordingRideState, ({ entries, changed }) => {
      const saved = changed.some((key) => entries.get(key)?.state === 'saved');
      if (!first && saved) {
        current.queue.want(['events'], true);
      }
      first = false;
    });

    const { env, queue, updates } = current;
    setSources(env.ctx, 'loading');
    queue.run(async () => {
      await startUp(env, queue.want);
      await updates.pickUp();
      await updates.syncSocket();
    });
  },
});
