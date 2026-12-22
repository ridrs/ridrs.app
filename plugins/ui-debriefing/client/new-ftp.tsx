// SPDX-License-Identifier: AGPL-3.0-or-later

import { athleteProfileUpdateService, type RideFtpTest } from '@ridrs/contracts';
import { Button, KIT_CSS } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useRef, useState } from 'react';
import { messages } from './i18n/index.ts';

type Candidate = NonNullable<RideFtpTest['candidate']>;

const CSS = `
.db-new-ftp { align-items: center; justify-content: center; gap: 18px; padding: 48px 32px 32px; text-align: center; }
.db-new-ftp::before { display: none; }
.nf-kicker { font: 500 var(--ridrs-size-label) var(--ridrs-font-mono); letter-spacing: .14em; text-transform: uppercase;
  color: var(--ridrs-accent); }
.nf-title { margin: 0; font: 600 var(--ridrs-size-title) var(--ridrs-font-display, var(--ridrs-font-text)); }
.nf-values { display: flex; align-items: baseline; justify-content: center; gap: 18px; flex-wrap: wrap;
  font-variant-numeric: tabular-nums; }
.nf-old { font-size: var(--ridrs-size-value); color: var(--ridrs-text-muted); text-decoration: line-through; text-decoration-thickness: 2px; }
.nf-arrow { font-size: var(--ridrs-size-value); color: var(--ridrs-text-muted); }
.nf-new { font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-weight: 600; line-height: 1;
  font-size: calc(var(--ridrs-size-hero) * 1.8); color: var(--ridrs-accent); }
.nf-new small { font-size: var(--ridrs-size-value); margin-left: 6px; }
.nf-gain { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; font-family: var(--ridrs-font-mono); font-weight: 600;
  font-size: var(--ridrs-size-body);
  font-variant-numeric: tabular-nums; }
.nf-gain .nf-up { color: var(--ridrs-ok); }
.nf-line { margin: 0; max-width: 46ch; font-size: var(--ridrs-size-body); line-height: 1.5; }
.nf-method { margin: 0; font-size: var(--ridrs-size-small); color: var(--ridrs-text-muted); }
.nf-actions { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; margin-top: 8px; }
.nf-note { margin: 0; font-size: var(--ridrs-size-small); color: var(--ridrs-warn); }
`;

/**
 * The new FTP (ADR 0172): a ride's ramp test or best sustained power beat the FTP it was ridden
 * with. Shown once per ride at its finish, before the debriefing: the old and the new FTP, the gain,
 * W/kg and how it was measured, with a line that fits the gain. Adopt (focused) writes it into the
 * chosen athlete profile; Keep and Back leave it. Keyboard and controller usable (AGENTS.md rule 12).
 */
export function NewFtpView({
  ctx,
  candidate,
  rideFtp,
  provider,
  weight,
  windowMinutes,
  onDone,
}: {
  readonly ctx: UiContext;
  readonly candidate: Candidate;
  readonly rideFtp: number | undefined;
  /** The provider of the chosen athlete profile, whose FTP Adopt changes. */
  readonly provider: string;
  readonly weight: number | undefined;
  /** The window of a sustained power, in minutes. */
  readonly windowMinutes: number;
  readonly onDone: () => void;
}) {
  const text = useMessages(ctx, messages);
  const adopt = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<'asking' | 'adopting' | 'refused'>('asking');

  useEffect(() => adopt.current?.focus(), []);
  useEffect(() => ctx.onBack(() => onDone()), [ctx, onDone]);

  const gain = rideFtp === undefined ? undefined : candidate.ftp - rideFtp;
  const percent = rideFtp === undefined || gain === undefined ? undefined : (gain / rideFtp) * 100;
  const one = new Intl.NumberFormat(text.locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const two = new Intl.NumberFormat(text.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const line =
    percent === undefined
      ? text.newFtpFirst
      : percent >= 5
        ? text.newFtpBig
        : percent >= 2
          ? text.newFtpGood
          : text.newFtpSmall;
  const method =
    candidate.method === 'ramp'
      ? text.newFtpByRamp(Math.round(candidate.measured))
      : text.newFtpBySustained(windowMinutes, Math.round(candidate.measured));

  const onAdopt = () => {
    setState('adopting');
    ctx
      .call(athleteProfileUpdateService, { key: provider, ftp: candidate.ftp })
      .then((result) => {
        if (result.ok) onDone();
        else setState('refused');
      })
      .catch((error: unknown) => {
        ctx.logger.warn('The new FTP could not be adopted', error);
        setState('refused');
      });
  };

  return (
    <main className="db-compact db-new-ftp" data-testid="new-ftp" aria-labelledby="nf-title">
      <style>{KIT_CSS}</style>
      <style>{CSS}</style>
      <span className="nf-kicker">{text.newFtpKicker}</span>
      <h1 className="nf-title" id="nf-title">
        {text.newFtpTitle}
      </h1>
      <div className="nf-values" data-testid="new-ftp-values">
        {rideFtp === undefined ? null : (
          <>
            <span className="nf-old" data-testid="old-ftp">
              {rideFtp} W
            </span>
            <span className="nf-arrow" aria-hidden="true">
              →
            </span>
          </>
        )}
        <span className="nf-new" data-testid="new-ftp-value">
          {candidate.ftp}
          <small>W</small>
        </span>
      </div>
      <div className="nf-gain">
        {gain === undefined || percent === undefined ? null : (
          <span className="nf-up" data-testid="ftp-gain">
            +{gain} W · +{one.format(percent)} %
          </span>
        )}
        {weight === undefined ? null : (
          <span data-testid="ftp-per-kg">{two.format(candidate.ftp / weight)} W/kg</span>
        )}
      </div>
      <p className="nf-line" data-testid="new-ftp-line">
        {line}
      </p>
      <p className="nf-method" data-testid="new-ftp-method">
        {method}
      </p>
      {state === 'refused' ? <p className="nf-note">{text.newFtpRefused}</p> : null}
      <div className="nf-actions">
        <Button
          ref={adopt}
          variant="primary"
          size="lg"
          disabled={state === 'adopting'}
          onClick={onAdopt}
        >
          {text.newFtpAdopt}
        </Button>
        <Button size="lg" onClick={onDone}>
          {rideFtp === undefined ? text.newFtpNotNow : text.newFtpKeep(rideFtp)}
        </Button>
      </div>
    </main>
  );
}
