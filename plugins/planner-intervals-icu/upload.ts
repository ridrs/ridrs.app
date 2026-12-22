// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type HttpResponse,
  linkIdOf,
  recordingRideState,
  type TrainingUpload,
  trainingUploadState,
  uploadKey,
} from '@ridrs/contracts';
import { localDate, RateLimited } from '@ridrs/remote-provider';
import { rateLimited, rejectToken } from './account-status.ts';
import { type Env, SERVICE, SITE, TOKEN_KEY } from './model.ts';

/**
 * Uploads a ride's FIT file as a done activity (`ACTIVITY:WRITE`). The session id goes along as
 * `external_id`; intervals.icu also knows a file it already has by its hash, so a second upload
 * creates no second activity. A rejected token is forgotten like on a load: the rider connects
 * again, which asks for the scope as well.
 */
export async function uploadActivity(
  env: Env,
  sessionId: string,
  file: string,
  name?: string,
): Promise<void> {
  const { ctx, gateway, secrets, files } = env;
  const upload = (state: TrainingUpload['state'], reason?: TrainingUpload['reason']) =>
    ctx.state.set(trainingUploadState, uploadKey(SERVICE, sessionId), {
      service: SERVICE,
      sessionId,
      state,
      ...(reason ? { reason } : {}),
    });

  const token = await secrets.get(TOKEN_KEY).catch(() => undefined);
  if (!token) {
    upload('failed', 'not-connected');
    return;
  }
  if (env.uncertain.has(sessionId)) {
    const started = ctx.state.get(recordingRideState, sessionId)?.startedAt ?? ctx.clock.now();
    const query = new URLSearchParams({
      oldest: localDate(started, -1),
      newest: localDate(started, 1),
    });
    try {
      const result = await gateway.request('history', {
        method: 'GET',
        url: `${SITE}/api/v1/athlete/0/activities?${query}`,
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      });
      if (result.status === 401 || result.status === 403) {
        await rejectToken(env);
        upload('failed', 'token-rejected');
        return;
      }
      const activities: unknown = result.status === 200 ? JSON.parse(result.body) : undefined;
      if (!Array.isArray(activities)) throw new Error('Could not verify the previous upload');
      env.uncertain.delete(sessionId);
      if (activities.some((entry) => entry?.external_id === linkIdOf(sessionId))) {
        upload('uploaded');
        return;
      }
    } catch (error) {
      if (error instanceof RateLimited) rateLimited(env);
      upload('failed', 'unreachable');
      return;
    }
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await files.read(file));
  } catch (error) {
    ctx.logger.warn({ error, file }, 'intervals.icu: the FIT file could not be read');
    upload('failed', 'rejected');
    return;
  }
  // The platform encodes the multipart body and its boundary.
  const form = new FormData();
  // A File carries its name itself; not every FormData keeps the name given to append.
  form.append(
    'file',
    new File([bytes], file.slice(file.lastIndexOf('/') + 1), { type: 'application/octet-stream' }),
  );
  const encoded = new Request(SITE, { method: 'POST', body: form });
  const body = new Uint8Array(await encoded.arrayBuffer());
  // The relay's links name a ride by this form of the session id (ADR 0079).
  const query = new URLSearchParams({ external_id: linkIdOf(sessionId) });
  if (name?.trim()) query.set('name', name.trim());
  let response: HttpResponse;
  try {
    response = await gateway.request('upload', {
      method: 'POST',
      url: `${SITE}/api/v1/athlete/0/activities?${query}`,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        'content-type': encoded.headers.get('content-type') ?? 'multipart/form-data',
      },
      body,
    });
  } catch (error) {
    if (error instanceof RateLimited) {
      rateLimited(env);
    } else {
      env.uncertain.add(sessionId);
    }
    upload('failed', 'unreachable');
    return;
  }
  if (response.status >= 500 || response.status === 408) {
    env.uncertain.add(sessionId);
    upload('failed', 'unreachable');
    return;
  }
  if (response.status === 200 || response.status === 201) {
    upload('uploaded');
    return;
  }
  if (response.status === 401 || response.status === 403) {
    await rejectToken(env);
    upload('failed', 'token-rejected');
    return;
  }
  ctx.logger.warn(
    { status: response.status, body: response.body },
    'intervals.icu: the upload was rejected',
  );
  upload('failed', 'rejected');
}
