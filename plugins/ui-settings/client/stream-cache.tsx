// SPDX-License-Identifier: AGPL-3.0-or-later

import { STREAM_CACHE_KEY, streamCacheSetService, streamCacheState } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { messages } from './i18n/index.ts';

const GB = 1_000_000_000;

/**
 * The cache of streamed videos (ADR 0178): what it holds of its limit, the limit in GB and Clear
 * cache. Read anew each time the settings open. Absent where the storage keeps no cache.
 */
export function StreamCacheSection({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages).streamCache;
  const language = useLanguage(ctx);
  const cache = useStateEntries(ctx, streamCacheState).get(STREAM_CACHE_KEY);
  const [refusal, setRefusal] = useState<string>();
  const [limit, setLimit] = useState<string>();
  const present = cache !== undefined;
  const call = (request: { limit?: number; clear?: true }) => {
    setRefusal(undefined);
    return ctx
      .call(streamCacheSetService, request)
      .catch((error: unknown) =>
        setRefusal(error instanceof Error ? error.message : String(error)),
      );
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when the section shows.
  useEffect(() => {
    if (present) void call({});
  }, [present]);
  if (!cache) return null;
  const gb = (bytes: number) =>
    text.gb((bytes / GB).toLocaleString(language, { maximumFractionDigits: 1 }));
  /** Sets the limit the field holds, where it is one and another than before. */
  const commit = (entered: string) => {
    const value = Number(entered);
    setLimit(undefined);
    if (Number.isFinite(value) && value >= 1 && Math.round(value * GB) !== cache.limit) {
      void call({ limit: Math.round(value * GB) });
    }
  };
  return (
    <section className="pv-section st-card" data-stream-cache>
      <h2>{text.title}</h2>
      <p className="pv-muted">{text.intro}</p>
      <div className="pv-row">
        <span data-stream-cache-usage>{text.usage(gb(cache.bytes), gb(cache.limit))}</span>
      </div>
      <div className="pv-row">
        <label>
          {text.limit}{' '}
          <input
            type="number"
            min={1}
            step={1}
            value={limit ?? String(Math.round(cache.limit / GB))}
            onChange={(event) => setLimit(event.target.value)}
            onBlur={(event) => commit(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit(event.currentTarget.value);
            }}
            style={{ width: 80 }}
          />
        </label>
        <button type="button" className="pv-button" onClick={() => void call({ clear: true })}>
          {text.clear}
        </button>
      </div>
      {refusal ? <p role="status">{refusal}</p> : null}
    </section>
  );
}
