// SPDX-License-Identifier: AGPL-3.0-or-later

import { activityStateChangedEvent, equipmentBicycleChangedEvent } from '@ridrs/contracts';
import { ActionButton, iconStyle, PREVIEW_CSS, reactComponent, useBack, userDocument } from '@ridrs/ui-preview';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import { type ReactNode, useEffect, useState } from 'react';
import {
  BICYCLE_DOCUMENT,
  type BicycleDocument,
  DEFAULT_BICYCLE,
  drivetrainOf,
  gearRange,
  groupsetName,
  groupsetsOf,
  MAKES,
  modesOf,
  resolveBicycle,
  type Specification,
  specificationOf,
  withDrivetrain,
} from '../bicycle.ts';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const WRENCH = new URL('./assets/icons/wrench.svg', import.meta.url).href;
const WAREHOUSE = new URL('./assets/icons/warehouse.svg', import.meta.url).href;
const DRIVETRAIN = new URL('./assets/icons/settings.svg', import.meta.url).href;
const INFO = new URL('./assets/icons/info.svg', import.meta.url).href;
/** By Valentin Zickner on Unsplash (Unsplash License, see the folder's README). */
const BICYCLE = new URL('./assets/pictures/bicycle.jpg', import.meta.url).href;

const CSS = `
/* The garage (docs/decisions/0126): a dark studio, settings on the left, the bicycle on the right.
   Its own class names avoid the endings Kinetic restyles (-title, -name, -label). */
.ga-garage { position: relative; isolation: isolate; container: ga-garage / inline-size; gap: 26px;
  min-height: 100%; padding: 36px 40px 36px 44px;
  background:
    linear-gradient(115deg, transparent 0 54%, rgb(150 180 230 / .045) 54% 61%, transparent 61% 66%,
      rgb(150 180 230 / .03) 66% 71%, transparent 71%),
    radial-gradient(70% 60% at 82% 18%, rgb(42 74 120 / .38), transparent 70%),
    linear-gradient(160deg, #0f1828, #070a12 70%); }
.ga-garage::before { content: ""; position: absolute; top: 34px; left: 0; width: 3px; height: 112px;
  border-radius: 0 2px 2px 0; background: var(--ridrs-accent); box-shadow: 0 0 14px rgb(204 255 0 / .55); }
[data-breakpoint="compact"] .ga-garage { padding: 20px 16px 24px 20px; }

.ga-head { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center;
  column-gap: 20px; row-gap: 6px; padding: 0 56px 18px 0; }
.ga-head::after { content: ""; position: absolute; left: 0; bottom: 0; width: 52px; height: 3px;
  background: var(--ridrs-accent); }
.ga-head .pv-glyph { width: 46px; height: 46px; }
.ga-head h1 { margin: 0; font-size: 46px; line-height: 1; letter-spacing: .01em; }
.ga-intro { grid-column: 2; margin: 0; color: var(--ridrs-text-muted); }
[data-breakpoint="compact"] .ga-head .pv-glyph { width: 32px; height: 32px; }
[data-breakpoint="compact"] .ga-head h1 { font-size: 32px; }
@container ga-garage (max-width: 620px) { .ga-intro { grid-column: 1 / -1; } }

.ga-notice { margin: 0; padding: 10px 14px; border-radius: var(--ridrs-radius); background: var(--ridrs-surface-raised);
  color: var(--ridrs-warn); }

/* Two columns: the picture's box starts 121 px left of its column, under the settings' edge, where
   its mask is still transparent, so the back wheel stands about 120 px from the settings. */
.ga-body { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 28px; }
@container ga-garage (max-width: 880px) { .ga-body { grid-template-columns: minmax(0, 1fr); } }
.ga-settings { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 26px; min-width: 0; }

.ga-section { display: flex; flex-direction: column; gap: 14px; }
.ga-section > h2 { margin: 0; font-size: 20px; letter-spacing: .02em; }
.ga-section > h2::before { content: "/"; margin-right: 10px; color: var(--ridrs-accent); }

.ga-row { display: grid; grid-template-columns: 150px minmax(0, 1fr); align-items: center; gap: 12px; }
@container ga-garage (max-width: 520px) { .ga-row { grid-template-columns: minmax(0, 1fr); } }
.ga-field { box-sizing: border-box; width: 100%; max-width: 360px; height: 48px; padding: 0 16px; border: 0;
  border-radius: var(--ridrs-radius-sm); box-shadow: var(--ridrs-edge); background: rgb(255 255 255 / .04);
  color: var(--ridrs-text); font: 600 17px var(--ridrs-font-text); }

.ga-stepper { display: flex; align-items: center; gap: 12px; }
.ga-step { display: inline-grid; place-items: center; flex: none; width: 46px; height: 46px; padding: 0; border: 0;
  border-radius: var(--ridrs-radius-sm); box-shadow: var(--ridrs-edge);
  background: linear-gradient(160deg, #1b2b47, #101a2c); color: var(--ridrs-text); font: 400 24px/1 var(--ridrs-font-text);
  cursor: pointer; }
.ga-value { min-width: 112px; font-size: 24px; font-weight: 500; text-align: center; font-variant-numeric: tabular-nums; }

.ga-drive { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 4px 20px;
  padding: 18px 22px; border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-edge);
  background: linear-gradient(160deg, rgb(27 45 77 / .75), rgb(13 22 38 / .75)); }
.ga-drive > .pv-glyph { grid-row: span 3; width: 58px; height: 58px; color: var(--ridrs-text-muted); }
.ga-drive h3 { margin: 0 0 4px; font-size: 18px; letter-spacing: .01em; overflow-wrap: anywhere; }
.ga-teeth { margin: 0; color: var(--ridrs-text-muted); font-variant-numeric: tabular-nums; }
@container ga-garage (max-width: 520px) { .ga-drive > .pv-glyph { display: none; } .ga-drive { grid-template-columns: minmax(0, 1fr); } }

/* Selected is filled volt; the cyan ring of the shell alone shows the focus (AGENTS.md rule 12). */
.ga-options { display: flex; flex-wrap: wrap; gap: 10px; }
.ga-choice { align-items: start; }
.ga-choice > span { padding-top: 13px; }
.ga-option { min-height: 46px; padding: 0 22px; border: 0; border-radius: var(--ridrs-radius-pill);
  box-shadow: var(--ridrs-edge); background: #141d2e; color: var(--ridrs-text);
  font: 500 15px var(--ridrs-font-text); cursor: pointer; transition: background var(--ridrs-ease), box-shadow var(--ridrs-ease); }
.ga-option[aria-pressed="true"] { background: var(--ridrs-accent); color: var(--ridrs-accent-text); font-weight: 600;
  box-shadow: 0 0 18px rgb(204 255 0 / .35); }
.ga-about { display: flex; align-items: flex-start; gap: 10px; margin: 0; color: var(--ridrs-text-muted); }
.ga-about .pv-glyph { margin-top: 2px; color: var(--ridrs-info); }

/* The bicycle: a picture that fades into the page on its left and at its foot, no frame. */
.ga-bike { position: relative; min-height: 420px; margin: -8px -40px -36px -121px; overflow: hidden;
  pointer-events: none; }
/* Sized by the box's width alone, so the bike keeps its size and place however tall the settings are. */
.ga-bike img { position: absolute; top: 50%; left: 0; width: 100%; height: auto; aspect-ratio: 1; transform: translateY(-50%);
  -webkit-mask: linear-gradient(to right, transparent, #000 24%),
    linear-gradient(to bottom, transparent, #000 16%, #000 80%, transparent);
  -webkit-mask-composite: source-in;
  mask: linear-gradient(to right, transparent, #000 24%) intersect,
    linear-gradient(to bottom, transparent, #000 16%, #000 80%, transparent); }
.ga-bike [data-credits] { position: absolute; right: 16px; bottom: 10px; color: rgb(242 245 250 / .55);
  font: var(--ridrs-size-label) var(--ridrs-font-mono); text-shadow: 0 1px 4px rgb(0 0 0 / .6); }
@container ga-garage (max-width: 880px) {
  .ga-bike { order: -1; min-height: 0; height: clamp(200px, 42cqw, 320px); margin: 0 -40px 0 -44px; }
  .ga-bike img { top: 0; height: 100%; aspect-ratio: auto; transform: none; object-fit: cover; object-position: 62% 52%; -webkit-mask: linear-gradient(to top, transparent, #000 30%);
    mask: linear-gradient(to top, transparent, #000 30%); } }
[data-breakpoint="compact"] .ga-bike { margin-right: -16px; margin-left: -20px; }
`;

/** The bicycle, kept at once; every change is handed to the next ride right away (ADR 0060). */
const useDocument = userDocument(BICYCLE_DOCUMENT, DEFAULT_BICYCLE);

function useBicycle(ctx: UiContext) {
  const [document, change] = useDocument(ctx);
  const update = (edit: (current: BicycleDocument) => BicycleDocument) =>
    change((current) => {
      const next = edit(current);
      ctx.events.publish(equipmentBicycleChangedEvent, resolveBicycle(next));
      return next;
    });
  return [document, update] as const;
}

/** Whether a ride is under way: a change then applies to the next ride. */
function useRiding(ctx: UiContext): boolean {
  const [riding, setRiding] = useState(false);
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) =>
        setRiding(payload.state === 'running' || payload.state === 'paused'),
      ),
    [ctx],
  );
  return riding;
}

/** Smallest to largest teeth, as a range: 11–34. */
const range = (teeth: readonly number[]) => {
  const [smallest, largest] = [Math.min(...teeth), Math.max(...teeth)];
  return smallest === largest ? String(smallest) : `${smallest}–${largest}`;
};

/**
 * The drivetrain by its make and setup, `Shimano Di2 2 × 12`: the specification's name up to its
 * teeth, which the panel shows as ranges below it.
 */
const drivetrainName = (spec: Specification) => spec.name.split(',')[0]?.trim() ?? spec.name;

/** The make of the single-speed's specification. */
const SINGLE_SPEED = 'Single-speed';

/** The option the document names, or the groupset's default where it names none of its own. */
function optionOf(options: { readonly default: string; readonly options: readonly { readonly id: string }[] }, id: string) {
  return options.options.some((option) => option.id === id) ? id : options.default;
}

/** One tooth more or less, within the single-speed's range. */
function stepTeeth(range: { readonly min: number; readonly max: number }, teeth: number | undefined, step: 1 | -1) {
  return Math.min(range.max, Math.max(range.min, (teeth ?? range.min) + step));
}

/** What manual shifting means with this groupset's controls (brief 19, G3). */
function manualAbout(text: Messages, spec: Specification, chainrings: number): string {
  if (spec.shifting.system === 'sram-axs') {
    return chainrings > 1 ? text.manual.paddles : text.manual.paddlesOneRing;
  }
  return chainrings > 1 ? text.modes.manual.about : text.manual.oneRing;
}

/** Minus, the value, plus: a value that steps, announced by its name. */
function GarageNumberStepper({
  name,
  lower,
  raise,
  value,
  onStep,
}: {
  readonly name: string;
  readonly lower: string;
  readonly raise: string;
  readonly value: string;
  readonly onStep: (direction: 1 | -1) => void;
}) {
  return (
    <div className="ga-row">
      <span>{name}</span>
      <div className="ga-stepper">
        <button type="button" className="ga-step" aria-label={lower} onClick={() => onStep(-1)}>
          −
        </button>
        <output className="ga-value" aria-label={name}>
          {value}
        </output>
        <button type="button" className="ga-step" aria-label={raise} onClick={() => onStep(1)}>
          +
        </button>
      </div>
    </div>
  );
}

/** A set of toggles of which one is on, filled volt. */
function GarageSegmentedControl<T extends string | number>({
  name,
  options,
  selected,
  label,
  onSelect,
}: {
  readonly name: string;
  readonly options: readonly T[];
  readonly selected: T;
  readonly label: (option: T) => string;
  readonly onSelect: (option: T) => void;
}) {
  return (
    <div className="ga-options" role="group" aria-label={name}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className="ga-option"
          aria-pressed={selected === option}
          onClick={() => onSelect(option)}
        >
          {label(option)}
        </button>
      ))}
    </div>
  );
}

function GarageSection({ heading, children }: { readonly heading: string; readonly children: ReactNode }) {
  return (
    <section className="ga-section">
      <h2>{heading}</h2>
      {children}
    </section>
  );
}

function DrivetrainInfoPanel({
  name,
  chainrings,
  cassette,
}: {
  readonly name: string;
  readonly chainrings: string;
  readonly cassette: string;
}) {
  return (
    <div className="ga-drive">
      <span className="pv-glyph" aria-hidden="true" style={iconStyle(DRIVETRAIN)} />
      <h3>{name}</h3>
      <p className="ga-teeth">{chainrings}</p>
      <p className="ga-teeth">{cassette}</p>
    </div>
  );
}

/** The bicycle in a dark studio: decoration, with the credits its license asks for. */
function BicycleVisualization({ credits }: { readonly credits: string }) {
  return (
    <div className="ga-bike" data-bicycle-picture>
      <img src={BICYCLE} alt="" decoding="async" />
      <small data-credits>{credits}</small>
    </div>
  );
}

function GarageView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const [bicycle, update] = useBicycle(ctx);
  const riding = useRiding(ctx);
  const [name, setName] = useState<string>();
  useBack(ctx);
  const { spec, chainrings, sprockets } = drivetrainOf(bicycle);
  const modes = modesOf(spec);
  const gears = gearRange(bicycle);
  const ratio = (value: number) => localizeNumber(value.toFixed(2), language);
  const mode = modes.includes(bicycle.shiftMode) ? bicycle.shiftMode : 'manual';

  return (
    <div className="pv-page ga-garage" data-dialog-wide>
      <style>{PREVIEW_CSS}</style>
      <style>{CSS}</style>
      <header className="ga-head">
        <span className="pv-glyph" aria-hidden="true" style={iconStyle(WRENCH)} />
        <h1>{text.title}</h1>
        <p className="ga-intro">{text.intro}</p>
      </header>
      {riding ? (
        <p className="ga-notice" role="status">
          {text.riding}
        </p>
      ) : null}

      <div className="ga-body">
        <div className="ga-settings">
          <GarageSection heading={text.bicycle}>
            <label className="ga-row">
              <span>{text.name}</span>
              <input
                className="ga-field"
                aria-label={text.name}
                maxLength={40}
                value={name ?? bicycle.name}
                onChange={(event) => {
                  setName(event.target.value);
                  const kept = event.target.value.trim();
                  if (kept !== '') update((b) => ({ ...b, name: kept }));
                }}
              />
            </label>
            <GarageNumberStepper
              name={text.weight}
              lower={text.lowerWeight}
              raise={text.raiseWeight}
              value={`${localizeNumber(bicycle.mass.toFixed(1), language)} kg`}
              onStep={(d) =>
                update((b) => ({ ...b, mass: Math.min(25, Math.max(5, Math.round((b.mass + 0.5 * d) * 10) / 10)) }))
              }
            />
          </GarageSection>

          <GarageSection heading={text.drivetrain}>
            <DrivetrainInfoPanel
              name={drivetrainName(spec)}
              chainrings={text.chainrings(range(chainrings))}
              cassette={text.cassette(range(sprockets))}
            />
            {spec.shifting.system === 'none' ? null : (
              <>
                <GarageSegmentedControl
                  name={text.shiftingMode}
                  options={modes}
                  selected={mode}
                  label={(mode) => text.modes[mode].label}
                  onSelect={(mode) => update((b) => ({ ...b, shiftMode: mode }))}
                />
                <p className="ga-about">
                  <span className="pv-glyph" aria-hidden="true" style={iconStyle(INFO)} />
                  {mode === 'manual' ? manualAbout(text, spec, chainrings.length) : text.modes[mode].about}
                </p>
              </>
            )}
          </GarageSection>

          <GarageSection heading={text.components}>
            <div className="ga-row ga-choice">
              <span aria-hidden="true">{text.make}</span>
              <GarageSegmentedControl
                name={text.make}
                options={MAKES}
                selected={spec.make}
                label={(make) => (make === SINGLE_SPEED ? text.singleSpeed : make)}
                onSelect={(make) => {
                  const first = groupsetsOf(make)[0];
                  if (first && make !== spec.make) update((b) => withDrivetrain(b, { groupset: first.id }));
                }}
              />
            </div>
            {'chainringOptions' in spec ? (
              <>
                {groupsetsOf(spec.make).length > 1 ? (
                  <div className="ga-row ga-choice">
                    <span aria-hidden="true">{text.groupset}</span>
                    <GarageSegmentedControl
                      name={text.groupset}
                      options={groupsetsOf(spec.make).map((g) => g.id)}
                      selected={spec.id}
                      label={(id) => groupsetName(specificationOf(id))}
                      onSelect={(id) => {
                        if (id !== spec.id) update((b) => withDrivetrain(b, { groupset: id }));
                      }}
                    />
                  </div>
                ) : null}
                <div className="ga-row ga-choice">
                  <span aria-hidden="true">{text.chainringOptions}</span>
                  <GarageSegmentedControl
                    name={text.chainringOptions}
                    options={spec.chainringOptions.options.map((o) => o.id)}
                    selected={optionOf(spec.chainringOptions, bicycle.chainrings)}
                    label={(id) => id}
                    onSelect={(id) => update((b) => withDrivetrain(b, { chainrings: id }))}
                  />
                </div>
                <div className="ga-row ga-choice">
                  <span aria-hidden="true">{text.cassetteOptions}</span>
                  <GarageSegmentedControl
                    name={text.cassetteOptions}
                    options={spec.cassetteOptions.options.map((o) => o.id)}
                    selected={optionOf(spec.cassetteOptions, bicycle.cassette)}
                    label={(id) => id}
                    onSelect={(id) => update((b) => withDrivetrain(b, { cassette: id }))}
                  />
                </div>
              </>
            ) : (
              <>
                <GarageNumberStepper
                  name={text.chainring}
                  lower={text.lowerChainring}
                  raise={text.raiseChainring}
                  value={String(chainrings[0])}
                  onStep={(d) =>
                    update((b) => withDrivetrain(b, { chainrings: String(stepTeeth(spec.chainringRange, chainrings[0], d)) }))
                  }
                />
                <GarageNumberStepper
                  name={text.cog}
                  lower={text.lowerCog}
                  raise={text.raiseCog}
                  value={String(sprockets[0])}
                  onStep={(d) =>
                    update((b) => withDrivetrain(b, { cassette: String(stepTeeth(spec.cogRange, sprockets[0], d)) }))
                  }
                />
              </>
            )}
            <p className="ga-about" data-gears>
              {text.gears(gears.count, ratio(gears.easiest), ratio(gears.hardest))}
            </p>
          </GarageSection>
        </div>
        <BicycleVisualization credits={text.pictureCredits} />
      </div>
    </div>
  );
}

export const GarageScreen = reactComponent((ctx) => <GarageView ctx={ctx} />);
function GarageActionView({ ctx }: { readonly ctx: UiContext }) {
  return <ActionButton ctx={ctx} screen="garage" label={useMessages(ctx, messages).title} icon={WAREHOUSE} />;
}

export const GarageAction = reactComponent((ctx) => <GarageActionView ctx={ctx} />);
