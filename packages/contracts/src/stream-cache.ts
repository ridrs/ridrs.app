// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineCapability } from './capabilities.ts';
import { defineService } from './services.ts';

/**
 * The cache of streamed videos on the device (ADR 0178): `bytes` it holds, and its `limit` in
 * bytes, over which the videos read longest ago leave it, never one being streamed.
 */
export const streamCacheSchema = z
  .object({
    bytes: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
  })
  .strict();

export type StreamCacheUsage = z.infer<typeof streamCacheSchema>;

/** The cache of streamed videos, where the media storage keeps one (the native app). */
export interface StreamCache {
  read(): Promise<StreamCacheUsage>;
  /** Sets the limit, kept for the next start, and makes room under it at once. */
  setLimit(bytes: number): Promise<void>;
  /** Removes every video from the cache but those being streamed. */
  clear(): Promise<void>;
}

export const streamCacheCapability = defineCapability<
  StreamCache,
  'single',
  'storage.stream-cache'
>('storage.stream-cache', { cardinality: 'single' });

/** The only key of `storage.stream-cache`. */
export const STREAM_CACHE_KEY = 'streams';

/** The cache of streamed videos; absent where the storage keeps none. */
export const streamCacheState = defineState('storage.stream-cache', streamCacheSchema);

/**
 * Changes the cache of streamed videos: a new `limit`, or `clear` it; with neither, reads it anew.
 * Answers once it is done, and the state says what the cache holds now.
 */
export const streamCacheSetService = defineService('storage.set-stream-cache', {
  request: z
    .object({ limit: z.number().int().positive().optional(), clear: z.literal(true).optional() })
    .strict(),
  response: z.object({}).strict(),
});
