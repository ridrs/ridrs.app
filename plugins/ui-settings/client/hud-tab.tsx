// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DEFAULT_HUD, HUD_KEY, HUD_LIMITS, HUD_METRICS, HUD_MIN_SPAN,
  type HudMetric, type HudRange, type HudSettings,
  hudSettingsSchema, hudSettingsSetService, hudSettingsState,
} from '@ridrs/contracts';
import { BackPill, Button, HUD_INSETS, Toggle } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type CSSProperties, startTransition, useId, useLayoutEffect, useOptimistic, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

const parts = ['intervals', 'fields', 'route', 'power', 'heartRate', 'cadence'] as const;
type ElementKey = typeof parts[number];

const icons: Record<ElementKey, string> = {
  intervals: 'M3 19h18M5 15v-4h5V5h5v10h4V9h2',
  fields: 'M3 5h18v14H3zM9 5v14M15 5v14',
  route: 'M5 18a2 2 0 1 1 4 0 2 2 0 1 1-4 0M9 18h8a3 3 0 1 0 0-6H7a3 3 0 0 1 0-6h8M15 6a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  power: 'M14 2 4 14h7l-1 8 10-12h-7z',
  heartRate: 'M3 10C2 4 8 2 12 7c4-5 10-3 9 3M5 15l7 6 7-6M2 12h6l2-3 3 6 2-3h7',
  cadence: 'M20 9a8 8 0 0 0-14-2L4 10m0-5v5h5m-5 5a8 8 0 0 0 14 2l2-3m0 5v-5h-5',
};

// The sample belongs to the modal backdrop. Its actual panels are pointer shortcuts
// for the labelled controls, even when a metric wraps or the window changes size.
function Preview({ ctx, active, select }: {
  readonly ctx: UiContext;
  readonly active: ElementKey | undefined;
  readonly select: (key: ElementKey) => void;
}) {
  const preview = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layer = preview.current;
    const backdrop = layer?.parentElement;
    const frame = backdrop?.querySelector<HTMLElement>('.pv-dialog-frame');
    if (!layer || !backdrop || !frame) return;
    const release = ctx.slot('settings/hud-preview', layer);

    // The host owns the centred settings frame. Only inset the controls where
    // the sample reaches into it, including when a fourth or fifth metric wraps.
    const panels = () => layer.querySelectorAll<HTMLElement>('[data-hud-part]');
    const fit = () => {
      const { width, height } = backdrop.getBoundingClientRect();
      const bounds = frame.getBoundingClientRect();
      if (!width || !height) return;
      // Below the combined minimum width of the three upper panels, or on
      // very short screens, fit the sample while leaving the controls at 1:1.
      const scale = Math.max(.2, Math.min(1, width / 1104, (height - 220) / 400));
      layer.style.zoom = String(scale);
      // The title bar and edge spacing are in window pixels, even on a small screen.
      for (const [name, inset] of Object.entries(HUD_INSETS)) {
        layer.style.setProperty(name, scale === 1 ? inset : `calc(${inset} / ${scale})`);
      }
      const boxes = Array.from(panels(), (panel) => ({
        part: panel.dataset.hudPart, rect: panel.getBoundingClientRect(),
      }));
      const gap = 14;
      const edge = Math.max(0, ...boxes.map(({ part, rect }) => {
        if (part === 'route') return bounds.right - rect.left + gap;
        if (part === 'intervals') return rect.right - bounds.left + gap;
        return 0;
      }));
      // If the sides leave too little room, put the controls below both corners.
      const side = bounds.width - 2 * edge >= 320 ? edge : 0;
      let upper = 0;
      let lower = 0;
      for (const { part, rect } of boxes) {
        if (rect.right <= bounds.left + side - gap || rect.left >= bounds.right - side + gap) continue;
        if (part === 'intervals' || part === 'fields' || part === 'route') {
          upper = Math.max(upper, rect.bottom - bounds.top + gap);
        } else {
          lower = Math.max(lower, bounds.bottom - rect.top + gap);
        }
      }
      frame.style.setProperty('--hud-side', `${side}px`);
      frame.style.setProperty('--hud-top', `${upper}px`);
      frame.style.setProperty('--hud-bottom', `${lower}px`);
    };
    const resize = new ResizeObserver(fit);
    resize.observe(backdrop, { box: 'border-box' });
    resize.observe(frame, { box: 'border-box' });
    // Slot contributors mount in independent React roots after this commit.
    const observePanels = () => {
      for (const panel of panels()) resize.observe(panel);
    };
    const mounts = new MutationObserver(observePanels);
    mounts.observe(layer, { childList: true, subtree: true });
    observePanels();
    return () => {
      mounts.disconnect();
      resize.disconnect();
      for (const name of ['--hud-side', '--hud-top', '--hud-bottom']) frame.style.removeProperty(name);
      release();
    };
  }, [ctx]);
  return (
    <div ref={preview} className="st-hud-preview" data-testid="hud-preview" aria-hidden="true"
      style={HUD_INSETS as CSSProperties} data-active={active}
      onClickCapture={(event) => {
        if (!(event.target instanceof Element)) return;
        const part = event.target.closest<HTMLElement>('[data-hud-part]')?.dataset.hudPart;
        const key = parts.find((each) => each === part);
        if (key) select(key);
      }} />
  );
}

export function HudTab({ ctx, onReturn }: { readonly ctx: UiContext; readonly onReturn: () => void }) {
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
  const editor = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [backdrop, setBackdrop] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const panel = editor.current;
    if (!panel) return;
    setBackdrop(panel.closest('[role="dialog"]'));
    panel.focus();
  }, []);
  const select = (key: ElementKey) => {
    setActive(key);
    if (body.current) body.current.scrollTop = 0;
    editor.current?.focus({ preventScroll: true });
  };
  const close = () => {
    setActive(undefined);
    editor.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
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
    <button type="button" className="st-hud-edit" key={key} title={names[key]} aria-label={text.edit(names[key])}
      aria-expanded={key === active} aria-controls={key === active ? 'hud-options' : undefined}
      onClick={() => setActive(key === active ? undefined : key)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={icons[key]} />
      </svg>
      <span>{names[key]}</span>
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
                  {name}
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
    <div className="st-hud-page" data-dialog-fixed data-dialog-hud>
      <section className="st-hud" data-editing={active} ref={editor} tabIndex={-1} aria-label={labels.tabs.hud}>
        {backdrop && createPortal(<Preview ctx={ctx} active={active} select={select} />, backdrop)}
        <header className="st-hud-head">
          <BackPill onClick={onReturn} aria-label={labels.title} title={labels.title}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              strokeWidth="1.6" aria-hidden="true"><path d="M7 3 2 8l5 5M2 8h12" /></svg>
            {labels.title}
          </BackPill>
          <h1 id="hud-title">{active ? names[active] : labels.tabs.hud}
            {active && active !== 'fields' && active !== 'route' && active !== 'intervals' && <span> · {units[active]}</span>}
          </h1>
        </header>
        <div className="st-hud-body" ref={body}>
          <div className="st-hud-tools">{parts.map(button)}</div>
          {active ? (
            <section key={active} id="hud-options" aria-labelledby="hud-title" className="st-hud-options">
              {options(active)}
            </section>
          ) : <p className="pv-muted">{text.preview}</p>}
        </div>
        <footer className="st-hud-actions">
          <Button variant="link" onClick={() => { setReset(reset + 1); change(DEFAULT_HUD); }}>{text.reset}</Button>
          {active && <Button variant="primary" size="sm" onClick={close}>{text.done}</Button>}
        </footer>
      </section>
    </div>
  );
}
