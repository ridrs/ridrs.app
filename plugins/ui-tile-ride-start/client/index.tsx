// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStartRequestedEvent,
  athleteProfileState,
  type Bicycle,
  DEFAULT_PROVIDER,
  dataSourceState,
  equipmentBicycleChangedEvent,
} from '@ridrs/contracts';
import { localizeNumber, type UiComponent, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { openBriefing } from './briefing.ts';
import { messages } from './i18n/index.ts';
import { RideSaved } from './ride-saved.tsx';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const PLAY = new URL('./assets/icons/play.svg', import.meta.url).href;

/** Drawn with the main screen's tokens (ADR 0058); the fallbacks keep it readable without them. */
const CSS = `
.rs-tile { display: flex; flex-direction: column; justify-content: flex-end; gap: 20px; height: 100%;
  min-height: 240px; max-width: 760px; padding: 28px 32px; border: 0;
  border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-edge); color: var(--ridrs-text);
  background: var(--ridrs-card); }
/* Over the picture behind the greeting the tile is glass: the navy card, letting the picture through.
   It keeps to the left of its row, so the picture shows beside it. */
@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)) {
  .rs-tile { background: linear-gradient(160deg, rgb(27 45 77 / .42), rgb(13 22 38 / .62));
    backdrop-filter: blur(14px) saturate(1.15); -webkit-backdrop-filter: blur(14px) saturate(1.15); }
}
.rs-eyebrow { margin: 0; color: var(--ridrs-text-muted); font-size: 14px; font-weight: 500;
  letter-spacing: .08em; text-transform: uppercase; }
.rs-title { margin: 4px 0 0; font-size: 32px; font-weight: 500; line-height: 1.15; }
.rs-text { margin: 8px 0 0; color: var(--ridrs-text-muted); font-size: 16px; }
.rs-start { display: inline-flex; align-items: center; gap: 12px; align-self: flex-start;
  padding: 16px 36px; border: 0; border-radius: var(--ridrs-radius); cursor: pointer;
  background: var(--ridrs-accent); color: var(--ridrs-accent-text);
  font: 500 22px var(--ridrs-font-text); }
.rs-play { width: 22px; height: 22px; background: currentColor;
  mask: url("${PLAY}") center / contain no-repeat; -webkit-mask: url("${PLAY}") center / contain no-repeat; }
.rs-tile [data-testid="ride-saved"], .rs-tile [data-testid="ride-not-saved"] { padding-top: 16px;
  border-top: 1px solid var(--ridrs-line); text-align: left !important; font-size: 15px !important; }
.rs-tile code { color: var(--ridrs-text-muted); }
.rs-riding { margin: 6px 0 0; color: var(--ridrs-text); font-size: 15px; font-weight: 500; }
`;

/**
 * Whether the athlete profile in use cannot be read and has no values to fall back on: the next
 * ride then uses the defaults (ADR 0075). Not so while there is no provider at all.
 */
function useProfileUnavailable(ctx: UiContext): boolean {
  const providers = useStateEntries(ctx, athleteProfileState);
  const chosen = useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider;
  const source = providers.get(chosen ?? DEFAULT_PROVIDER);
  return source?.status === 'unavailable' && source.data === undefined;
}

/** Start ride, the main action of the main screen, and what became of the last ride. */
function RideStartView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  // The bicycle the next ride is ridden with, from the garage (ADR 0060); none without one.
  const [bicycle, setBicycle] = useState<Bicycle>();
  useEffect(
    () => ctx.events.subscribe(equipmentBicycleChangedEvent, ({ payload }) => setBicycle(payload)),
    [ctx],
  );
  const profileUnavailable = useProfileUnavailable(ctx);
  return (
    <section className="rs-tile" aria-label={text.ride}>
      <style>{CSS}</style>
      <div>
        <p className="rs-eyebrow">{text.freeRide}</p>
        <h2 className="rs-title">{text.ready}</h2>
        <p className="rs-text">{text.about}</p>
        {bicycle ? (
          <p className="rs-riding" data-testid="riding">
            {text.riding(bicycle.name, localizeNumber(bicycle.mass.toFixed(1), language))}
          </p>
        ) : null}
        {profileUnavailable ? (
          <p className="rs-riding" data-testid="athlete-note">
            {text.profileUnavailable}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        className="rs-start"
        data-testid="start-ride"
        onClick={() => {
          // Every ride starts through the briefing, which asks for all of it from here.
          if (!openBriefing(ctx, {})) ctx.events.publish(activityStartRequestedEvent, {});
        }}
      >
        <span className="rs-play" aria-hidden="true" />
        {text.start}
      </button>
      <RideSaved ctx={ctx} />
    </section>
  );
}

export const RideStartTile: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<RideStartView ctx={ctx} />);
  return () => root.unmount();
};
