// SPDX-License-Identifier: AGPL-3.0-or-later

import { type PhysicsState, physicsStateEvent } from '@ridrs/contracts';
import { formatDecimal, localizeNumber, type UiComponent, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './i18n/index.ts';

const EN_DASH = '–';

/**
 * The gradient of the road the forces used, in percent with one decimal; an en dash until the
 * first physics state. Downhill shows an ASCII minus: "-5.0".
 */
function GradientWidgetView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const [state, setState] = useState<PhysicsState>();
  useEffect(
    () => ctx.events.subscribe(physicsStateEvent, ({ payload }) => setState(payload)),
    [ctx],
  );

  return (
    <section
      data-testid="widget-gradient"
      data-status={state ? 'available' : 'unavailable'}
      style={{
        pointerEvents: 'auto',
        minWidth: 140,
        padding: '12px 18px',
        borderRadius: 'var(--ridrs-radius)',
        background: 'var(--ridrs-card-quiet)',
        boxShadow: 'var(--ridrs-edge), var(--ridrs-shadow)',
        color: 'var(--ridrs-text)',
        fontFamily: 'var(--ridrs-font-text)',
      }}
    >
      <div
        style={{
          fontFamily: 'var(--ridrs-font-mono)',
          fontSize: 'var(--ridrs-size-label)',
          letterSpacing: '.12em',
          textTransform: 'uppercase',
          color: 'var(--ridrs-info)',
        }}
      >
        {text.title}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span data-testid="value" style={{ fontSize: 44, fontWeight: 500 }}>
          {state ? localizeNumber(formatDecimal(state.road.gradient * 100, 1), language) : EN_DASH}
        </span>
        <span data-testid="unit" style={{ fontSize: 18 }}>
          {text.unit}
        </span>
      </div>
    </section>
  );
}

export const GradientWidget: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<GradientWidgetView ctx={ctx} />);
  return () => root.unmount();
};
