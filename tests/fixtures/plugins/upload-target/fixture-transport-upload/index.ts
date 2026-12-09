// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  storageAppFilesCapability,
  trainingAccountState,
  trainingConnectService,
  trainingDisconnectService,
  trainingUploadService,
  trainingUploadState,
} from '@ridrs/contracts';

export interface UploadFixtureState {
  connected: boolean;
  reachable: boolean;
  rejectToken: boolean;
  uploads: Array<{
    readonly sessionId: string;
    readonly file: string;
    readonly bytes: number;
    readonly name?: string;
  }>;
}

export const UPLOAD_FIXTURE_SYMBOL = Symbol.for('ridrs.fixture.upload-target');

export function getUploadFixtureState(): UploadFixtureState {
  const globals = globalThis as Record<symbol, unknown>;
  if (!globals[UPLOAD_FIXTURE_SYMBOL]) {
    globals[UPLOAD_FIXTURE_SYMBOL] = {
      connected: true,
      reachable: true,
      rejectToken: false,
      uploads: [],
    } satisfies UploadFixtureState;
  }
  return globals[UPLOAD_FIXTURE_SYMBOL] as UploadFixtureState;
}

const SERVICE = 'fixture-upload';
const LABEL = 'Fixture log';

export default definePlugin({
  start(ctx) {
    const files = ctx.capabilities.get(storageAppFilesCapability);
    const state = getUploadFixtureState();

    const setAccount = () => {
      ctx.state.set(
        trainingAccountState,
        SERVICE,
        state.connected
          ? { service: SERVICE, label: LABEL, state: 'connected', athleteName: 'Alex Rider' }
          : { service: SERVICE, label: LABEL, state: 'disconnected' },
      );
    };

    setAccount();

    ctx.services.provide(trainingConnectService, () => {
      state.connected = true;
      state.rejectToken = false;
      setAccount();
      return {};
    });

    ctx.services.provide(trainingDisconnectService, () => {
      state.connected = false;
      setAccount();
      return {};
    });

    ctx.services.provide(trainingUploadService, async ({ sessionId, file, name }) => {
      const key = `${SERVICE}:${sessionId}`;
      ctx.state.set(trainingUploadState, key, { service: SERVICE, sessionId, state: 'uploading' });
      if (!state.reachable) {
        ctx.state.set(trainingUploadState, key, {
          service: SERVICE,
          sessionId,
          state: 'failed',
          reason: 'unreachable',
        });
        return {};
      }
      if (state.rejectToken) {
        state.connected = false;
        ctx.state.set(trainingAccountState, SERVICE, {
          service: SERVICE,
          label: LABEL,
          state: 'failed',
          reason: 'token-rejected',
        });
        ctx.state.set(trainingUploadState, key, {
          service: SERVICE,
          sessionId,
          state: 'failed',
          reason: 'token-rejected',
        });
        return {};
      }
      const bytes = (await files.read(file)).byteLength;
      state.uploads.push({
        sessionId,
        file,
        bytes,
        ...(name === undefined ? {} : { name }),
      });
      ctx.state.set(trainingUploadState, key, { service: SERVICE, sessionId, state: 'uploaded' });
      return {};
    });
  },
});
