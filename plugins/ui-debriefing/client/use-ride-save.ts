// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  exportFitEnsureService,
  recordingDeleteService,
  recordingRenameService,
  rideDataScreenshotService,
  rideScreenshotDeleteService,
  type TrainingUpload,
  trainingAccountState,
  trainingUploadService,
  trainingUploadState,
  uploadKey,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRideSave, type SaveDraft, type SaveOutcome } from './ride-save.ts';

/** Arm the observer before dispatch. The first snapshot may contain a previous
 * failure. Only a change to this destination and ride can finish a new attempt. */
function upload(
  ctx: UiContext,
  signal: AbortSignal,
  service: string,
  sessionId: string,
  file: string,
  name?: string,
): Promise<TrainingUpload> {
  const key = uploadKey(service, sessionId);
  let stopStatus = () => {};
  let stopAccount = () => {};
  let cancel = () => {};
  const result = new Promise<TrainingUpload>((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    const disconnected = () =>
      resolve({ service, sessionId, state: 'failed', reason: 'not-connected' });
    let started = false;
    stopAccount = ctx.state.watch(trainingAccountState, ({ entries }) => {
      const account = entries.get(service);
      if (started || account?.state === 'connecting') return;
      if (account?.state !== 'connected') {
        disconnected();
        return;
      }
      started = true;
      let first = true;
      stopStatus = ctx.state.watch(trainingUploadState, ({ entries, changed }) => {
        const status = entries.get(key);
        if (first) {
          first = false;
          if (status?.state === 'uploaded') {
            resolve(status);
            return;
          }
          if (status?.state !== 'uploading') {
            ctx
              .call(trainingUploadService, {
                key: service,
                sessionId,
                file,
                ...(name ? { name } : {}),
              })
              .catch(reject);
          }
          return;
        }
        if (!changed.includes(key)) return;
        if (!status) disconnected();
        else if (status.state !== 'uploading') resolve(status);
      });
    });
  });
  return result.finally(() => {
    stopAccount();
    stopStatus();
    signal.removeEventListener('abort', cancel);
  });
}

function coordinator(ctx: UiContext, sessionId: string, signal: AbortSignal) {
  return createRideSave(
    sessionId,
    {
      rename: (key, name) => ctx.call(recordingRenameService, { key, name }),
      delete: (key) => ctx.call(recordingDeleteService, { key }),
      ensureFit: (id) => ctx.call(exportFitEnsureService, { sessionId: id }),
      saveData: (startedAt, data) => ctx.call(rideDataScreenshotService, { startedAt, data }),
      discard: (file) => ctx.call(rideScreenshotDeleteService, { file }),
      upload: (service, id, file, name) => upload(ctx, signal, service, id, file, name),
    },
    signal,
  );
}

type Operation = 'save' | 'delete';
type Attempt = { readonly sessionId: string; readonly action: Operation };

/** React owns the lifetime of the dialog. Start once the requested ride is sealed,
 * using its final metrics for the data screenshot. */
export function useRideSave(
  ctx: UiContext,
  sessionId: string | undefined,
  recording: 'pending' | 'saved' | 'failed' | 'missing',
  draft: SaveDraft,
) {
  const lifetime = useRef<
    { run: ReturnType<typeof coordinator>; signal: AbortSignal; handled?: Attempt } | undefined
  >(undefined);
  const [attempt, setAttempt] = useState<Attempt>();
  const operation = attempt?.sessionId === sessionId ? attempt?.action : undefined;
  const [outcome, setOutcome] = useState<SaveOutcome>();
  useLayoutEffect(() => {
    setAttempt(undefined);
    setOutcome(undefined);
    if (!sessionId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    lifetime.current = { run: coordinator(ctx, sessionId, signal), signal };
    return () => {
      controller.abort();
      lifetime.current = undefined;
    };
  }, [ctx, sessionId]);

  useEffect(() => {
    const current = lifetime.current;
    if (
      !current ||
      !attempt ||
      current.handled === attempt ||
      !operation ||
      recording === 'pending'
    )
      return;
    if (recording !== 'saved') {
      setAttempt(undefined);
      return;
    }
    current.handled = attempt;
    void current
      .run(operation === 'delete' ? 'delete' : draft)
      .then((result) => {
        if (current.signal.aborted) return;
        setAttempt(undefined);
        if (!result.problem && !result.images.length && !result.failed.length) ctx.navigate('main');
        else setOutcome(result);
      })
      .catch((error: unknown) => {
        if (current.signal.aborted) return;
        setAttempt(undefined);
        setOutcome({ problem: operation === 'delete' ? 'delete' : 'save', images: [], failed: [] });
        ctx.logger.warn('Saving the ride failed', error);
      });
  });
  return {
    operation,
    outcome,
    request: (action: Operation) => {
      if (operation || !sessionId) return;
      setOutcome(undefined);
      setAttempt({ sessionId, action });
    },
  };
}
