// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DEFAULT_HUD, HUD_KEY, HUD_LIMITS, HUD_METRICS, HUD_MIN_SPAN,
  type HudMetric, type HudRange, type HudSettings,
  hudSettingsSchema, hudSettingsSetService, hudSettingsState,
} from '@ridrs/contracts';
import { buttonClass, Toggle } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

const units = { power: 'W', heartRate: 'bpm', cadence: 'rpm' } as const;

function RangeEditor({ kind, range, text, save }: {
  readonly kind: keyof typeof units;
  readonly range: HudRange;
  readonly text: Messages['hud'];
  readonly save: (range: HudRange) => void;
}) {
  const error = useId();
  const limit = HUD_LIMITS[kind];
  const [draft, setDraft] = useState<HudRange>();
  const shown = draft ?? range;
  const valid = hudSettingsSchema.shape[kind].safeParse(shown).success;
  const commit = () => {
    if (draft && valid) {
      save(draft);
      setDraft(undefined);
    }
  };
  return (
    <div className="st-hud-range" role="group" aria-label={text.metrics[kind]}>
      <span>{text.metrics[kind]} · {units[kind]}</span>
      {(['min', 'max'] as const).map((end) => (
        <label key={end}>
          {text[end]}
          <input type="number" inputMode="numeric" min={0} max={limit} step={1}
            placeholder={text.auto} value={shown[end] ?? ''} aria-invalid={!valid}
            aria-describedby={valid ? undefined : error}
            onChange={(event) => {
              const input = event.currentTarget;
              setDraft({ ...shown, [end]: input.value === '' ? null : input.valueAsNumber });
            }}
            onBlur={commit}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
          />
        </label>
      ))}
      {!valid && <p className="pv-muted" role="alert" id={error}>{text.invalid(limit, HUD_MIN_SPAN)}</p>}
    </div>
  );
}

export function HudTab({ ctx }: { readonly ctx: UiContext }) {
  const labels = useMessages(ctx, messages);
  const text = labels.hud;
  const stored = useStateEntries(ctx, hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD;
  // State notifications coalesce. A second edit in the same turn must see the first.
  const [hud, setHud] = useState(stored);
  useEffect(() => setHud(stored), [stored]);
  const [reset, setReset] = useState(0);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (preview.current) return ctx.slot('settings/hud-preview', preview.current);
    return undefined;
  }, [ctx]);
  const change = (patch: Partial<HudSettings>) => {
    setHud((current) => ({ ...current, ...patch }));
    ctx.call(hudSettingsSetService, patch)
      .catch((error: unknown) => ctx.logger.warn(`Could not change the HUD: ${String(error)}`));
  };

  const choose = (index: number, metric: HudMetric) => {
    const fields: HudSettings['fields'] = [...hud.fields];
    const other = fields.indexOf(metric);
    const previous = fields[index];
    if (other !== -1 && previous) fields[other] = previous;
    fields[index] = metric;
    change({ fields });
  };
  const toggle = (key: 'ftpMarker' | 'ftpDuringIntervals' | 'averages' | 'progressRing' | 'countdown') => (
    <div className="st-setting">
      <div>
        {text[key]}
        {key === 'ftpMarker' && <p className="pv-muted">{text.markerHint}</p>}
      </div>
      <div className="st-options">
        <Toggle label={text[key]} on={hud[key]} onChange={(on) => change({ [key]: on })}>
          {hud[key] ? labels.on : labels.off}
        </Toggle>
      </div>
    </div>
  );
  return (
    <>
      <section className="pv-section st-card" aria-labelledby="hud-fields">
        <h2 id="hud-fields">{text.fields}</h2>
        <div className="st-hud-grid st-hud-fields">
          {hud.fields.map((metric, i) => (
            <label key={text.positions[i]}>
              {text.positions[i]}
              <select value={metric} onChange={(event) => choose(i, event.currentTarget.value as HudMetric)}>
                {HUD_METRICS.map((option) => <option key={option} value={option}>{text.metrics[option]}</option>)}
              </select>
            </label>
          ))}
        </div>
        <p className="pv-muted">{text.swap}</p>
      </section>
      <section className="pv-section st-card" aria-labelledby="hud-dials">
        <h2 id="hud-dials">{text.dials}</h2>
        <p className="pv-muted">{text.hint}</p>
        <div ref={preview} className="st-hud-preview" />
        <div className="st-hud-grid" key={reset}>
          {(['power', 'heartRate', 'cadence'] as const).map((kind) =>
            <RangeEditor key={kind} kind={kind} range={hud[kind]} text={text} save={(value) => change({ [kind]: value })} />
          )}
        </div>
        {toggle('ftpMarker')}
        {hud.ftpMarker && toggle('ftpDuringIntervals')}
        {toggle('averages')}
      </section>
      <section className="pv-section st-card" aria-labelledby="hud-steps">
        <h2 id="hud-steps">{text.intervals}</h2>
        <div className="st-options" role="group" aria-labelledby="hud-steps">
          {([0, 1, 2] as const).map((depth) => (
            <button type="button" className="pv-chip" key={depth} aria-pressed={hud.repeatDepth === depth}
              onClick={() => change({ repeatDepth: depth })}>{text.modes[depth]}</button>
          ))}
        </div>
        <p className="pv-muted">{text.details[hud.repeatDepth]}</p>
        {toggle('progressRing')}
        {toggle('countdown')}
      </section>
      <button type="button" className={buttonClass('link', 'md', 'st-hud-reset')}
        onClick={() => { setReset(reset + 1); change(DEFAULT_HUD); }}>{text.reset}</button>
    </>
  );
}
