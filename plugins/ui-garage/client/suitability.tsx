// SPDX-License-Identifier: AGPL-3.0-or-later

import { localizeNumber } from '@ridrs/ui-sdk';
import type { BicycleDocument } from '../bicycle.ts';
import {
  type Band,
  bandOf,
  CLIMBING_CADENCE,
  CLIMBING_SCALE,
  distinctGears,
  type GearStep,
  gearSuitability,
  RANGE_SCALE,
  type Scale,
  STEPS_SCALE,
  type SuitabilityAthlete,
  scalePosition,
  TOP_SPEED_CADENCE,
  TOP_SPEED_SCALE,
} from '../suitability.ts';
import type { Messages } from './i18n/en.ts';

/**
 * Setup suitability (ADR 0138): four boxes, 2 × 2, with no heading of their own; each box's
 * assessment and basis are its tooltip. Its class names avoid the endings Kinetic restyles (-title,
 * -name, -label).
 */
export const SUITABILITY_CSS = `
.ga-suit { container: ga-suit / inline-size; }
.ga-suit-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.ga-ind { display: flex; flex-direction: column; justify-content: center; gap: 6px; min-width: 0; margin: 0;
  padding: 10px 12px; border-radius: var(--ridrs-radius-sm); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .18);
  background: rgb(9 14 25 / .74); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); cursor: default; }
.ga-ind-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.ga-ind-h { color: var(--ridrs-text); font: italic 700 13px/1.1 var(--ridrs-font-display); letter-spacing: .04em;
  text-transform: uppercase; white-space: nowrap; }
.ga-ind output { color: var(--ridrs-text); font: italic 600 15px/1 var(--ridrs-font-display);
  font-variant-numeric: tabular-nums; white-space: nowrap; }
.ga-ind[data-unrated] output { color: var(--ridrs-text-muted); }
.ga-scale { display: grid; grid-template-columns: auto minmax(24px, 1fr) auto; align-items: center; gap: 7px;
  color: var(--ridrs-text-muted); font: 500 9.5px var(--ridrs-font-mono); letter-spacing: .06em; text-transform: uppercase; }
.ga-meter { position: relative; height: 10px; }
.ga-meter::before { content: ""; position: absolute; inset: 4px 0; border-radius: 1px;
  background: linear-gradient(90deg, rgb(150 180 230 / .16), rgb(150 180 230 / .3)); }
.ga-meter > i { position: absolute; top: 0; bottom: 0; width: 3px; margin-left: -1.5px; border-radius: 1px;
  background: var(--ridrs-accent); box-shadow: 0 0 6px rgb(204 255 0 / .5); transform: skewX(-12deg); }
@container ga-suit (max-width: 300px) { .ga-suit-grid { grid-template-columns: minmax(0, 1fr); } }
`;

type Language = Parameters<typeof localizeNumber>[1];

interface IndicatorProps {
  readonly heading: string;
  readonly value: string;
  readonly position: number | undefined;
  readonly ends: readonly [string, string];
  /** The assessment and the detail, shown on hover. */
  readonly tip: string;
}

function IndicatorBody({ heading, value, position, ends }: IndicatorProps) {
  return (
    <>
      <span className="ga-ind-top">
        <span className="ga-ind-h">
          <span data-heading>{heading}</span>
        </span>
        <output data-value>{value}</output>
      </span>
      <span className="ga-scale" aria-hidden="true">
        <span>{ends[0]}</span>
        <span className="ga-meter">
          {position === undefined ? null : (
            <i style={{ left: `${(position * 100).toFixed(1)}%` }} />
          )}
        </span>
        <span>{ends[1]}</span>
      </span>
    </>
  );
}

/** A scale: title, value, the two ends and a marker; its assessment on hover. */
function Indicator(props: IndicatorProps) {
  return (
    <div
      className="ga-ind"
      data-indicator
      data-unrated={props.position === undefined ? '' : undefined}
      title={props.tip}
    >
      <IndicatorBody {...props} />
    </div>
  );
}

const percent = (fraction: number, language: Language, digits = 1) =>
  `${localizeNumber((fraction * 100).toFixed(digits), language)} %`;

const gearName = (g: GearStep['from']) => `${g.chainring} × ${g.sprocket}`;

/**
 * Setup suitability of the draft (ADR 0138): climbing with the rider, the three others from the
 * gearing alone.
 */
export function GearSuitabilityPanel({
  text,
  language,
  draft,
  athlete,
}: {
  readonly text: Messages;
  readonly language: Language;
  readonly draft: BicycleDocument;
  readonly athlete: SuitabilityAthlete;
}) {
  const t = text.suitability;
  const s = gearSuitability(draft, athlete);
  const path = distinctGears(draft);
  const easiest = path[0];
  const hardest = path.at(-1);
  const num = (value: number, digits: number) => localizeNumber(value.toFixed(digits), language);
  const band = (value: number, scale: Scale): Band => bandOf(scalePosition(value, scale));
  const single = s.steps.count === 0;
  const gradient = s.climbing.gradient;
  const kmh = s.topSpeed.speed * 3.6;
  const stepsProps: IndicatorProps = {
    heading: t.steps.heading,
    value: single ? '–' : percent(s.steps.median, language),
    position: single ? undefined : scalePosition(s.steps.median, STEPS_SCALE),
    ends: t.steps.ends,
    tip: single
      ? t.steps.single
      : `${t.steps.bands[band(s.steps.median, STEPS_SCALE)]} ${t.steps.detail(percent(s.steps.largest, language))}`,
  };

  return (
    <section className="ga-suit" data-suitability aria-label={t.heading}>
      <div className="ga-suit-grid">
        <Indicator
          heading={t.climbing.heading}
          value={gradient === undefined ? '–' : percent(gradient, language)}
          position={gradient === undefined ? undefined : scalePosition(gradient, CLIMBING_SCALE)}
          ends={t.climbing.ends}
          tip={
            gradient === undefined || s.climbing.wattsPerKilogram === undefined
              ? t.missing(s.climbing.missing)
              : `${t.climbing.bands[band(gradient, CLIMBING_SCALE)]} ${t.climbing.detail(String(CLIMBING_CADENCE), num(s.climbing.wattsPerKilogram, 1))}`
          }
        />
        <Indicator
          heading={t.topSpeed.heading}
          value={`${num(kmh, 1)} km/h`}
          position={scalePosition(kmh, TOP_SPEED_SCALE)}
          ends={t.topSpeed.ends}
          tip={`${t.topSpeed.bands[band(kmh, TOP_SPEED_SCALE)]} ${hardest ? t.topSpeed.detail(String(TOP_SPEED_CADENCE), gearName(hardest)) : ''}`}
        />
        <Indicator
          heading={t.range.heading}
          value={`${num(s.range.percent, 0)} %`}
          position={scalePosition(s.range.percent, RANGE_SCALE)}
          ends={t.range.ends}
          tip={
            single
              ? t.range.single
              : `${t.range.bands[band(s.range.percent, RANGE_SCALE)]} ${easiest && hardest ? t.range.detail(gearName(easiest), gearName(hardest)) : ''}`
          }
        />
        <Indicator {...stepsProps} />
      </div>
    </section>
  );
}
