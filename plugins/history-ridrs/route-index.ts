// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AppFiles,
  type CompletedWorkout,
  type PluginContext,
  type RideWorld,
  rideWorldSchema,
  trainingHistoryRoutesService,
} from '@ridrs/contracts';
import { gunzip, isGzip, worldsOfText } from '@ridrs/recording';

const PATH = 'training/route-history-v1.json';

/** A disposable cache of sealed files. The live listing alone decides which rides still exist. */
async function cachedRoutes(storage: AppFiles): Promise<Map<string, RideWorld[]>> {
  const cache = new Map<string, RideWorld[]>();
  try {
    const saved = JSON.parse(new TextDecoder().decode(await storage.read(PATH)));
    const schema = rideWorldSchema.array();
    for (const [file, value] of Object.entries(saved)) {
      const parsed = schema.safeParse(value);
      if (parsed.success) cache.set(file, parsed.data);
    }
  } catch {
    // First search, or an unreadable cache. Rebuild from the recordings.
  }
  return cache;
}

/** Index on demand, one recording at a time. Never block startup or the search dialog. */
export function provideRouteIndex(
  ctx: PluginContext,
  storage: AppFiles,
  files: ReadonlyMap<string, string>,
  rides: Map<string, CompletedWorkout>,
  publish: () => void,
) {
  let indexing = false;
  const index = async () => {
    const cache = await cachedRoutes(storage);
    const current = new Map<string, RideWorld[]>();
    for (const [id, file] of files) {
      if (ctx.signal.aborted) return;
      let worlds = rides.get(id)?.worlds ?? cache.get(file);
      if (!worlds) {
        try {
          const bytes = await storage.read(file);
          worlds = worldsOfText(
            new TextDecoder().decode(isGzip(bytes) ? await gunzip(bytes) : bytes),
          );
        } catch (error) {
          ctx.logger.warn({ error, file }, 'Cannot index the routes of this ride');
          continue;
        }
      }
      const ride = rides.get(id);
      if (!ride || files.get(id) !== file) continue;
      current.set(file, worlds);
      rides.set(id, { ...ride, worlds });
    }
    if (ctx.signal.aborted) return;
    publish();
    if (cache.size !== current.size || [...current.keys()].some((file) => !cache.has(file))) {
      await storage.replace(
        PATH,
        new TextEncoder().encode(JSON.stringify(Object.fromEntries(current))),
      );
    }
  };
  ctx.services.provide(trainingHistoryRoutesService, () => {
    if (!indexing) {
      indexing = true;
      void index()
        .catch((error: unknown) => ctx.logger.warn({ error }, 'Cannot cache route history'))
        .finally(() => {
          indexing = false;
        });
    }
    return {};
  });
}
