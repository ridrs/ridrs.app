// SPDX-License-Identifier: AGPL-3.0-or-later

import { type RideBriefing, rideBriefingSetService } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { messages } from './i18n/index.ts';

/** Only the view that asked for the briefing can act on its reply. Keep the
 * trigger focusable while waiting so Enter can retry a refused selection. */
export function useBriefing(ctx: UiContext) {
  const text = useMessages(ctx, messages);
  const available = ctx.hasScreen('briefing');
  const inFlight = useRef<Promise<unknown> | undefined>(undefined);
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle');

  useLayoutEffect(() => {
    // A tile can remain mounted when a different screen is shown over it.
    const stop = ctx.onNavigated(() => {
      inFlight.current = undefined;
      setStatus('idle');
    });
    return () => {
      stop();
      inFlight.current = undefined;
    };
  }, [ctx]);

  async function open(briefing: RideBriefing, accepted?: () => void) {
    if (inFlight.current) return;
    if (!available) {
      setStatus('failed');
      return;
    }
    setStatus('pending');
    const request = ctx.call(rideBriefingSetService, { key: 'fixed', briefing });
    inFlight.current = request;
    try {
      await request;
    } catch (error) {
      if (inFlight.current !== request) return;
      inFlight.current = undefined;
      ctx.logger.warn('The briefing could not accept the ride selection', error);
      setStatus('failed');
      return;
    }
    if (inFlight.current !== request) return;
    inFlight.current = undefined;
    setStatus('idle');
    accepted?.();
    ctx.navigate('briefing');
  }

  return {
    available,
    open,
    pending: status === 'pending',
    error: status === 'failed' ? <span role="alert">{text.briefingFailed}</span> : null,
  };
}
