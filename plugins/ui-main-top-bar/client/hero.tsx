// SPDX-License-Identifier: AGPL-3.0-or-later

import { NEXT_RIDE_KEY, nextRideState, type RouteOffer, routeOfferState } from '@ridrs/contracts';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { dailyLandscape } from './daily-landscape.ts';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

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
.th-image[data-keep="right"] { object-position: 100% 50%; }
.th-hero::before { content: ""; position: absolute; inset: 0; z-index: -1; background:
  linear-gradient(110deg, rgb(8 12 20 / .66) 0%, rgb(10 15 26 / .52) 46%, transparent 46%),
  linear-gradient(110deg, rgb(14 21 36 / .5) 0%, rgb(16 24 40 / .4) 58%, transparent 58%); }
/* The left edge stays dark. The sky shows through progressively before each diagonal. */
[data-breakpoint="wide"] .th-hero::before { background:
  linear-gradient(to bottom, rgb(7 9 14 / .35), transparent 20%, transparent 65%, rgb(7 9 14 / .42)),
  linear-gradient(110deg, rgb(2 5 8 / .87) 0%, rgb(4 7 11 / .85) 14%, rgb(13 17 26 / .56) 28%,
    rgb(16 21 32 / .32) 36%, transparent 36%),
  linear-gradient(110deg, rgb(3 5 9 / .50) 0%, rgb(15 21 34 / .38) 30%, rgb(22 29 44 / .22) 41%, transparent 41%); }
[data-breakpoint="compact"] .th-hero::before { background:
  linear-gradient(110deg, rgb(8 12 20 / .66) 0%, rgb(10 15 26 / .52) 66%, transparent 66%),
  linear-gradient(110deg, rgb(14 21 36 / .5) 0%, rgb(16 24 40 / .4) 80%, transparent 80%); }
.th-hero::after { content: ""; position: absolute; inset: 0; z-index: -1;
  background: linear-gradient(to bottom, rgb(7 9 14 / .35) 0, rgb(7 9 14 / 0) 18%, rgb(7 9 14 / 0) 78%,
    var(--ridrs-bg) 100%); }
/* Continue the bottom edge into the photograph. Only the landscape under it softens. */
[data-breakpoint="wide"] .th-hero::after {
  top: var(--ms-hero-edge, 72%); background: rgb(7 10 16 / .56);
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
  -webkit-mask-image: linear-gradient(90deg, black 42%, transparent 76%);
  mask-image: linear-gradient(90deg, black 42%, transparent 76%); }
.th-credits { position: absolute; top: 12px; right: 40px; color: rgb(242 245 250 / .6);
  font: var(--ridrs-size-label) var(--ridrs-font-mono); text-shadow: 0 1px 4px rgb(0 0 0 / .6); }
[data-breakpoint="compact"] .th-credits { right: 16px; top: 6px; }
/* What a picture made by AI is must be readable on any sky. */
.th-credits[data-generated] { margin: -3px -8px 0 0; padding: 3px 8px; border-radius: var(--ridrs-radius-sm);
  background: rgb(8 12 20 / .72); color: #f2f5fa; text-shadow: none; }
`;

interface Picture {
  readonly image: string;
  readonly position?: string;
  readonly credits: string;
  readonly generated: boolean;
  /** The part that stays where the window crops it: the right of a picture made for this place. */
  readonly keep: 'right' | 'middle';
}

/**
 * The pictures for the next route, the best first: the one made for this place, the route's own,
 * its small one, and last ridrs' own, which needs no credits. A picture made by AI says so in place
 * of the route's credits (ADR 0133): the route's author did not make it.
 */
function picturesOf(
  offer: RouteOffer | undefined,
  text: Messages,
  landscape: ReturnType<typeof dailyLandscape>,
): readonly Picture[] {
  const { credits, generated } = offer ?? {};
  const author = credits ? text.routeCredits(credits.author, credits.source, credits.license) : '';
  return [
    ...(['hero', 'thumbnail', 'tile'] as const).flatMap((which): Picture[] => {
      const image = offer?.[which];
      if (!image) return [];
      const ai = generated?.includes(which) === true;
      return [
        {
          image,
          credits: ai ? text.aiPicture : author,
          generated: ai,
          keep: which === 'hero' ? 'right' : 'middle',
        },
      ];
    }),
    { ...landscape, credits: '', generated: false, keep: 'middle' },
  ];
}

/**
 * The picture behind the greeting and the first tiles: the one of the next ride's route, where
 * there is one, else ridrs' own. Rendering only.
 */
function HeroView({
  ctx,
  landscape,
}: {
  readonly ctx: UiContext;
  readonly landscape: ReturnType<typeof dailyLandscape>;
}) {
  const text = useMessages(ctx, messages);
  const route = useStateEntries(ctx, nextRideState).get(NEXT_RIDE_KEY)?.route;
  const offer = useStateEntries(ctx, routeOfferState).get(route?.offer ?? '');
  // The pictures that did not load, such as one on the web without a network: the next one shows.
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const pictures = picturesOf(offer, text, landscape);
  const { image, credits, generated, keep, position } =
    pictures.find((picture) => !failed.has(picture.image)) ?? (pictures.at(-1) as Picture);
  return (
    <div className="th-hero" data-testid="main-hero">
      <style>{CSS}</style>
      <img
        key={image}
        className="th-image"
        src={image}
        alt=""
        decoding="async"
        data-keep={keep}
        style={position ? { objectPosition: position } : undefined}
        onError={() => setFailed((before) => new Set(before).add(image))}
      />
      {credits ? (
        <small className="th-credits" data-credits data-generated={generated ? '' : undefined}>
          {credits}
        </small>
      ) : null}
    </div>
  );
}

export const Hero: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  let timer: ReturnType<typeof setTimeout>;
  const refresh = () => {
    clearTimeout(timer);
    const now = new Date();
    root.render(<HeroView ctx={ctx} landscape={dailyLandscape(now)} />);
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    timer = setTimeout(refresh, midnight.getTime() - now.getTime());
  };
  refresh();
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  return () => {
    clearTimeout(timer);
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', refresh);
    root.unmount();
  };
};
