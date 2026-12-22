// SPDX-License-Identifier: AGPL-3.0-or-later

import { netWebSocketCapability } from '@ridrs/contracts';
import { createMailbox, createMailboxSocket, holds, mailboxConfig } from '@ridrs/remote-provider';
import { keep } from './cache.ts';
import { linkedWorkouts } from './calendar.ts';
import { type Applied, interpret, newApplied, RIDE_FIELDS } from './mailbox-events.ts';
import { CLIENT_ID, type Env, planWindow, type Resource, TOKEN_KEY } from './model.ts';

export function accountMailbox(
  env: Env,
  want: (resources: readonly Resource[], force?: boolean) => void,
) {
  const { ctx, secrets, files, http } = env;
  const mailbox = createMailbox({
    http,
    secrets,
    files,
    logger: ctx.logger,
    nowSeconds: () => Math.floor(Date.now() / 1000),
  });
  const applied = newApplied();
  /** The session ids this device uploaded as `external_id`: their echo from the mailbox is not news. */
  const sentExternalIds = new Set<string>();
  /** Fetches what the mailbox holds, applies it, and acknowledges it. Silent when the relay is not there. */
  let mailboxWork: Promise<unknown> = Promise.resolve();
  const pickUp = (): Promise<void> => {
    const work = mailboxWork.then(async () => {
      if (ctx.signal.aborted) return;
      const picked = await mailbox.pickup();
      if (!picked || ctx.signal.aborted) {
        return;
      }
      await applyMailbox(
        env,
        picked.events,
        { clientId: CLIENT_ID, externalIds: sentExternalIds },
        applied,
        want,
      );
      if (picked.next > (await mailbox.cursor())) {
        await mailbox.acknowledge(picked.next);
      }
    });
    mailboxWork = work.catch((error: unknown) =>
      ctx.logger.warn({ error }, 'mailbox: pickup failed'),
    );
    return mailboxWork as Promise<void>;
  };

  // The socket is a fast path beside the pickup; without the capability there is none (ADR 0079).
  const webSocket = ctx.capabilities.find(netWebSocketCapability);
  const socket = webSocket
    ? createMailboxSocket({
        socket: webSocket,
        url: async () => {
          const query = await mailbox.signSocketQuery();
          return query
            ? `${mailboxConfig.baseUrl.replace(/^http/, 'ws')}/updates/ws?${query}`
            : undefined;
        },
        // The same path as a pickup: opened, checked, applied once (by cursor), acknowledged.
        onEvent: async (raw) => {
          mailboxWork = mailboxWork.then(async () => {
            const opened = await mailbox.open(raw);
            if (ctx.signal.aborted || !opened || opened.cursor <= (await mailbox.cursor())) {
              return;
            }
            await applyMailbox(
              env,
              [opened],
              { clientId: CLIENT_ID, externalIds: sentExternalIds },
              applied,
              want,
            );
            await mailbox.keepCursor(opened.cursor);
            if (!socket?.ack(opened.cursor)) {
              await mailbox.acknowledge(opened.cursor);
            }
          });
          await mailboxWork;
        },
        catchUp: pickUp,
        onInvalid: () => mailbox.checkRegistration(),
        logger: ctx.logger,
      })
    : undefined;
  /** The socket lives while the account is connected and the device registered. */
  const syncSocket = async () => {
    const token = await secrets.get(TOKEN_KEY).catch(() => undefined);
    if (token && (await mailbox.registered()) && !ctx.signal.aborted) {
      socket?.start();
    } else {
      socket?.stop();
    }
  };
  // A hidden webview closes the socket. Returning reopens it and catches up.
  const page = globalThis.document;
  function visibilityChanged() {
    if (page.hidden) socket?.stop();
    else void syncSocket();
  }
  page?.addEventListener('visibilitychange', visibilityChanged);
  ctx.signal.addEventListener(
    'abort',
    () => {
      socket?.stop();
      page?.removeEventListener('visibilitychange', visibilityChanged);
    },
    { once: true },
  );
  return { mailbox, socket, pickUp, syncSocket, sentExternalIds };
}
/**
 * Takes over what the mailbox reported (ADR 0079): planned events change the calendar at once, an
 * FTP in the payload changes the profile, and what the payload cannot say is read again, together
 * (one piece of work for a whole batch). Nothing here sends a request by itself.
 */
async function applyMailbox(
  env: Env,
  events: Parameters<typeof interpret>[0],
  own: Parameters<typeof interpret>[1],
  applied: Applied,
  want: (resources: readonly Resource[], force?: boolean) => void,
): Promise<void> {
  const effects = interpret(events, own, applied);
  const cache = env.held.cache;
  if (cache) {
    let next = cache;
    const { events: changed, deleted } = effects.calendar;
    if (changed.length > 0 || deleted.length > 0) {
      const incoming = linkedWorkouts(env, changed, false);
      // An event that is no longer a planned ride (another category or sport) leaves the calendar too.
      const replaced = new Set([...deleted, ...changed.map((entry) => String(entry.id))]);
      const kept = holds(planWindow(env.ctx.clock.now()), cache.spans ?? []);
      next = {
        ...next,
        workouts: [...cache.workouts.filter((workout) => !replaced.has(workout.id)), ...incoming]
          .filter((workout) => kept(workout.date))
          .sort((a, b) => a.date.localeCompare(b.date)),
      };
    }
    if (effects.settings) {
      const { athlete, ftpField: field, heartRateTop: top } = effects.settings;
      const rest = Object.fromEntries(
        Object.entries(next.athlete).filter(
          ([key]) => !(RIDE_FIELDS as readonly string[]).includes(key),
        ),
      );
      env.held.ftpField = field;
      if (top !== undefined) {
        env.held.heartRateTop = top;
      }
      next = {
        ...next,
        athlete: { ...rest, ...athlete },
        ftpField: field,
        ...(top !== undefined ? { heartRateTop: top } : {}),
      };
    }
    if (next !== cache) {
      await keep(env, next);
    }
  }
  const stale: Resource[] = [
    ...(effects.refreshAthlete ? (['athlete'] as const) : []),
    ...(effects.refreshSettings ? (['settings'] as const) : []),
    ...(effects.refreshEvents ? (['events'] as const) : []),
  ];
  if (stale.length > 0) {
    want(stale, true);
  }
}
