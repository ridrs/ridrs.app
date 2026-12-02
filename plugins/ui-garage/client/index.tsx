// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  activityStateChangedEvent,
  DEFAULT_PROVIDER,
  type DataSource,
  type DataSourceChoice,
  dataSourceState,
  equipmentBicycleChangedEvent,
  athleteProfileState,
} from '@ridrs/contracts';
import { ActionButton, iconStyle, PREVIEW_CSS, reactComponent, useBack, userDocument } from '@ridrs/ui-preview';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import {
  BICYCLE_DOCUMENT,
  type BicycleDocument,
  DEFAULT_BICYCLE,
  drivetrainChanged,
  drivetrainOf,
  groupsetName,
  groupsetsOf,
  MAKES,
  modesOf,
  resolveBicycle,
  type Specification,
  specificationOf,
  withDefaultDrivetrain,
  withDrivetrain,
  withEditedDrivetrain,
} from '../bicycle.ts';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import { GearSuitabilityPanel, SUITABILITY_CSS } from './suitability.tsx';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const WRENCH = new URL('./assets/icons/wrench.svg', import.meta.url).href;
const WAREHOUSE = new URL('./assets/icons/warehouse.svg', import.meta.url).href;
const DRIVETRAIN = new URL('./assets/icons/settings.svg', import.meta.url).href;
const INFO = new URL('./assets/icons/info.svg', import.meta.url).href;
const EDIT = new URL('./assets/icons/pencil.svg', import.meta.url).href;
const BACK = new URL('./assets/icons/arrow-left.svg', import.meta.url).href;
const RESET = new URL('./assets/icons/rotate-ccw.svg', import.meta.url).href;
/** By Valentin Zickner on Unsplash (Unsplash License, see the folder's README). */
const BICYCLE = new URL('./assets/pictures/bicycle.jpg', import.meta.url).href;
/** The drivetrain editor's background (see the folder's README). */
const DRIVETRAIN_PICTURE = new URL('./assets/pictures/drivetrain.jpg', import.meta.url).href;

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

.ga-drive { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 20px;
  max-width: 560px; padding: 18px 18px 18px 22px; border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-edge);
  background: linear-gradient(160deg, rgb(27 45 77 / .75), rgb(13 22 38 / .75)); cursor: pointer;
  transition: box-shadow var(--ridrs-ease); }
.ga-drive:hover { box-shadow: var(--ridrs-edge), inset 0 0 0 1px rgb(150 180 230 / .28); }
.ga-drive > .pv-glyph { width: 58px; height: 58px; color: var(--ridrs-text-muted); }
.ga-drive h3 { margin: 0 0 4px; font-size: 18px; letter-spacing: .01em; overflow-wrap: anywhere; }
.ga-teeth { margin: 0; color: var(--ridrs-text-muted); font-variant-numeric: tabular-nums; }
.ga-drive .ga-mode { margin: 6px 0 0; color: var(--ridrs-info); font-weight: 600; }
@container ga-garage (max-width: 520px) {
  .ga-drive > .pv-glyph { display: none; } .ga-drive { grid-template-columns: minmax(0, 1fr) auto; } }

/* Edit, Cancel, Back: quiet outlined buttons; Save changes is filled volt, the one primary action. */
.ga-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 46px;
  padding: 0 22px; border: 0; border-radius: var(--ridrs-radius-pill); box-shadow: var(--ridrs-edge);
  background: #141d2e; color: var(--ridrs-text); font: 600 15px var(--ridrs-font-text); cursor: pointer;
  white-space: nowrap; }
.ga-button .pv-glyph { width: 18px; height: 18px; }
.ga-button.ga-primary { background: var(--ridrs-accent); color: var(--ridrs-accent-text); box-shadow: 0 0 18px rgb(204 255 0 / .3); }

/* The drivetrain editor (docs/decisions/0127): a page inside the garage, its footer below. */
.ga-crumbs { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-bottom: 8px; }
.ga-crumbs .ga-button { min-height: 40px; padding: 0 16px 0 12px; }
.ga-bike-name { margin: 0; color: var(--ridrs-text-muted); font: 500 var(--ridrs-size-label) var(--ridrs-font-mono);
  letter-spacing: .08em; text-transform: uppercase; overflow-wrap: anywhere; }
.ga-editor .ga-head { grid-template-columns: minmax(0, 1fr); }
.ga-editor .ga-intro { grid-column: 1; }
.ga-panel { display: flex; flex-direction: column; gap: 14px; padding: 20px 22px; border-radius: var(--ridrs-radius-lg);
  box-shadow: var(--ridrs-edge); background: linear-gradient(160deg, rgb(27 45 77 / .55), rgb(13 22 38 / .55)); }
.ga-panel > h2 { margin: 0; font-size: 18px; letter-spacing: .02em; }
.ga-panel > h2::before { content: "/"; margin-right: 10px; color: var(--ridrs-accent); }
.ga-stack { display: flex; flex-direction: column; gap: 10px; }
.ga-sub { color: var(--ridrs-text-muted); font-weight: 500; }
/* Chainrings and cassette side by side, a thin line between them. */
.ga-gears { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px 28px; }
.ga-gears > .ga-stack + .ga-stack { padding-left: 28px; border-left: 1px solid rgb(150 180 230 / .16); }
@container ga-garage (max-width: 620px) {
  .ga-gears { grid-template-columns: minmax(0, 1fr); }
  .ga-gears > .ga-stack + .ga-stack { padding-left: 0; border-left: 0; } }
.ga-editor .ga-stepper { flex-wrap: wrap; }
.ga-foot { position: sticky; bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 12px;
  margin: 0 -40px -36px -44px; padding: 18px 40px 24px 44px; border-top: 1px solid rgb(150 180 230 / .14);
  background: linear-gradient(to bottom, rgb(9 13 23 / .92), #070a12); }
.ga-foot .ga-spacer { flex: 1; }
[data-breakpoint="compact"] .ga-foot { margin: 0 -16px -24px -20px; padding: 14px 16px 18px 20px; }
/* The editor (ADR 0138): compact settings, setup suitability below them, beside the picture.
   The picture keeps most of the bicycle and darkens towards the settings. */
.ga-editor { gap: 22px; }
.ga-editor .ga-head { padding-bottom: 14px; }
.ga-editor .ga-body { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 20px; }
.ga-editor .ga-settings { gap: 12px; }
.ga-editor .ga-panel { gap: 12px; padding: 16px 18px; border-radius: var(--ridrs-radius);
  box-shadow: inset 0 0 0 1px rgb(150 180 230 / .16); background: linear-gradient(160deg, rgb(21 35 59 / .62), rgb(10 16 28 / .62)); }
.ga-editor .ga-panel > h2 { font-size: 16px; }
.ga-editor .ga-row { grid-template-columns: 110px minmax(0, 1fr); }
.ga-editor .ga-choice > span { padding-top: 9px; color: var(--ridrs-text-muted); }
.ga-editor .ga-options { gap: 8px; }
.ga-editor .ga-option { min-height: 38px; padding: 0 16px; font-size: 14px; }
.ga-editor .ga-step { width: 38px; height: 38px; font-size: 20px; }
.ga-editor .ga-value { min-width: 72px; font-size: 20px; }
.ga-editor .ga-about { font-size: var(--ridrs-size-small); line-height: 1.45; }
/* Chainrings and cassette in smaller pills, so three options fit in one line of each column. */
.ga-editor .ga-gears { column-gap: 20px; }
.ga-editor .ga-gears > .ga-stack + .ga-stack { padding-left: 20px; }
.ga-editor .ga-gears .ga-options { gap: 6px; }
.ga-editor .ga-gears .ga-option { min-height: 34px; padding: 0 11px; font-size: 13px; }
/* A mode's meaning is its tooltip, marked by an info icon in its button. */
.ga-option { display: inline-flex; align-items: center; gap: 8px; }
.ga-option-info { width: 14px; height: 14px; opacity: .7; }
/* The drivetrain fills the editor behind its settings: dark on the left, the rear wheel and the
   derailleur on the right; the suitability boxes lie at the foot of the right column. */
.ga-backdrop { position: absolute; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; }
.ga-backdrop img { width: 100%; height: 100%; object-fit: cover; object-position: 78% 50%; }
.ga-backdrop::after { content: ""; position: absolute; inset: 0;
  background: linear-gradient(90deg, rgb(8 12 22 / .55) 0%, transparent 55%), linear-gradient(0deg, rgb(7 10 18 / .7), transparent 35%); }
.ga-editor .ga-side { display: flex; flex-direction: column; justify-content: flex-end; min-width: 0; min-height: 300px; }
@container ga-garage (max-width: 880px) {
  .ga-editor .ga-body { grid-template-columns: minmax(0, 1fr); }
  .ga-editor .ga-side { min-height: 0; order: 1; }
  .ga-backdrop img { object-position: 85% 30%; opacity: .55; } }

/* The make as a dropdown that keeps to the arrow keys. */
.ga-dropdown { position: relative; justify-self: start; }
.ga-select { display: inline-flex; align-items: center; justify-content: space-between; gap: 16px; min-width: 210px;
  min-height: 38px; padding: 0 14px 0 16px; border: 0; border-radius: var(--ridrs-radius-sm);
  box-shadow: inset 0 0 0 1px rgb(150 180 230 / .28); background: rgb(255 255 255 / .04); color: var(--ridrs-text);
  font: 600 14px var(--ridrs-font-text); cursor: pointer; }
.ga-select[aria-expanded="true"] { box-shadow: inset 0 0 0 1px var(--ridrs-accent); }
.ga-chevron { width: 7px; height: 7px; border-right: 2px solid var(--ridrs-text-muted); border-bottom: 2px solid var(--ridrs-text-muted);
  transform: translateY(-2px) rotate(45deg); }
.ga-select[aria-expanded="true"] .ga-chevron { transform: translateY(2px) rotate(-135deg); }
.ga-menu { position: absolute; top: calc(100% + 6px); left: 0; z-index: 5; display: flex; flex-direction: column; gap: 2px;
  min-width: 100%; padding: 6px; border-radius: var(--ridrs-radius-sm); background: #0d1524;
  box-shadow: inset 0 0 0 1px rgb(150 180 230 / .22), var(--ridrs-shadow); }
.ga-menu-item { min-height: 34px; padding: 0 12px; border: 0; border-radius: 6px; background: none; color: var(--ridrs-text);
  font: 500 14px var(--ridrs-font-text); text-align: left; white-space: nowrap; cursor: pointer; }
.ga-menu-item:hover { background: rgb(150 180 230 / .1); }
.ga-menu-item[aria-pressed="true"] { background: var(--ridrs-accent); color: var(--ridrs-accent-text); font-weight: 600; }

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
/* The garage itself: the picture fills its right side from top to foot, behind the settings. */
@container ga-garage (min-width: 881px) {
  .ga-garage:not(.ga-editor) .ga-bike { position: absolute; z-index: -1; top: 0; right: 0; bottom: 0; width: 60%;
    min-height: 0; margin: 0; }
  .ga-garage:not(.ga-editor) .ga-bike img { inset: 0; width: 100%; height: 100%; aspect-ratio: auto; transform: none;
    object-fit: cover; object-position: 56% 62%;
    -webkit-mask: linear-gradient(to right, transparent, #000 34%); mask: linear-gradient(to right, transparent, #000 34%); } }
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

/** FTP and weight of the athlete profile the rider chose (ADR 0075), for climbing capability. */
function useChosenAthlete(ctx: UiContext): { readonly ftp?: number; readonly weight?: number } {
  const profiles = useStateEntries<DataSource<AthleteProfile>>(ctx, athleteProfileState);
  const choices = useStateEntries<DataSourceChoice>(ctx, dataSourceState);
  const provider = choices.get('athlete.profile')?.provider ?? DEFAULT_PROVIDER;
  const profile = profiles.get(provider)?.data;
  return { ftp: profile?.ftp, weight: profile?.weight };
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
  about,
  onSelect,
}: {
  readonly name: string;
  readonly options: readonly T[];
  readonly selected: T;
  readonly label: (option: T) => string;
  /** What an option means: its tooltip, marked by an info icon in the button. */
  readonly about?: (option: T) => string;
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
          title={about?.(option)}
          onClick={() => onSelect(option)}
        >
          {label(option)}
          {about ? <span className="pv-glyph ga-option-info" aria-hidden="true" style={iconStyle(INFO)} /> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * A dropdown that keeps to the arrow keys (AGENTS.md rule 12): a native select would keep the
 * arrows to itself. Its button shows the choice; Enter opens the options below it, where the
 * arrows move and Enter chooses; Back or a click elsewhere closes them. Open, the options are a
 * group of toggles like the others, the chosen one filled volt.
 */
function GarageDropdown<T extends string>({
  name,
  options,
  selected,
  label,
  onSelect,
  closeRef,
}: {
  readonly name: string;
  readonly options: readonly T[];
  readonly selected: T;
  readonly label: (option: T) => string;
  readonly onSelect: (option: T) => void;
  /** Set while open: closes the options and returns the focus to the button. */
  readonly closeRef: RefObject<(() => boolean) | undefined>;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
    return true;
  };
  closeRef.current = open ? close : undefined;
  useEffect(() => {
    if (!open) return undefined;
    box.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    const outside = (event: PointerEvent) => {
      if (!box.current?.parentElement?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <div className="ga-dropdown">
      <button
        ref={button}
        type="button"
        className="ga-select"
        aria-label={`${name}: ${label(selected)}`}
        aria-haspopup="true"
        aria-expanded={open}
        data-dropdown={name}
        onClick={() => setOpen((o) => !o)}
      >
        {label(selected)}
        <span className="ga-chevron" aria-hidden="true" />
      </button>
      {open ? (
        <div ref={box} className="ga-menu" role="group" aria-label={name}>
          {options.map((option) => (
            <button
              key={option}
              type="button"
              className="ga-menu-item"
              aria-pressed={selected === option}
              onClick={() => {
                onSelect(option);
                close();
              }}
            >
              {label(option)}
            </button>
          ))}
        </div>
      ) : null}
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

/** What the shifting mode line of the summary says: the mode, or nothing on a single-speed. */
function modeLine(text: Messages, bicycle: BicycleDocument): string | undefined {
  const { spec } = drivetrainOf(bicycle);
  if (spec.shifting.system === 'none') return undefined;
  const modes = modesOf(spec);
  return text.modes[modes.includes(bicycle.shiftMode) ? bicycle.shiftMode : 'manual'].label;
}

/** The drivetrain in a card: its setup, its teeth and its mode, and Edit, which opens the editor. */
function DrivetrainSummaryCard({
  text,
  bicycle,
  edit,
  onEdit,
}: {
  readonly text: Messages;
  readonly bicycle: BicycleDocument;
  readonly edit: RefObject<HTMLButtonElement | null>;
  readonly onEdit: () => void;
}) {
  const { spec, chainrings, sprockets } = drivetrainOf(bicycle);
  const single = spec.shifting.system === 'none';
  const mode = modeLine(text, bicycle);
  return (
    // The whole card opens the editor for the pointer; Edit is the one stop for keyboard and readers.
    <div className="ga-drive" data-drivetrain-summary onClick={onEdit}>
      <span className="pv-glyph" aria-hidden="true" style={iconStyle(DRIVETRAIN)} />
      <div>
        <h3>{drivetrainName(spec)}</h3>
        <p className="ga-teeth">
          {single ? text.chainringLine(range(chainrings)) : text.chainrings(range(chainrings))}
        </p>
        <p className="ga-teeth">{single ? text.cogLine(range(sprockets)) : text.cassette(range(sprockets))}</p>
        {mode ? <p className="ga-mode">{mode}</p> : null}
      </div>
      <button
        ref={edit}
        type="button"
        className="ga-button"
        aria-label={text.editDrivetrain}
        onClick={(event) => {
          event.stopPropagation();
          onEdit();
        }}
      >
        <span className="pv-glyph" aria-hidden="true" style={iconStyle(EDIT)} />
        {text.edit}
      </button>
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

/** The riding notice: a change applies from the next ride. */
function RidingNotice({ riding, text }: { readonly riding: boolean; readonly text: Messages }) {
  return riding ? (
    <p className="ga-notice" role="status">
      {text.riding}
    </p>
  ) : null;
}

/**
 * The drivetrain editor (ADR 0127): the make, the groupset, its chainrings and cassette (a
 * single-speed's teeth) and the shifting mode, as a draft the garage holds. Only the groupset's own
 * options are offered, so no choice is ever one the specification lacks.
 */
function DrivetrainEditor({
  ctx,
  text,
  draft,
  riding,
  saveRef,
  menuRef,
  onChange,
  onReset,
  onCancel,
  onSave,
}: {
  readonly ctx: UiContext;
  readonly text: Messages;
  readonly draft: BicycleDocument;
  readonly riding: boolean;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
  readonly menuRef: RefObject<(() => boolean) | undefined>;
  readonly onChange: (edit: (current: BicycleDocument) => BicycleDocument) => void;
  readonly onReset: () => void;
  readonly onCancel: () => void;
  readonly onSave: () => void;
}) {
  const language = useLanguage(ctx);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  const { spec, chainrings, sprockets } = drivetrainOf(draft);
  const modes = modesOf(spec);
  const mode = modes.includes(draft.shiftMode) ? draft.shiftMode : 'manual';
  const athlete = useChosenAthlete(ctx);

  return (
    <div className="pv-page ga-garage ga-editor" data-dialog-wide>
      <style>{PREVIEW_CSS}</style>
      <style>{CSS}</style>
      <style>{SUITABILITY_CSS}</style>
      <div className="ga-backdrop" data-bicycle-picture aria-hidden="true">
        <img src={DRIVETRAIN_PICTURE} alt="" decoding="async" />
      </div>
      <header className="ga-head">
        <div className="ga-crumbs">
          <button ref={back} type="button" className="ga-button" aria-label={text.backToGarage} onClick={onCancel}>
            <span className="pv-glyph" aria-hidden="true" style={iconStyle(BACK)} />
            {text.title}
          </button>
          <p className="ga-bike-name" data-bicycle-name>
            {draft.name}
          </p>
        </div>
        <h1>{text.editor}</h1>
      </header>
      <RidingNotice riding={riding} text={text} />

      <div className="ga-body">
        <div className="ga-settings">
          <section className="ga-panel">
            <h2>{text.groupsetSection}</h2>
            <div className="ga-row ga-choice">
              <span aria-hidden="true">{text.make}</span>
              <GarageDropdown
                name={text.make}
                options={MAKES}
                selected={spec.make}
                label={(make) => (make === SINGLE_SPEED ? text.singleSpeed : make)}
                closeRef={menuRef}
                onSelect={(make) => {
                  const first = groupsetsOf(make)[0];
                  if (first && make !== spec.make) onChange((b) => withDrivetrain(b, { groupset: first.id }));
                }}
              />
            </div>
            {groupsetsOf(spec.make).length > 1 ? (
              <div className="ga-row ga-choice">
                <span aria-hidden="true">{text.groupset}</span>
                <GarageSegmentedControl
                  name={text.groupset}
                  options={groupsetsOf(spec.make).map((g) => g.id)}
                  selected={spec.id}
                  label={(id) => groupsetName(specificationOf(id))}
                  onSelect={(id) => {
                    if (id !== spec.id) onChange((b) => withDrivetrain(b, { groupset: id }));
                  }}
                />
              </div>
            ) : null}
          </section>

          <section className="ga-panel">
            <h2>{text.gearsSection}</h2>
            {'chainringOptions' in spec ? (
              <div className="ga-gears">
                <div className="ga-stack">
                  <span className="ga-sub" aria-hidden="true">
                    {text.chainringOptions}
                  </span>
                  <GarageSegmentedControl
                    name={text.chainringOptions}
                    options={spec.chainringOptions.options.map((o) => o.id)}
                    selected={optionOf(spec.chainringOptions, draft.chainrings)}
                    label={(id) => id}
                    onSelect={(id) => onChange((b) => withDrivetrain(b, { chainrings: id }))}
                  />
                </div>
                <div className="ga-stack">
                  <span className="ga-sub" aria-hidden="true">
                    {text.cassetteOptions}
                  </span>
                  <GarageSegmentedControl
                    name={text.cassetteOptions}
                    options={spec.cassetteOptions.options.map((o) => o.id)}
                    selected={optionOf(spec.cassetteOptions, draft.cassette)}
                    label={(id) => id}
                    onSelect={(id) => onChange((b) => withDrivetrain(b, { cassette: id }))}
                  />
                </div>
              </div>
            ) : (
              <>
                <GarageNumberStepper
                  name={text.chainring}
                  lower={text.lowerChainring}
                  raise={text.raiseChainring}
                  value={String(chainrings[0])}
                  onStep={(d) =>
                    onChange((b) =>
                      withDrivetrain(b, { chainrings: String(stepTeeth(spec.chainringRange, chainrings[0], d)) }),
                    )
                  }
                />
                <GarageNumberStepper
                  name={text.cog}
                  lower={text.lowerCog}
                  raise={text.raiseCog}
                  value={String(sprockets[0])}
                  onStep={(d) =>
                    onChange((b) => withDrivetrain(b, { cassette: String(stepTeeth(spec.cogRange, sprockets[0], d)) }))
                  }
                />
              </>
            )}
          </section>

          {modes.length < 2 ? null : (
            <section className="ga-panel">
              <h2>{text.shiftingMode}</h2>
              <GarageSegmentedControl
                name={text.shiftingMode}
                options={modes}
                selected={mode}
                label={(mode) => text.modes[mode].label}
                about={(mode) => (mode === 'manual' ? manualAbout(text, spec, chainrings.length) : text.modes[mode].about)}
                onSelect={(mode) => onChange((b) => ({ ...b, shiftMode: mode }))}
              />
            </section>
          )}
        </div>
        <div className="ga-side">
          <GearSuitabilityPanel text={text} language={language} draft={draft} athlete={athlete} />
        </div>
      </div>

      <footer className="ga-foot">
        <button type="button" className="ga-button" onClick={onReset}>
          <span className="pv-glyph" aria-hidden="true" style={iconStyle(RESET)} />
          {text.reset}
        </button>
        <span className="ga-spacer" />
        <button type="button" className="ga-button" onClick={onCancel}>
          {text.cancel}
        </button>
        <button ref={saveRef} type="button" className="ga-button ga-primary" onClick={onSave}>
          {text.save}
        </button>
      </footer>
    </div>
  );
}

function GarageView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const [bicycle, update] = useBicycle(ctx);
  const riding = useRiding(ctx);
  const [name, setName] = useState<string>();
  // The drivetrain editor's draft while it is open (ADR 0127); nothing of it is kept before Save.
  const [draft, setDraft] = useState<BicycleDocument>();
  const edit = useRef<HTMLButtonElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  // Closes the editor's open dropdown; Back closes it before it leaves anything.
  const menu = useRef<(() => boolean) | undefined>(undefined);
  const returning = useRef(false);
  const dirty = draft !== undefined && drivetrainChanged(draft, bicycle);
  const close = () => {
    returning.current = true;
    setDraft(undefined);
  };
  // Back leaves the editor for the garage; a changed draft is never thrown away by Back, which
  // goes to Save changes instead, as in Me (ADR 0078).
  useBack(ctx, () => {
    if (draft === undefined) return false;
    if (menu.current?.()) return true;
    if (dirty) save.current?.focus();
    else close();
    return true;
  });
  useEffect(() => {
    if (draft === undefined && returning.current) {
      returning.current = false;
      edit.current?.focus();
    }
  }, [draft]);

  if (draft) {
    return (
      <DrivetrainEditor
        ctx={ctx}
        text={text}
        draft={draft}
        riding={riding}
        saveRef={save}
        menuRef={menu}
        onChange={(change) => setDraft((current) => (current ? change(current) : current))}
        onReset={() => setDraft((current) => (current ? withDefaultDrivetrain(current) : current))}
        onCancel={close}
        onSave={() => {
          if (dirty) update((current) => withEditedDrivetrain(current, draft));
          close();
        }}
      />
    );
  }

  return (
    <div className="pv-page ga-garage" data-dialog-wide>
      <style>{PREVIEW_CSS}</style>
      <style>{CSS}</style>
      <header className="ga-head">
        <span className="pv-glyph" aria-hidden="true" style={iconStyle(WRENCH)} />
        <h1>{text.title}</h1>
        <p className="ga-intro">{text.intro}</p>
      </header>
      <RidingNotice riding={riding} text={text} />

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
            <DrivetrainSummaryCard text={text} bicycle={bicycle} edit={edit} onEdit={() => setDraft(bicycle)} />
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
