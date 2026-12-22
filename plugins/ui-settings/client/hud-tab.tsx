// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DEFAULT_HUD,
  HUD_KEY,
  HUD_LIMITS,
  HUD_METRICS,
  HUD_MIN_SPAN,
  type HudMetric,
  type HudRange,
  type HudSettings,
  hudSettingsSchema,
  hudSettingsSetService,
  hudSettingsState,
} from '@ridrs/contracts';
import { Button, HUD_INSETS, Toggle } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type CSSProperties, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

const units = { power: 'W', heartRate: 'bpm', cadence: 'rpm' } as const;

function RangeEditor({
  kind,
  range,
  text,
  save,
}: {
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
    <div className="st-setting st-hud-scale">
      <div>
        {text.scale} · {units[kind]}
        <p className="pv-muted">{text.hint}</p>
      </div>
      <div className="st-hud-range" role="group" aria-label={text.metrics[kind]}>
        {(['min', 'max'] as const).map((end) => (
          <label key={end}>
            {text[end]}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={limit}
              step={1}
              placeholder={text.auto}
              value={shown[end] ?? ''}
              aria-invalid={!valid}
              aria-describedby={valid ? undefined : error}
              onChange={(event) => {
                const input = event.currentTarget;
                setDraft({ ...shown, [end]: input.value === '' ? null : input.valueAsNumber });
              }}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
            />
          </label>
        ))}
      </div>
      {!valid && (
        <p className="pv-muted" role="alert" id={error}>
          {text.invalid(limit, HUD_MIN_SPAN)}
        </p>
      )}
    </div>
  );
}

const parts = ['intervals', 'fields', 'route', 'power', 'heartRate', 'cadence'] as const;
type ElementKey = (typeof parts)[number];

const icons: Record<ElementKey, string> = {
  intervals: 'M3 19h18M5 15v-4h5V5h5v10h4V9h2',
  fields: 'M3 5h18v14H3zM9 5v14M15 5v14',
  route:
    'M5 18a2 2 0 1 1 4 0 2 2 0 1 1-4 0M9 18h8a3 3 0 1 0 0-6H7a3 3 0 0 1 0-6h8M15 6a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  power: 'M14 2 4 14h7l-1 8 10-12h-7z',
  heartRate: 'M3 10C2 4 8 2 12 7c4-5 10-3 9 3M5 15l7 6 7-6M2 12h6l2-3 3 6 2-3h7',
  cadence: 'M20 9a8 8 0 0 0-14-2L4 10m0-5v5h5m-5 5a8 8 0 0 0 14 2l2-3m0 5v-5h-5',
};

// The sample belongs to the modal backdrop. Its actual panels are pointer shortcuts
// for the labelled controls, even when a metric wraps or the window changes size.
function Preview({
  ctx,
  active,
  select,
}: {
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
      // Keep the normal menu width. On short screens leave room between the
      // top panels and dials for the settings header and two scrolling panes.
      const scale = Math.max(0.2, Math.min(1, width / 1104, (height - 380) / 560));
      layer.style.zoom = String(scale);
      // The title bar and edge spacing are in window pixels, even on a small screen.
      for (const [name, inset] of Object.entries(HUD_INSETS)) {
        layer.style.setProperty(name, scale === 1 ? inset : `calc(${inset} / ${scale})`);
      }
      const boxes = Array.from(panels(), (panel) => ({
        part: panel.dataset.hudPart,
        rect: panel.getBoundingClientRect(),
      }));
      const gap = 14;
      let centre = 0;
      let corners = 0;
      let side = 0;
      let lower = 0;
      for (const { part, rect } of boxes) {
        if (rect.right <= bounds.left - gap || rect.left >= bounds.right + gap) continue;
        const bottom = rect.bottom - bounds.top + gap;
        if (part === 'fields') {
          centre = Math.max(centre, bottom);
        } else if (part === 'intervals' || part === 'route') {
          corners = Math.max(corners, bottom);
          const overlap = part === 'route' ? bounds.right - rect.left : rect.right - bounds.left;
          side = Math.max(side, overlap + gap);
        } else {
          lower = Math.max(lower, bounds.bottom - rect.top + gap);
        }
      }
      // Only the header fits between the corners. The menu and tab panel
      // always get their usual full width below them.
      const between = width >= 768 && corners > centre && bounds.width - 2 * side >= 460;
      frame.style.setProperty('--hud-top', `${between ? centre : Math.max(centre, corners)}px`);
      frame.style.setProperty('--hud-side', `${between ? side : 0}px`);
      frame.style.setProperty('--hud-header', `${between ? corners - centre : 0}px`);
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
      for (const name of ['--hud-top', '--hud-side', '--hud-header', '--hud-bottom'])
        frame.style.removeProperty(name);
      release();
    };
  }, [ctx]);
  return (
    <div
      ref={preview}
      className="st-hud-preview"
      data-testid="hud-preview"
      aria-hidden="true"
      style={HUD_INSETS as CSSProperties}
      data-active={active}
      onClickCapture={(event) => {
        if (!(event.target instanceof Element)) return;
        const part = event.target.closest<HTMLElement>('[data-hud-part]')?.dataset.hudPart;
        const key = parts.find((each) => each === part);
        if (key) select(key);
      }}
    />
  );
}

export function HudTab({ ctx }: { readonly ctx: UiContext }) {
  const labels = useMessages(ctx, messages);
  const text = labels.hud;
  const stored = useStateEntries(ctx, hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD;
  // Outstanding edits cover the latest snapshot until the last of them is saved. They are merged,
  // so the newest value of a setting wins whatever order they finish in. `useOptimistic` drops
  // them one by one in no fixed order: an older edit could cover a newer snapshot for a moment,
  // and the next choice was then built on it.
  const [edits, setEdits] = useState<{
    readonly open: number;
    readonly patch: Partial<HudSettings>;
  }>({ open: 0, patch: {} });
  const hud: HudSettings = { ...stored, ...edits.patch };
  const [reset, setReset] = useState(0);
  const [active, setActive] = useState<ElementKey>();
  const editor = useRef<HTMLElement>(null);
  const optionsPanel = useRef<HTMLElement>(null);
  const [backdrop, setBackdrop] = useState<Element | null>(null);
  useLayoutEffect(() => {
    setBackdrop(editor.current?.closest('[role="dialog"]') ?? null);
  }, []);
  useLayoutEffect(() => {
    if (active) optionsPanel.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const select = (key: ElementKey) => {
    setActive(key);
    editor.current
      ?.querySelector<HTMLButtonElement>(`[data-element="${key}"]`)
      ?.focus({ preventScroll: true });
    if (key === active) optionsPanel.current?.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    setActive(undefined);
    editor.current
      ?.closest('.st-settings')
      ?.querySelector<HTMLButtonElement>('#settings-tab-hud')
      ?.focus();
  };
  const change = (patch: Partial<HudSettings>) => {
    setEdits((now) => ({ open: now.open + 1, patch: { ...now.patch, ...patch } }));
    void ctx
      .call(hudSettingsSetService, patch)
      .catch((error: unknown) => ctx.logger.warn(`Could not change the HUD: ${String(error)}`))
      .finally(() =>
        setEdits((now) => (now.open > 1 ? { ...now, open: now.open - 1 } : { open: 0, patch: {} })),
      );
  };

  const choose = (index: number, metric: HudMetric | null) => {
    const fields: HudSettings['fields'] = [...hud.fields];
    const other = metric === null ? -1 : fields.indexOf(metric);
    if (other !== -1) fields[other] = fields[index] ?? null;
    fields[index] = metric;
    change({ fields });
  };
  const names = {
    fields: text.fields,
    intervals: text.intervals,
    route: text.route,
    ...text.metrics,
  };
  const button = (key: ElementKey) => (
    <button
      type="button"
      className="pv-chip st-hud-edit"
      data-element={key}
      key={key}
      title={names[key]}
      aria-label={text.edit(names[key])}
      aria-expanded={key === active}
      aria-controls={key === active ? 'hud-options' : undefined}
      onClick={() => setActive(key === active ? undefined : key)}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={icons[key]} />
      </svg>
      <span>{names[key]}</span>
    </button>
  );
  const toggle = (
    key:
      | 'ftpMarker'
      | 'lthrMarker'
      | 'ftpDuringIntervals'
      | 'progressRing'
      | 'countdown'
      | 'powerAverageMarker'
      | 'heartRateAverageMarker',
  ) => {
    const average = key === 'powerAverageMarker' || key === 'heartRateAverageMarker';
    const label = average ? text.averageMarker : text[key];
    return (
      <div className="st-setting">
        <div>
          {label}
          {average && <p className="pv-muted">{text.averageHint}</p>}
        </div>
        <div className="st-options">
          <Toggle label={label} on={hud[key]} onChange={(on) => change({ [key]: on })}>
            {hud[key] ? labels.on : labels.off}
          </Toggle>
        </div>
      </div>
    );
  };
  const empty = hud.fields.indexOf(null);
  const add = HUD_METRICS.find((metric) => !hud.fields.includes(metric));
  const options = (key: ElementKey) => {
    switch (key) {
      case 'fields':
        return (
          <>
            <div className="st-hud-grid">
              {hud.fields.map((metric, i) => {
                const name = hud.fields.length === 3 ? text.positions[i] : text.extended[i];
                const remove = metric === null ? undefined : text.remove(text.metrics[metric]);
                return (
                  <div className="st-hud-field" key={name}>
                    <label>
                      {name}
                      <select
                        aria-label={name}
                        value={metric ?? ''}
                        onChange={(event) =>
                          choose(i, (event.currentTarget.value as HudMetric | '') || null)
                        }
                      >
                        <option value="">{text.empty}</option>
                        {HUD_METRICS.map((option) => (
                          <option key={option} value={option}>
                            {text.metrics[option]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {remove && (
                      <button
                        type="button"
                        className="pv-icon st-hud-remove"
                        aria-label={remove}
                        title={remove}
                        onClick={() => choose(i, null)}
                      >
                        <svg
                          aria-hidden="true"
                          width="16"
                          height="16"
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        >
                          <path d="M4 4l8 8M12 4l-8 8" />
                        </svg>
                      </button>
                    )}
                  </div>
                );
              })}
              {(empty !== -1 || hud.fields.length < 5) && add && (
                <Button
                  size="sm"
                  onClick={() => choose(empty === -1 ? hud.fields.length : empty, add)}
                >
                  <span aria-hidden="true">+</span>
                  {text.add}
                </Button>
              )}
            </div>
            <div className="pv-row">
              <p className="pv-muted">{text.swap}</p>
              {hud.fields.length > 3 && hud.fields.at(-1) === null && (
                <Button variant="link" onClick={() => change({ fields: hud.fields.slice(0, -1) })}>
                  {text.removeEmpty}
                </Button>
              )}
            </div>
            {toggle('progressRing')}
          </>
        );
      case 'route':
        return (
          <label className="st-setting">
            {text.routeDistance}
            <select
              value={hud.routeDistance}
              onChange={(event) =>
                change({ routeDistance: event.currentTarget.value as HudSettings['routeDistance'] })
              }
            >
              {hudSettingsSchema.shape.routeDistance.options.map((mode) => (
                <option key={mode} value={mode}>
                  {text.distances[mode]}
                </option>
              ))}
            </select>
          </label>
        );
      case 'intervals':
        return (
          <>
            <div className="st-options" role="group" aria-label={text.intervals}>
              {([0, 1, 2] as const).map((depth) => (
                <button
                  type="button"
                  className="pv-chip"
                  key={depth}
                  aria-pressed={hud.repeatDepth === depth}
                  onClick={() => change({ repeatDepth: depth })}
                >
                  {text.modes[depth]}
                </button>
              ))}
            </div>
            <p className="pv-muted">{text.details[hud.repeatDepth]}</p>
            {toggle('countdown')}
          </>
        );
      default:
        return (
          <>
            <RangeEditor
              key={reset}
              kind={key}
              range={hud[key]}
              text={text}
              save={(value) => change({ [key]: value })}
            />
            {key === 'power' && toggle('ftpMarker')}
            {key === 'power' && hud.ftpMarker && toggle('ftpDuringIntervals')}
            {key === 'heartRate' && toggle('lthrMarker')}
            {key === 'power' && toggle('powerAverageMarker')}
            {key === 'heartRate' && toggle('heartRateAverageMarker')}
          </>
        );
    }
  };

  return (
    <>
      <section
        ref={editor}
        className="pv-section st-card"
        data-dialog-hud
        aria-labelledby="hud-title"
      >
        {backdrop && createPortal(<Preview ctx={ctx} active={active} select={select} />, backdrop)}
        <h2 id="hud-title">
          {labels.tabs.hud}
          <Button
            variant="link"
            onClick={() => {
              setReset(reset + 1);
              change(DEFAULT_HUD);
            }}
          >
            {text.reset}
          </Button>
        </h2>
        <p className="pv-muted">{text.preview}</p>
        <div className="st-hud-tools">{parts.map(button)}</div>
      </section>
      {active && (
        <section
          key={active}
          ref={optionsPanel}
          id="hud-options"
          aria-labelledby="hud-option-title"
          className="pv-section st-card st-hud-options"
        >
          <h2 id="hud-option-title">
            {names[active]}
            <Button variant="link" onClick={close}>
              {text.done}
            </Button>
          </h2>
          {options(active)}
        </section>
      )}
    </>
  );
}
