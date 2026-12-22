// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AppFiles,
  definePlugin,
  type ExportFit,
  exportFitEnsureService,
  exportFitState,
  recordingRideState,
  storageAppFilesCapability,
} from '@ridrs/contracts';
import { buildActivity, encodeActivity } from '@ridrs/fit';
import { fitPathFor, readRecording } from '@ridrs/recording';

/** A restart reuses the file. The CLI runs the same three calls for a new export. */
async function exportRide(
  storage: AppFiles,
  sessionId: string,
  recording: string,
): Promise<ExportFit> {
  const file = fitPathFor(recording);
  const directory = file.slice(0, file.lastIndexOf('/'));
  const existing = (await storage.list(directory)).find((entry) => entry.path === file);
  if (existing) return { sessionId, file, bytes: existing.bytes };
  const activity = buildActivity(await readRecording(await storage.read(recording)));
  const bytes = encodeActivity(activity);
  await storage.write(file, bytes);
  return { sessionId, file, bytes: bytes.length, records: activity.records.length };
}

export default definePlugin({
  start(ctx) {
    const storage = ctx.capabilities.get(storageAppFilesCapability);
    const jobs = new Map<string, Promise<ExportFit | undefined>>();
    // Retain the source of a failed rename for a retry or a subsequent delete.
    const unpublished = new Map<string, ExportFit>();
    const current = (sessionId: string) => ctx.state.get(recordingRideState, sessionId);

    // Re-read the authoritative ride after each write. A rename or delete can arrive
    // even while the previous name is still being written (ADR 0269).
    async function reconcile(sessionId: string): Promise<ExportFit | undefined> {
      let fit = unpublished.get(sessionId) ?? ctx.state.get(exportFitState, sessionId);
      try {
        while (!ctx.signal.aborted) {
          const ride = current(sessionId);
          if (!ride?.file || ride.state === 'failed') return;
          const file = fitPathFor(ride.file);
          if (ride.state === 'deleted') {
            if (fit && fit.file !== file) await storage.remove(fit.file);
            await storage.remove(file);
            unpublished.delete(sessionId);
            return;
          }
          if (fit?.file === file) {
            unpublished.delete(sessionId);
            if (!ctx.state.get(exportFitState, sessionId))
              ctx.state.set(exportFitState, sessionId, fit);
            return fit;
          }
          try {
            if (fit) {
              unpublished.set(sessionId, fit);
              // Only the name changed. Reuse the sealed activity bytes.
              const bytes = await storage.read(fit.file);
              await storage.write(file, bytes);
              await storage.remove(fit.file);
              fit = { ...fit, file };
            } else {
              fit = await exportRide(storage, sessionId, ride.file);
            }
          } catch (error) {
            if (ctx.signal.aborted) return;
            const latest = current(sessionId);
            if (latest?.state !== 'saved' || latest.file !== ride.file) continue;
            throw error;
          }
        }
      } finally {
        jobs.delete(sessionId);
      }
    }

    function ensure(sessionId: string) {
      const job = jobs.get(sessionId);
      if (job) return job;
      // Register before reconciliation can finish, including an already available file.
      const next = Promise.resolve().then(() => reconcile(sessionId));
      jobs.set(sessionId, next);
      return next;
    }

    ctx.state.watch(recordingRideState, ({ entries, changed }) => {
      for (const key of changed) {
        const ride = entries.get(key);
        const existing = ctx.state.get(exportFitState, key);
        if (
          existing &&
          (ride?.state !== 'saved' || !ride.file || existing.file !== fitPathFor(ride.file))
        ) {
          unpublished.set(key, existing);
          ctx.state.remove(exportFitState, key);
        }
        if (!ride?.file || ride.state === 'failed' || jobs.has(key)) continue;
        void ensure(key).catch((error: unknown) => {
          if (ctx.signal.aborted) return;
          const file = current(key)?.file ?? ride.file;
          ctx.reportDiagnostic(
            'fit-export-failed',
            `The FIT export of "${file}" failed: ${error instanceof Error ? error.message : String(error)}`,
            { file },
          );
        });
      }
    });

    ctx.services.provide(exportFitEnsureService, async ({ sessionId }) => {
      const fit = await ensure(sessionId);
      if (!fit) throw new Error(`Ride ${sessionId} has no saved recording to export`);
      return fit;
    });
  },
});
