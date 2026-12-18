// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { greetingAt, msUntilNextHour } from './greeting.ts';
import { messages } from './i18n/index.ts';

const CSS = `
/* The greeting opens the hero: the page title, the question under it in spaced capitals
   with a short volt rule, so it takes little height over the next ride. */
.tb-bar { display: flex; flex-direction: column; gap: 12px; }
.tb-greeting { margin: 0; color: var(--ridrs-text); font: 500 40px/1.1 var(--ridrs-font-text);
  text-box: trim-both cap alphabetic; text-shadow: 0 2px 18px rgb(0 0 0 / .35); }
.tb-sub { display: flex; align-items: center; gap: 14px; margin: 0; color: var(--ridrs-text);
  font: 500 13px/1 var(--ridrs-font-mono); letter-spacing: .32em; text-transform: uppercase;
  text-shadow: 0 1px 6px rgb(0 0 0 / .6); }
.tb-sub::after { content: ""; flex: none; width: 56px; height: 3px; border-radius: 2px;
  background: var(--ridrs-accent); }
/* A filled greeting stays legible over the lighter sky on wide screens. */
[data-breakpoint="wide"] .tb-bar { gap: 16px; }
[data-breakpoint="wide"] .tb-greeting { font-size: clamp(46px, 3.8vw, 64px);
  letter-spacing: -.025em; -webkit-text-stroke: .7px currentColor; }
[data-breakpoint="wide"] .tb-sub { flex-direction: column; align-items: flex-start; gap: 10px;
  font: italic 600 clamp(14px, 1vw, 17px)/1.1 var(--ridrs-font-display); letter-spacing: .24em; }
`;

/**
 * The greeting of the rider by the local time of day. Rendering only: the wall clock decides
 * nothing in a ride (AGENTS.md rule 7 is about simulation code).
 */
function TopBarView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setTimeout(() => setNow(new Date()), msUntilNextHour(now));
    return () => clearTimeout(timer);
  }, [now]);

  return (
    <div className="tb-bar">
      <style>{CSS}</style>
      <h1 className="tb-greeting">{text.greeting[greetingAt(now.getHours())]}</h1>
      <p className="tb-sub">{text.question}</p>
    </div>
  );
}

export const TopBar: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<TopBarView ctx={ctx} />);
  return () => root.unmount();
};

export { Hero } from './hero.tsx';
