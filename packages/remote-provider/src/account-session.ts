// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AppFiles,
  type HttpClient,
  netHttpCapability,
  type PluginContext,
  type PluginStateContext,
  type Secrets,
  storageAppFilesCapability,
  storageSecretsCapability,
  trainingUploadState,
  uploadKey,
} from '@ridrs/contracts';
import { createGateway, type Gateway } from './gateway.ts';

export type AccountContext = Pick<PluginContext, 'signal' | 'clock' | 'logger' | 'capabilities'> & {
  state: Omit<PluginStateContext, 'watch'>;
};

export interface AccountSession {
  ctx: AccountContext;
  secrets: Secrets;
  files: AppFiles;
  gateway: Gateway;
  http: HttpClient;
}

/** Keep pacing across accounts. Retiring a session releases the queue even when a
 * transport cannot cancel its request. Late replies cannot publish or touch storage. */
export function accountSessions(host: PluginContext, service: string) {
  const net = host.capabilities.get(netHttpCapability);
  const store = host.capabilities.get(storageSecretsCapability);
  const disk = host.capabilities.get(storageAppFilesCapability);
  const gateway = createGateway({ http: net, now: Date.now, logger: host.logger, service });
  let active: AbortController | undefined;
  host.signal.addEventListener('abort', () => active?.abort(), { once: true });
  // A started local write cannot be cancelled. Cleanup and the next account read
  // go behind it, never behind an old network request.
  let writes = Promise.resolve();

  return function begin(): AccountSession {
    if (active) {
      active.abort();
      for (const [key, upload] of host.state.entries(trainingUploadState)) {
        if (upload.service === service) host.state.remove(trainingUploadState, key);
      }
    }
    active = new AbortController();
    const { signal } = active;
    const write = (work: () => Promise<void>) => {
      const result = writes.then(() => {
        signal.throwIfAborted();
        return work();
      });
      writes = result.catch(() => undefined);
      return result;
    };
    async function read<T>(work: () => Promise<T>) {
      await writes;
      signal.throwIfAborted();
      const value = await work();
      signal.throwIfAborted();
      return value;
    }
    const ctx: AccountContext = {
      signal,
      clock: host.clock,
      logger: host.logger,
      capabilities: host.capabilities,
      state: {
        get: (topic, key) => host.state.get(topic, key),
        entries: (topic) => host.state.entries(topic),
        set: (topic, key, value) => {
          if (!signal.aborted) host.state.set(topic, key, value);
        },
        remove: (topic, key) => {
          if (!signal.aborted) host.state.remove(topic, key);
        },
      },
    };
    return {
      ctx,
      gateway: {
        counts: gateway.counts,
        request: (purpose, request) => gateway.request(purpose, request, signal),
      },
      http: {
        request: async (request) => {
          signal.throwIfAborted();
          const response = await net.request(request);
          signal.throwIfAborted();
          return response;
        },
      },
      secrets: {
        get: (key) => read(() => store.get(key)),
        set: (key, value) => write(() => store.set(key, value)),
        remove: (key) => write(() => store.remove(key)),
      },
      files: {
        read: (path) => read(() => disk.read(path)),
        list: (path) => read(() => disk.list(path)),
        write: (path, bytes) => write(() => disk.write(path, bytes)),
        replace: (path, bytes) => write(() => disk.replace(path, bytes)),
        append: (path, text) => write(() => disk.append(path, text)),
        sync: (path) => write(() => disk.sync(path)),
        remove: (path) => write(() => disk.remove(path)),
      },
    };
  };
}

/** A rapid second press joins the running upload. The terminal state is kept
 * until a deliberate retry or an account change. */
export function startUpload(
  ctx: AccountContext,
  service: string,
  sessionId: string,
  send: () => Promise<void>,
) {
  const key = uploadKey(service, sessionId);
  const previous = ctx.state.get(trainingUploadState, key);
  if (previous?.state === 'uploaded' || previous?.state === 'uploading') return;
  ctx.state.set(trainingUploadState, key, { service, sessionId, state: 'uploading' });
  void send().catch((error: unknown) => {
    if (ctx.signal.aborted) return;
    ctx.logger.warn({ error, service }, 'Upload failed');
    ctx.state.set(trainingUploadState, key, {
      service,
      sessionId,
      state: 'failed',
      reason: 'unreachable',
    });
  });
}
