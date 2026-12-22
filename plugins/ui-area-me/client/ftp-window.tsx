// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  FTP_DETECTION_KEY,
  FTP_WINDOW_MINUTES,
  type FtpWindowMinutes,
  ftpDetectionSetService,
  ftpDetectionState,
} from '@ridrs/contracts';
import { Chip } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { messages } from './i18n/index.ts';

/**
 * How long a ride's best power must be for a new FTP (ADR 0172): ridrs' own 20 or 30 minutes,
 * chosen at once like a setting, not part of the draft. When the chosen profile's provider brings
 * a window that applies (intervals.icu's FTP estimate), the page says so.
 */
export function FtpWindowSection({
  ctx,
  providerLabel,
}: {
  readonly ctx: UiContext;
  readonly providerLabel?: string;
}) {
  const text = useMessages(ctx, messages);
  const detection = useStateEntries(ctx, ftpDetectionState).get(FTP_DETECTION_KEY);
  if (!detection) return null;
  const fromProvider = detection.applies.from === 'provider';
  const choose = (windowMinutes: FtpWindowMinutes) => {
    ctx.call(ftpDetectionSetService, { windowMinutes }).catch((error: unknown) => {
      ctx.logger.warn('The FTP window could not be chosen', error);
    });
  };
  return (
    <section className="me-ed-section" data-testid="ftp-window">
      <h2 className="me-ed-h">{text.ftpWindow}</h2>
      <p className="me-ed-note">{text.ftpWindowAbout}</p>
      <div className="me-ed-chips" role="group" aria-label={text.ftpWindow}>
        {FTP_WINDOW_MINUTES.map((minutes) => (
          <Chip
            key={minutes}
            pressed={detection.windowMinutes === minutes}
            onClick={() => choose(minutes)}
          >
            {text.minutes(minutes)}
          </Chip>
        ))}
      </div>
      {fromProvider ? (
        <p className="me-ed-note" data-testid="ftp-window-provider">
          {text.ftpWindowFromProvider(
            providerLabel ?? '',
            Math.round(detection.applies.seconds / 60),
          )}
        </p>
      ) : null}
    </section>
  );
}
