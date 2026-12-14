// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DEFAULT_HUD, HUD_KEY, HUD_LIMITS, HUD_METRICS, HUD_MIN_SPAN,
  type HudMetric, type HudRange, type HudSettings,
  hudSettingsSchema, hudSettingsSetService, hudSettingsState,
} from '@ridrs/contracts';
import { buttonClass, Toggle } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { startTransition, useId, useLayoutEffect, useOptimistic, useRef, useState } from 'react';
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

type ElementKey = 'fields' | 'intervals' | 'route' | keyof typeof units;

// Scale the whole ride surface together. Keep the editing controls at the user's text size.
function Preview({ ctx }: { readonly ctx: UiContext }) {
  const frame = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = frame.current;
    const surface = preview.current;
    if (!host || !surface) return undefined;
    const fit = () => {
      if (host.clientWidth) surface.style.transform = `scale(${host.clientWidth / 1440})`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    const release = ctx.slot('settings/hud-preview', surface);
    return () => { observer.disconnect(); release(); };
  }, [ctx]);
  return (
    <div className="st-hud-frame" ref={frame}>
      <div className="st-hud-preview" ref={preview} data-testid="hud-preview" inert />
    </div>
  );
}

export function HudTab({ ctx }: { readonly ctx: UiContext }) {
  const labels = useMessages(ctx, messages);
  const text = labels.hud;
  const stored = useStateEntries(ctx, hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD;
  // Reapply outstanding edits over the latest snapshot. An older acknowledgement must
  // never undo a second add, remove or swap while the settings store is still writing.
  const [hud, applyPatch] = useOptimistic(stored, (current, patch: Partial<HudSettings>) => ({
    ...current, ...patch,
  }));
  const [reset, setReset] = useState(0);
  const [active, setActive] = useState<ElementKey>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const close = () => {
    setActive(undefined);
    trigger.current?.focus();
  };
  const change = (patch: Partial<HudSettings>) => {
    startTransition(async () => {
      applyPatch(patch);
      await ctx.call(hudSettingsSetService, patch)
        .catch((error: unknown) => ctx.logger.warn(`Could not change the HUD: ${String(error)}`));
    });
  };

  const choose = (index: number, metric: HudMetric) => {
    const fields: HudSettings['fields'] = [...hud.fields];
    const other = fields.indexOf(metric);
    const previous = fields[index];
    if (other !== -1 && previous) fields[other] = previous;
    fields[index] = metric;
    change({ fields });
  };
  const names = { fields: text.fields, intervals: text.intervals, route: text.route, ...text.metrics };
  const button = (key: ElementKey) => (
    <button type="button" className={`st-hud-edit st-hud-${key}`} aria-label={text.edit(names[key])}
      aria-expanded={key === active} aria-controls={key === active ? 'hud-options' : undefined}
      onClick={(event) => {
        trigger.current = event.currentTarget;
        setActive(key === active ? undefined : key);
      }}>
      <span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 16 16 4a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
        </svg>
        {names[key]}
      </span>
    </button>
  );
  const toggle = (key: 'ftpMarker' | 'lthrMarker' | 'ftpDuringIntervals' | 'averages' | 'progressRing' | 'countdown') => (
    <div className="st-setting">
      <div title={key === 'averages' ? text.averageHint : undefined}>{text[key]}</div>
      <div className="st-options">
        <Toggle label={text[key]} on={hud[key]} onChange={(on) => change({ [key]: on })}>
          {hud[key] ? labels.on : labels.off}
        </Toggle>
      </div>
    </div>
  );
  const add = HUD_METRICS.find((metric) => !hud.fields.includes(metric));
  const options = (key: ElementKey) => {
    switch (key) {
      case 'fields': return (
        <>
          <div className="st-hud-grid">
            {hud.fields.map((metric, i) => {
              const name = hud.fields.length === 3 ? text.positions[i] : text.extended[i];
              return (
                <label key={name}>
                  <select aria-label={name} value={metric} onChange={(event) => choose(i, event.currentTarget.value as HudMetric)}>
                    {HUD_METRICS.map((option) => <option key={option} value={option}>{text.metrics[option]}</option>)}
                  </select>
                </label>
              );
            })}
          </div>
          <div className="st-hud-actions">
            {hud.fields.length < 5 && add && <button type="button" className="pv-chip pv-sm"
              onClick={() => change({ fields: [...hud.fields, add] })}>{text.add}</button>}
            {hud.fields.length > 3 && <button type="button" className="pv-chip pv-sm"
              onClick={() => change({ fields: hud.fields.slice(0, -1) })}>{text.remove}</button>}
          </div>
          <p className="pv-muted">{text.swap}</p>
          {toggle('progressRing')}
        </>
      );
      case 'route': return (
        <label>
          {text.routeDistance}
          <select value={hud.routeDistance} onChange={(event) =>
            change({ routeDistance: event.currentTarget.value as HudSettings['routeDistance'] })}>
            {hudSettingsSchema.shape.routeDistance.options.map((mode) => (
              <option key={mode} value={mode}>{text.distances[mode]}</option>
            ))}
          </select>
        </label>
      );
      case 'intervals': return (
        <>
          <div className="st-options" role="group" aria-label={text.intervals}>
            {([0, 1, 2] as const).map((depth) => (
              <button type="button" className="pv-chip" key={depth} aria-pressed={hud.repeatDepth === depth}
                onClick={() => change({ repeatDepth: depth })}>{text.modes[depth]}</button>
            ))}
          </div>
          <p className="pv-muted">{text.details[hud.repeatDepth]}</p>
          {toggle('countdown')}
        </>
      );
      default: return (
        <>
          <RangeEditor key={reset} kind={key} range={hud[key]} text={text} save={(value) => change({ [key]: value })} />
          <p className="pv-muted">{text.hint}</p>
          {key === 'power' && toggle('ftpMarker')}
          {key === 'power' && hud.ftpMarker && toggle('ftpDuringIntervals')}
          {key === 'heartRate' && toggle('lthrMarker')}
          {key !== 'cadence' && toggle('averages')}
        </>
      );
    }
  };

  return (
    <section className="st-hud" aria-label={labels.tabs.hud}>
      <div className="st-hud-actions">
        <p className="pv-muted">{text.preview}</p>
        <button type="button" className={buttonClass('link', 'md')}
          onClick={() => { setReset(reset + 1); change(DEFAULT_HUD); }}>{text.reset}</button>
      </div>
      <div className="st-hud-stage">
        <Preview ctx={ctx} />
        <div className="st-hud-tools">
          {button('intervals')}
          {button('fields')}
          {button('route')}
          {button('power')}
          {button('heartRate')}
          {button('cadence')}
        </div>
        {active && (
          <section key={active} id="hud-options" aria-labelledby="hud-title" data-element={active}
            className="st-card pv-section st-hud-options">
            <h2 id="hud-title">{names[active]}
              {active !== 'fields' && active !== 'route' && active !== 'intervals' && ` · ${units[active]}`}
              <button type="button" className={buttonClass('link', 'md')} onClick={close}>{text.done}</button>
            </h2>
            {options(active)}
          </section>
        )}
      </div>
    </section>
  );
}
