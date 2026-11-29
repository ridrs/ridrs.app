// SPDX-License-Identifier: AGPL-3.0-or-later

import { NEXT_RIDE_KEY, nextRideState, type RouteOffer, routeOfferState } from '@ridrs/contracts';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { createRoot } from 'react-dom/client';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

/** ridrs' own picture of a mountain road (see the folder's README): it needs no credits. */
const PICTURE = new URL('./assets/pictures/hero.jpg', import.meta.url).href;

/**
 * The picture fills the backdrop the main screen gives it. Two panes of dark glass lie over it, one
 * on the other, from the top to the foot, behind the greeting and the tiles alike (ADR 0125). Both
 * start at the left edge and end in a diagonal line; the upper one ends sooner. Where both lie, on
 * the left behind the greeting and the next ride, the picture is darkest; between the two lines only
 * the lower pane dims it; right of them it is clear. The stage ends just under the first row of
 * tiles, so the picture stays clear down to its last fifth, which fades into the page; a little at
 * the top under the menu.
 */
const CSS = `
.th-hero { position: relative; isolation: isolate; height: 100%; overflow: hidden; }
.th-image { position: absolute; inset: 0; z-index: -2; width: 100%; height: 100%; object-fit: cover;
  object-position: 50% 45%; }
.th-hero::before { content: ""; position: absolute; inset: 0; z-index: -1; background:
  linear-gradient(110deg, rgb(8 12 20 / .66) 0%, rgb(10 15 26 / .52) 46%, transparent 46%),
  linear-gradient(110deg, rgb(14 21 36 / .5) 0%, rgb(16 24 40 / .4) 58%, transparent 58%); }
[data-breakpoint="compact"] .th-hero::before { background:
  linear-gradient(110deg, rgb(8 12 20 / .66) 0%, rgb(10 15 26 / .52) 66%, transparent 66%),
  linear-gradient(110deg, rgb(14 21 36 / .5) 0%, rgb(16 24 40 / .4) 80%, transparent 80%); }
.th-hero::after { content: ""; position: absolute; inset: 0; z-index: -1;
  background: linear-gradient(to bottom, rgb(7 9 14 / .35) 0, rgb(7 9 14 / 0) 18%, rgb(7 9 14 / 0) 78%,
    var(--ridrs-bg) 100%); }
.th-credits { position: absolute; top: 12px; right: 40px; color: rgb(242 245 250 / .6);
  font: var(--ridrs-size-label) var(--ridrs-font-mono); text-shadow: 0 1px 4px rgb(0 0 0 / .6); }
[data-breakpoint="compact"] .th-credits { right: 16px; top: 6px; }
`;

interface Picture {
  readonly image: string;
  readonly credits: string;
}

/** The next route's picture with its credits, or ridrs' own, which has none. */
function pictureOf(offer: RouteOffer | undefined, text: Messages): Picture {
  const image = offer?.thumbnail ?? offer?.tile;
  if (!image) return { image: PICTURE, credits: '' };
  const { credits } = offer ?? {};
  return {
    image,
    credits: credits ? text.routeCredits(credits.author, credits.source, credits.license) : '',
  };
}

/**
 * The picture behind the greeting and the first tiles: the one of the next ride's route, where
 * there is one, else ridrs' own. Rendering only.
 */
function HeroView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const route = useStateEntries(ctx, nextRideState).get(NEXT_RIDE_KEY)?.route;
  const offer = useStateEntries(ctx, routeOfferState).get(route?.offer ?? '');
  const { image, credits } = pictureOf(offer, text);
  return (
    <div className="th-hero" data-testid="main-hero">
      <style>{CSS}</style>
      <img className="th-image" src={image} alt="" decoding="async" />
      {credits ? (
        <small className="th-credits" data-credits>
          {credits}
        </small>
      ) : null}
    </div>
  );
}

export const Hero: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<HeroView ctx={ctx} />);
  return () => root.unmount();
};
