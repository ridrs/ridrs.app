// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ExportFit, TrainingAccount, TrainingUpload } from '@ridrs/contracts';
import { prepareUpload } from './prepare-upload.ts';

export interface SaveDraft {
  readonly rename?: string;
  readonly title?: string;
  readonly dataImage?: { readonly startedAt: number; render(): string };
  readonly discard: readonly string[];
  readonly targets: readonly string[];
}

interface Actions {
  rename(sessionId: string, name: string): Promise<unknown>;
  saveData(startedAt: number, data: string): Promise<{ file: string }>;
  discard(file: string): Promise<unknown>;
  ensureFit(sessionId: string): Promise<ExportFit>;
  upload(service: string, sessionId: string, file: string, name?: string): Promise<TrainingUpload>;
  delete(sessionId: string): Promise<unknown>;
}

export interface SaveOutcome {
  readonly problem?: 'rename' | 'fit' | 'images' | 'delete' | 'save';
  readonly images: readonly string[];
  readonly failed: readonly TrainingUpload[];
}

export function uploadTargets(
  accounts: readonly TrainingAccount[],
  enabled: (service: string) => boolean,
  previous: (service: string) => TrainingUpload | undefined,
) {
  return accounts.filter(
    ({ state, service }) =>
      enabled(service) &&
      (state === 'connected' || state === 'connecting' || previous(service) !== undefined),
  );
}

/** The recording has sealed. A dialog owns one coordinator per ride. Each retry
 * uses a new selection, keeping the effects that already succeeded. */
export function createRideSave(sessionId: string, actions: Actions, signal: AbortSignal) {
  const discarded = new Set<string>();
  const uploaded = new Set<string>();
  let dataTitle: string | undefined;
  let dataFile: string | undefined;
  let renamed: string | undefined;
  let running: Promise<SaveOutcome> | undefined;

  async function save(draft: SaveDraft): Promise<SaveOutcome> {
    const images: string[] = [];
    const pending = draft.targets.filter((service) => !uploaded.has(service));
    const prepared = await prepareUpload(
      sessionId,
      draft.rename === renamed ? undefined : draft.rename,
      {
        rename: async (key, name) => {
          await actions.rename(key, name);
          renamed = name;
        },
        persistImages: async () => {
          signal.throwIfAborted();
          const data = draft.dataImage;
          if (data && (!dataFile || dataTitle !== draft.title)) {
            try {
              const saved = await actions.saveData(data.startedAt, data.render());
              dataFile = saved.file;
              dataTitle = draft.title;
            } catch {
              images.push('data');
            }
          } else if (!data && dataFile) {
            try {
              await actions.discard(dataFile);
              dataFile = undefined;
            } catch {
              images.push('data');
            }
          }
          await Promise.all(
            draft.discard
              .filter((file) => !discarded.has(file))
              .map(async (file) => {
                try {
                  await actions.discard(file);
                  discarded.add(file);
                } catch {
                  images.push(file);
                }
              }),
          );
        },
        ensureFit: pending.length
          ? (key) => {
              signal.throwIfAborted();
              return actions.ensureFit(key);
            }
          : undefined,
      },
    );
    signal.throwIfAborted();
    if (prepared.state === 'failed') return { problem: prepared.step, images, failed: [] };
    if (prepared.state === 'local') return { images, failed: [] };
    const results = await Promise.all(
      pending.map(async (service): Promise<TrainingUpload> => {
        try {
          const result = await actions.upload(service, sessionId, prepared.file, draft.title);
          if (
            result.service === service &&
            result.sessionId === sessionId &&
            result.state !== 'uploading'
          ) {
            if (result.state === 'uploaded') uploaded.add(service);
            return result;
          }
        } catch {
          /* A refused service call fails only this destination. */
        }
        return { service, sessionId, state: 'failed', reason: 'unreachable' };
      }),
    );
    return { images, failed: results.filter((result) => result.state === 'failed') };
  }

  async function remove(): Promise<SaveOutcome> {
    try {
      await actions.delete(sessionId);
      return { images: [], failed: [] };
    } catch {
      return { problem: 'delete', images: [], failed: [] };
    }
  }
  return (draft: SaveDraft | 'delete') => {
    signal.throwIfAborted();
    running ??= (draft === 'delete' ? remove() : save(draft)).finally(() => {
      running = undefined;
    });
    return running;
  };
}
