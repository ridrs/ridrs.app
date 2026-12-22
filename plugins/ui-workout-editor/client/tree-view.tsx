// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutInterval, WorkoutRepeat, WorkoutStep } from '@ridrs/contracts';
import {
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Messages } from './i18n/index.ts';
import { ChevronIcon, GripIcon, MoreIcon, RepeatIcon } from './icons.tsx';
import {
  canMoveIntoBlockAbove,
  clockText,
  duplicateStep,
  editability,
  findStep,
  locate,
  moveIntoBlockAbove,
  moveOutOfBlock,
  nudgeStep,
  powerTargetOf,
  removeStep,
  unwrapRepeat,
  wrapInRepeat,
} from './model.ts';
import { blockSummary, spanText, targetText, visibleRows } from './tree.ts';

/** What the parts of the editor do to the workout: every change is one step of the history. */
export interface Actions {
  readonly select: (id: string | undefined) => void;
  readonly edit: (change: (workout: Workout) => Workout, key?: string) => void;
  readonly add: (
    change: (workout: Workout) => { workout: Workout; select?: string | undefined },
  ) => void;
}

export interface Drag {
  readonly id: string | undefined;
  readonly setId: (id: string | undefined) => void;
  readonly drop: (parent: string | undefined, index: number) => void;
}

/** The name a step goes by: its own, else what it is. */
export const stepTitle = (step: WorkoutInterval, text: Messages) =>
  step.name ??
  (step.effort.kind === 'free'
    ? text.freeRide
    : step.effort.kind === 'max-effort'
      ? text.maxEffort
      : step.intensity
        ? text.intensities[step.intensity]
        : text.step);

/** The name of a block: its count, or that it ends by a condition. */
export const blockTitle = (block: WorkoutRepeat, text: Messages) =>
  block.until.kind === 'count' ? text.block(block.until.reps) : text.blockUntil;

/** The name of any step in the tree. */
export const titleOf = (step: WorkoutStep, text: Messages) =>
  step.kind === 'repeat' ? blockTitle(step, text) : stepTitle(step, text);

/** "4 min 30 s", "1 h 5 min": a length in words. */
export function durationText(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return s > 0 ? `${m} min ${s} s` : `${m} min`;
  return `${s} s`;
}

/** What an imported step that is not edited says: its length and its target in its own words. */
export function foreignText(step: WorkoutInterval, text: Messages): string {
  const { duration, effort } = step;
  const length =
    duration.kind === 'time'
      ? durationText(duration.seconds)
      : duration.kind === 'distance'
        ? `${duration.meters / 1000} km`
        : duration.kind === 'energy'
          ? `${duration.kilocalories} kcal`
          : duration.kind === 'open'
            ? text.untilLapButton
            : text.untilCondition;
  if (effort.kind !== 'target') return length;
  const { primary } = effort;
  const range = (r: { low: number; high: number }) =>
    r.low === r.high ? `${r.low}` : `${r.low}–${r.high}`;
  return `${length} · ${range(primary.start)} ${primary.unit}`;
}

/** Whether a step's length and target can be edited, or it stays as imported. */
export const isForeign = (step: WorkoutInterval) => {
  const can = editability(step);
  return !can.duration || (step.effort.kind === 'target' && !can.target);
};

const UNIT_SUFFIX: Record<string, string> = {
  'percent-ftp': ' % FTP',
  watts: ' W',
  'power-zone': '',
};

/** The length and the target of an interval, as the row shows them. */
function IntervalFacts({
  step,
  text,
}: {
  readonly step: WorkoutInterval;
  readonly text: Messages;
}) {
  if (isForeign(step)) {
    return (
      <span className="we-facts">
        <span className="we-chip">{text.importedChip}</span>
        <span data-field="foreign" className="we-target">
          {foreignText(step, text)}
        </span>
      </span>
    );
  }
  const target = powerTargetOf(step);
  const shown = target ? targetText(target) : undefined;
  return (
    <span className="we-facts">
      <span data-field="duration" className="we-length">
        {step.duration.kind === 'time' ? clockText(step.duration.seconds) : ''}
      </span>
      <span data-field="target" data-numbers={shown?.numbers ?? ''} className="we-target">
        {target && shown
          ? `${shown.text}${UNIT_SUFFIX[target.unit] ?? ''}`
          : step.effort.kind === 'max-effort'
            ? text.maxEffort
            : text.freeRide}
      </span>
    </span>
  );
}

function BlockFacts({
  block,
  workout,
}: {
  readonly block: WorkoutRepeat;
  readonly workout: Workout;
}) {
  const summary = blockSummary(block, workout);
  return (
    <span className="we-facts">
      <span data-field="block-duration" className="we-length">
        {`${summary.estimated ? '≈ ' : ''}${clockText(summary.seconds)}`}
      </span>
      <span data-field="block-target" className="we-target">
        {summary.span ? `${spanText(summary.span)}${UNIT_SUFFIX[summary.span.unit] ?? ''}` : ''}
      </span>
    </span>
  );
}

interface MenuEntry {
  readonly label: string;
  readonly run: () => void;
  readonly disabled?: boolean;
  readonly danger?: boolean;
}

/** The menu of a row: what is done to a step besides editing it. */
function RowMenu({
  entries,
  title,
  open,
  onOpen,
  onClose,
  text,
}: {
  readonly entries: readonly MenuEntry[];
  readonly title: string;
  readonly open: boolean;
  readonly onOpen: () => void;
  readonly onClose: (refocus: boolean) => void;
  readonly text: Messages;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    const away = (event: PointerEvent) => {
      if (!menu.current?.parentElement?.contains(event.target as Node)) close.current(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const walk = (event: KeyboardEvent) => {
    const items = [
      ...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => items[(index + items.length) % items.length]?.focus();
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(items.length - 1);
    else if (event.key === 'Escape' || event.key === 'Backspace' || event.key === 'Tab')
      onClose(event.key !== 'Tab');
    else return;
    if (event.key !== 'Tab') event.preventDefault();
    event.stopPropagation();
  };
  return (
    <span className="we-menu-place">
      <button
        type="button"
        className="we-tool"
        data-testid="workout-editor-menu"
        tabIndex={-1}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${text.more}: ${title}`}
        onClick={(event) => {
          event.stopPropagation();
          if (open) onClose(true);
          else onOpen();
        }}
      >
        <MoreIcon />
      </button>
      {open ? (
        <div
          className="we-menu"
          role="menu"
          aria-label={`${text.more}: ${title}`}
          ref={menu}
          onKeyDown={walk}
          onClick={(event) => event.stopPropagation()}
        >
          {entries.map((entry) => (
            <button
              key={entry.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={entry.disabled}
              data-danger={entry.danger || undefined}
              aria-label={`${entry.label}: ${title}`}
              onClick={() => {
                onClose(true);
                entry.run();
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}

export interface TreeProps {
  readonly workout: Workout;
  readonly numbers: ReadonlyMap<string, string>;
  readonly problems: ReadonlyMap<string, readonly string[]>;
  readonly selected: string | undefined;
  readonly folded: ReadonlySet<string>;
  readonly fold: (id: string, folded: boolean) => void;
  readonly actions: Actions;
  readonly drag: Drag;
  readonly text: Messages;
  /** Moves the focus into the inspector: Enter on a row. */
  readonly edit: () => void;
}

/**
 * The steps as a tree (WAI-ARIA tree): one compact row per step, the steps of a block beneath it,
 * indented, with a line. Arrow keys walk the rows; Right and Left open and fold a block; Alt with
 * an arrow moves the selected step; Enter edits it in the inspector; Delete deletes it.
 */
export function StepTree(props: TreeProps) {
  const { workout, selected, folded, actions, text } = props;
  const tree = useRef<HTMLOListElement>(null);
  const [menu, setMenu] = useState<string>();
  /** The row to focus once the change it follows is drawn. */
  const focusNext = useRef<string>(undefined);

  useEffect(() => {
    const id = focusNext.current;
    if (id === undefined) return;
    focusNext.current = undefined;
    tree.current
      ?.querySelector<HTMLElement>(`[role="treeitem"][data-row-id="${CSS.escape(id)}"]`)
      ?.focus();
  });

  const rows = visibleRows(workout.steps, folded);
  const focusable =
    selected !== undefined && rows.some((row) => row.id === selected) ? selected : rows[0]?.id;

  const goTo = (id: string | undefined) => {
    if (id === undefined) return;
    focusNext.current = id;
    actions.select(id);
  };
  const keep = (id: string, change: (workout: Workout) => Workout) => {
    focusNext.current = id;
    actions.edit(change);
  };

  const onKey = (event: KeyboardEvent, step: WorkoutStep) => {
    if (event.target !== event.currentTarget) return;
    const index = rows.findIndex((row) => row.id === step.id);
    const row = rows[index];
    if (!row) return;
    const open = step.kind === 'repeat' && !folded.has(step.id);
    if (event.altKey) {
      if (event.key === 'ArrowUp') keep(step.id, (each) => nudgeStep(each, step.id, -1));
      else if (event.key === 'ArrowDown') keep(step.id, (each) => nudgeStep(each, step.id, 1));
      else if (event.key === 'ArrowRight')
        keep(step.id, (each) => moveIntoBlockAbove(each, step.id));
      else if (event.key === 'ArrowLeft') keep(step.id, (each) => moveOutOfBlock(each, step.id));
      else return;
    } else if (event.key === 'ArrowDown') goTo(rows[index + 1]?.id);
    else if (event.key === 'ArrowUp') goTo(rows[index - 1]?.id);
    else if (event.key === 'Home') goTo(rows[0]?.id);
    else if (event.key === 'End') goTo(rows[rows.length - 1]?.id);
    else if (event.key === 'ArrowRight') {
      if (step.kind !== 'repeat') return;
      if (open) goTo(step.steps[0]?.id);
      else {
        focusNext.current = step.id;
        props.fold(step.id, false);
      }
    } else if (event.key === 'ArrowLeft') {
      if (open) {
        focusNext.current = step.id;
        props.fold(step.id, true);
      } else goTo(row.parent);
    } else if (event.key === 'Enter' || event.key === ' ') {
      actions.select(step.id);
      props.edit();
    } else if (event.key === 'Delete') {
      // The focus stays in place: on the next step of the same list, else the one before, else the block.
      const place = locate(workout, step.id);
      const list =
        row.parent === undefined
          ? workout.steps
          : ((findBlock(workout, row.parent)?.steps ?? []) as readonly WorkoutStep[]);
      const next = place
        ? (list[place.index + 1]?.id ?? list[place.index - 1]?.id ?? row.parent)
        : row.parent;
      focusNext.current = next;
      actions.edit((each) => removeStep(each, step.id));
      actions.select(next);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const entriesOf = (
    step: WorkoutStep,
    list: readonly WorkoutStep[],
    index: number,
  ): MenuEntry[] => {
    const place = locate(workout, step.id);
    return [
      {
        label: text.moveUp,
        disabled: index === 0,
        run: () => keep(step.id, (each) => nudgeStep(each, step.id, -1)),
      },
      {
        label: text.moveDown,
        disabled: index === list.length - 1,
        run: () => keep(step.id, (each) => nudgeStep(each, step.id, 1)),
      },
      {
        label: text.moveIn,
        disabled: !canMoveIntoBlockAbove(workout, step.id),
        run: () => keep(step.id, (each) => moveIntoBlockAbove(each, step.id)),
      },
      {
        label: text.moveOut,
        disabled: place?.parent === undefined,
        run: () => keep(step.id, (each) => moveOutOfBlock(each, step.id)),
      },
      {
        label: text.duplicate,
        run: () =>
          actions.add((each) => {
            const { workout: next, copy } = duplicateStep(each, step.id);
            return { workout: next, select: copy };
          }),
      },
      step.kind === 'repeat'
        ? { label: text.unwrap, run: () => actions.edit((each) => unwrapRepeat(each, step.id)) }
        : {
            label: text.wrap,
            run: () =>
              actions.add((each) => {
                const { workout: next, repeat } = wrapInRepeat(each, step.id);
                return { workout: next, select: repeat };
              }),
          },
      {
        label: text.delete,
        danger: true,
        run: () => actions.edit((each) => removeStep(each, step.id)),
      },
    ];
  };

  const closeMenu = (refocus: boolean) => {
    if (refocus && menu !== undefined) {
      focusNext.current = menu;
      tree.current
        ?.querySelector<HTMLElement>(`[role="treeitem"][data-row-id="${CSS.escape(menu)}"]`)
        ?.focus();
    }
    setMenu(undefined);
  };

  return (
    <List
      {...props}
      steps={workout.steps}
      parent={undefined}
      depth={1}
      treeRef={tree}
      focusable={focusable}
      menu={menu}
      openMenu={setMenu}
      closeMenu={closeMenu}
      entriesOf={entriesOf}
      onKey={onKey}
    />
  );
}

function List({
  steps,
  parent,
  depth,
  treeRef,
  focusable,
  menu,
  openMenu,
  closeMenu,
  entriesOf,
  onKey,
  ...shared
}: TreeProps & {
  readonly steps: readonly WorkoutStep[];
  readonly parent: string | undefined;
  readonly depth: number;
  readonly treeRef?: RefObject<HTMLOListElement | null>;
  readonly focusable: string | undefined;
  readonly menu: string | undefined;
  readonly openMenu: (id: string) => void;
  readonly closeMenu: (refocus: boolean) => void;
  readonly entriesOf: (
    step: WorkoutStep,
    list: readonly WorkoutStep[],
    index: number,
  ) => MenuEntry[];
  readonly onKey: (event: KeyboardEvent, step: WorkoutStep) => void;
}) {
  const { workout, numbers, problems, selected, folded, actions, drag, text } = shared;
  const [over, setOver] = useState<string>();
  const allow = (event: DragEvent, id: string) => {
    if (drag.id === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    setOver(id);
  };
  const dropAt = (event: DragEvent, index: number) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(undefined);
    drag.drop(parent, index);
  };
  const top = parent === undefined;
  const passOn = { focusable, menu, openMenu, closeMenu, entriesOf, onKey };
  return (
    <ol
      ref={treeRef}
      className="we-tree"
      role={top ? 'tree' : 'group'}
      aria-label={top ? text.steps : undefined}
      data-depth={depth}
      data-testid={top ? 'workout-editor-steps' : 'workout-editor-block-steps'}
    >
      {steps.map((step, index) => {
        const errors = problems.get(step.id) ?? [];
        const title = titleOf(step, text);
        const isBlock = step.kind === 'repeat';
        const open = isBlock && !folded.has(step.id);
        const chosen = selected === step.id;
        return (
          <li
            key={step.id}
            role="none"
            data-testid="workout-editor-step"
            data-step-id={step.id}
            data-kind={step.kind}
            onDragOver={(event) => allow(event, step.id)}
            onDragLeave={() => setOver((was) => (was === step.id ? undefined : was))}
            onDrop={(event) => dropAt(event, index)}
          >
            <div
              className="we-row"
              role="treeitem"
              data-row-id={step.id}
              data-block={isBlock || undefined}
              data-invalid={errors.length > 0 || undefined}
              data-over={over === step.id || undefined}
              data-dragged={drag.id === step.id || undefined}
              aria-level={depth}
              aria-setsize={steps.length}
              aria-posinset={index + 1}
              aria-selected={chosen}
              aria-expanded={isBlock ? open : undefined}
              aria-label={`${numbers.get(step.id) ?? ''} ${title}`}
              tabIndex={focusable === step.id ? 0 : -1}
              onClick={() => actions.select(step.id)}
              onKeyDown={(event) => onKey(event, step)}
            >
              <button
                type="button"
                className="we-grip"
                draggable
                tabIndex={-1}
                data-testid="workout-editor-grip"
                aria-label={`${text.drag}: ${title}`}
                onDragStart={(event) => {
                  event.dataTransfer?.setData('text/plain', step.id);
                  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                  drag.setId(step.id);
                }}
                onDragEnd={() => {
                  drag.setId(undefined);
                  setOver(undefined);
                }}
              >
                <GripIcon />
              </button>
              <span className="we-number" data-field="number">
                {numbers.get(step.id)}
              </span>
              {isBlock ? (
                <button
                  type="button"
                  className="we-tool we-fold"
                  tabIndex={-1}
                  aria-label={`${open ? text.collapse : text.expand}: ${title}`}
                  data-open={open || undefined}
                  onClick={(event) => {
                    event.stopPropagation();
                    shared.fold(step.id, open);
                  }}
                >
                  <ChevronIcon />
                </button>
              ) : null}
              <span className="we-step-text">
                {isBlock ? <RepeatIcon /> : null}
                <span data-field="title">{title}</span>
              </span>
              {step.kind === 'repeat' ? (
                <BlockFacts block={step} workout={workout} />
              ) : (
                <IntervalFacts step={step} text={text} />
              )}
              <RowMenu
                entries={entriesOf(step, steps, index)}
                title={title}
                open={menu === step.id}
                onOpen={() => {
                  actions.select(step.id);
                  openMenu(step.id);
                }}
                onClose={closeMenu}
                text={text}
              />
            </div>
            {errors.map((message) => (
              <p
                key={message}
                className="we-error we-row-error"
                role="alert"
                data-testid="workout-editor-step-error"
              >
                {message}
              </p>
            ))}
            {step.kind === 'repeat' && open ? (
              <List {...shared} {...passOn} steps={step.steps} parent={step.id} depth={depth + 1} />
            ) : null}
          </li>
        );
      })}
      <li
        role="none"
        className="we-drop"
        data-testid="workout-editor-drop-end"
        data-parent={parent}
        aria-label={text.dropAtEnd}
        data-active={drag.id !== undefined || undefined}
        data-over={over === '@end' || undefined}
        onDragOver={(event) => allow(event, '@end')}
        onDragLeave={() => setOver((was) => (was === '@end' ? undefined : was))}
        onDrop={(event) => dropAt(event, steps.length)}
      />
    </ol>
  );
}

function findBlock(workout: Workout, id: string): WorkoutRepeat | undefined {
  const found = findStep(workout.steps, id);
  return found?.kind === 'repeat' ? found : undefined;
}

/** The block a step lies in, at every level, outermost first: those must be open to show it. */
export function ancestorsOf(workout: Workout, id: string): string[] {
  const chain: string[] = [];
  let place = locate(workout, id);
  while (place?.parent !== undefined) {
    chain.unshift(place.parent);
    place = locate(workout, place.parent);
  }
  return chain;
}
