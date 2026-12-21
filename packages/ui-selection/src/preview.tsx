// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiCapabilityDefinition, UiCapabilityInput } from '@ridrs/contracts';
import type { UiCapabilityHandle, UiContext } from '@ridrs/ui-sdk';
import { type ReactNode, useEffect, useRef, useState } from 'react';

/** Keep the same drawing through live updates. The provider owns its container, including cleanup. */
export function TrainingPreview<C extends UiCapabilityDefinition>({
  ctx,
  capability,
  input,
  className,
  testId,
  fallback,
}: {
  readonly ctx: UiContext;
  readonly capability: C;
  readonly input: UiCapabilityInput<C>;
  readonly className: string;
  readonly testId?: string;
  readonly fallback?: ReactNode;
}) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<UiCapabilityHandle<C>>(undefined);
  const drawn = useRef(input);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!place.current) return;
    const chart = ctx.render(capability, place.current, drawn.current);
    handle.current = chart;
    const stop = chart.onAvailability(setAvailable);
    return () => {
      stop();
      chart.release();
      handle.current = undefined;
    };
  }, [ctx, capability]);
  useEffect(() => {
    if (drawn.current === input) return;
    drawn.current = input;
    handle.current?.update(input);
  }, [input]);
  return (
    <>
      <div
        ref={place}
        className={className}
        data-testid={testId}
        data-available={String(available)}
      />
      {!available && fallback}
    </>
  );
}
