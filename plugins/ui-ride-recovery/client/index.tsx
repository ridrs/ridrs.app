// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type Language,
  type RecoverableRide,
  recordingContinueService,
  recordingFinishService,
  recordingRecoverableState,
} from '@ridrs/contracts';
import { Button, KIT_CSS, Notice } from '@ridrs/ui-preview';
import { localizeNumber, type UiComponent, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { type Messages, messages } from './i18n/index.ts';

/**
 * The rides put off with "Later", by session. It lives as long as the page, so it outlasts a change of
 * screen and a ride; the next start of the app offers the ride again (ADR 0268).
 */
const putOff = new Set<string>();

function facts(ride: RecoverableRide, text: Messages, language: Language): string {
  const minutes = Math.max(0, Math.round((ride.lastRecordAt - ride.startedAt) / 60_000));
  const km =
    ride.distance === undefined
      ? undefined
      : localizeNumber((ride.distance / 1000).toFixed(2), language);
  return text.facts(minutes, km);
}

/**
 * The interrupted ride on offer (ADR 0057), as a notification (ADR 0268): Continue ride, Finish
 * ride or Later. Continue has the focus after the start, so Enter continues; a rider who is already
 * moving through the page keeps theirs. The composition root continues the ride; the recorder
 * finishes it. Later leaves it as it is.
 */
function InterruptedRideView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const [ride, setRide] = useState<RecoverableRide>();
  const [asked, setAsked] = useState(false);
  const continueButton = useRef<HTMLButtonElement>(null);

  // App state (ADR 0069): the ride on offer, if any.
  useLayoutEffect(
    () =>
      ctx.state.watch(recordingRecoverableState, ({ entries }) => {
        setRide([...entries.values()].find(({ sessionId }) => !putOff.has(sessionId)));
        setAsked(false);
      }),
    [ctx],
  );
  const ask = (call: () => Promise<unknown>) => {
    setAsked(true);
    call().catch((error: unknown) => {
      ctx.logger.warn('The interrupted ride could not be handled', error);
      setAsked(false);
    });
  };
  useLayoutEffect(() => {
    const button = continueButton.current;
    if (!ride || !button || button.closest('[inert]')) return;
    const { activeElement, body } = button.ownerDocument;
    if (!activeElement || activeElement === body) button.focus();
  }, [ride]);

  if (!ride) {
    return null;
  }
  return (
    <Notice
      title={text.interrupted}
      detail={facts(ride, text, language)}
      dismiss={text.later}
      onDismiss={() => {
        putOff.add(ride.sessionId);
        setRide(undefined);
      }}
    >
      <style>{KIT_CSS}</style>
      <Button
        ref={continueButton}
        variant="primary"
        disabled={asked}
        onClick={() => ask(() => ctx.call(recordingContinueService, { sessionId: ride.sessionId }))}
      >
        {text.continue}
      </Button>
      <Button
        disabled={asked}
        onClick={() => ask(() => ctx.call(recordingFinishService, { key: ride.sessionId }))}
      >
        {text.finish}
      </Button>
    </Notice>
  );
}

export const InterruptedRide: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<InterruptedRideView ctx={ctx} />);
  return () => root.unmount();
};
