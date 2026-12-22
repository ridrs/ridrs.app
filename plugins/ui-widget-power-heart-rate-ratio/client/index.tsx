// SPDX-License-Identifier: AGPL-3.0-or-later

import { type MetricReading, metricPowerHeartRateRatioEvent } from '@ridrs/contracts';
import { describeMetricReading, type UiComponent, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './i18n/index.ts';

function PowerHeartRateRatioWidgetView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const [reading, setReading] = useState<MetricReading>();
  useEffect(
    () =>
      ctx.events.subscribe(metricPowerHeartRateRatioEvent, ({ payload }) => setReading(payload)),
    [ctx],
  );
  const display = describeMetricReading(reading, language);

  return (
    <section
      data-testid="widget-power-heart-rate-ratio"
      data-status={display.status}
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
          {display.text}
        </span>
        <span data-testid="unit" style={{ fontSize: 18 }}>
          {text.unit}
        </span>
      </div>
      {display.reason !== undefined && (
        <div data-testid="reason" style={{ fontSize: 13, opacity: 0.8 }}>
          {display.reason}
        </div>
      )}
    </section>
  );
}

export const PowerHeartRateRatioWidget: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<PowerHeartRateRatioWidgetView ctx={ctx} />);
  return () => root.unmount();
};
