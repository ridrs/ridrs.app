// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

/**
 * Lays the widgets out in the lower corners, over whatever lies below. The HUD itself lets pointer
 * events through so controls of the screen stay reachable; only the widgets take them.
 */
function HudView({ ctx }: { readonly ctx: UiContext }) {
  const widgets = useRef<HTMLDivElement>(null);
  const test = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!test.current) return undefined;
    return ctx.slot('hud/ftp-test', test.current, { for: 'ride' });
  }, [ctx]);

  useEffect(() => {
    if (!widgets.current) {
      return undefined;
    }
    return ctx.slot('hud/widget', widgets.current);
  }, [ctx]);

  return (
    <div data-testid="hud" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <div
        data-testid="slot-hud-ftp-test"
        ref={test}
        style={{
          position: 'absolute',
          top: 'var(--ridrs-hud-inset-top, 16px)',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 336,
          background: 'var(--ridrs-card-quiet)',
          borderRadius: 'var(--ridrs-radius)',
        }}
      />
      <div
        data-testid="slot-hud-widget"
        ref={widgets}
        style={{
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: 'var(--ridrs-hud-inset-bottom-left, 16px)',
          display: 'flex',
          // Widgets that do not fit wrap upwards, keeping the first ones in the bottom row.
          flexWrap: 'wrap-reverse',
          gap: 8,
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}

export const Hud: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<HudView ctx={ctx} />);
  return () => root.unmount();
};
