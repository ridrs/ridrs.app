// SPDX-License-Identifier: AGPL-3.0-or-later

import { MEDIA_PLACE_KEY, mediaPlaceSetService, mediaPlaceState } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useState } from 'react';
import { messages } from './i18n/index.ts';

/**
 * Where downloaded videos and music lie (ADR 0131). A new place gets all media at once, as a job
 * of the jobs page. Absent where the storage cannot move its media.
 */
export function MediaPlaceSection({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages).mediaPlace;
  const place = useStateEntries(ctx, mediaPlaceState).get(MEDIA_PLACE_KEY);
  const [refusal, setRefusal] = useState<string>();
  const [asking, setAsking] = useState(false);
  if (!place) return null;
  const set = (action: 'choose' | 'device' | 'move-on') => {
    setRefusal(undefined);
    setAsking(true);
    ctx
      .call(mediaPlaceSetService, { action })
      .catch((error: unknown) => setRefusal(error instanceof Error ? error.message : String(error)))
      .finally(() => setAsking(false));
  };
  const busy = asking || place.moving;
  return (
    <section className="pv-section st-card" data-media-place>
      <h2>{text.title}</h2>
      <p className="pv-muted">{text.intro}</p>
      <div className="pv-row st-location">
        <span style={{ minWidth: 140 }}>{place.external ? text.folder : text.device}</span>
        <span data-media-place-path style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
          {place.path}
        </span>
      </div>
      <div className="pv-row">
        <button type="button" className="pv-button" disabled={busy} onClick={() => set('choose')}>
          {text.choose}
        </button>
        {place.external ? (
          <button type="button" className="pv-button" disabled={busy} onClick={() => set('device')}>
            {text.useDevice}
          </button>
        ) : null}
        {place.rest && !place.moving ? (
          <button
            type="button"
            className="pv-button"
            disabled={busy}
            onClick={() => set('move-on')}
          >
            {text.moveOn}
          </button>
        ) : null}
      </div>
      <div role="status">
        {place.connected ? null : <p>{text.notConnected}</p>}
        {place.moving ? <p className="pv-muted">{text.moving}</p> : null}
        {place.rest && !place.moving ? <p>{text.rest}</p> : null}
        {refusal ? <p>{refusal}</p> : null}
      </div>
    </section>
  );
}
