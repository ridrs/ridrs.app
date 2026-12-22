// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The shared controls (docs/design/unification): thin parts over the `pv-` classes of `KIT_CSS`.
 * A plugin that cannot use a part (a native element it must keep, a test that selects by class)
 * may set the classes itself; the values live in one place either way.
 */
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from 'react';
import { useState } from 'react';
import { iconStyle } from './parts.tsx';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

/** The classes of a button of this variant and size, for markup that cannot use `Button`. */
export function buttonClass(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  extra?: string,
): string {
  return [
    'pv-button',
    variant === 'secondary' ? '' : `pv-${variant}`,
    size === 'md' ? '' : `pv-${size}`,
    extra ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

type NativeButton = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  readonly type?: 'button' | 'submit' | 'reset';
  readonly ref?: Ref<HTMLButtonElement>;
};

export type ButtonProps = NativeButton & {
  /** Primary is the one volt action of a view; `lg` is kept for the one main action of a screen. */
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** An icon URL drawn before the label. */
  readonly icon?: string;
};

/** A button: 40 px, r12, text face 500 at body size; `sm` 32 px, `lg` 56 px. */
export function Button({
  variant,
  size,
  icon,
  className,
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} {...rest}>
      {icon ? <span className="pv-glyph" aria-hidden="true" style={iconStyle(icon)} /> : null}
      {children}
    </button>
  );
}

export type IconButtonProps = NativeButton & {
  /** What the button does: it has no text, so this is its name. */
  readonly label: string;
  readonly icon: string;
};

/** A square 40 px button with only an icon. */
export function IconButton({ label, icon, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={['pv-icon', className].filter(Boolean).join(' ')}
      {...rest}
    >
      <span className="pv-glyph" aria-hidden="true" style={iconStyle(icon)} />
    </button>
  );
}

export type BackPillProps = NativeButton & {
  /** Where it goes back to, e.g. "Garage". */
  readonly children: ReactNode;
  readonly icon?: string;
};

/** The pill at the top of a view inside a dialog that goes back to the view it came from. */
export function BackPill({ icon, className, type = 'button', children, ...rest }: BackPillProps) {
  return (
    <button
      type={type}
      className={['pv-button', 'pv-back-pill', className].filter(Boolean).join(' ')}
      {...rest}
    >
      {icon ? <span className="pv-glyph" aria-hidden="true" style={iconStyle(icon)} /> : null}
      {children}
    </button>
  );
}

export type ChipProps = NativeButton & {
  readonly pressed?: boolean;
};

/** A pill that filters or picks; selected, it is filled light (never cyan, which is the focus). */
export function Chip({ pressed, className, type = 'button', ...rest }: ChipProps) {
  return (
    <button
      type={type}
      className={['pv-chip', className].filter(Boolean).join(' ')}
      aria-pressed={pressed}
      {...rest}
    />
  );
}

/** The padded content of a dialog: the header, the body and the footer go in here. */
export function DialogContent({
  className,
  children,
}: {
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className={['pv-dialog-content', className].filter(Boolean).join(' ')}>{children}</div>
  );
}

export type DialogHeaderProps = Omit<HTMLAttributes<HTMLElement>, 'title' | 'children'> & {
  readonly title: ReactNode;
  /** A view inside a dialog (an editor): a 28 px title instead of 40 px. */
  readonly sub?: boolean;
  readonly icon?: string;
  /** One line under the title. */
  readonly intro?: ReactNode;
  /** Buttons at the end of the title row. */
  readonly actions?: ReactNode;
  /** Above the title row, e.g. a `BackPill`. */
  readonly children?: ReactNode;
  readonly className?: string;
};

/** A dialog's header: display title over a volt bar, clear of the close button. */
export function DialogHeader({
  title,
  sub,
  icon,
  intro,
  actions,
  children,
  className,
  ...rest
}: DialogHeaderProps) {
  return (
    <header
      className={['pv-dialog-head', className].filter(Boolean).join(' ')}
      data-sub={sub ? '' : undefined}
      {...rest}
    >
      {children ? <div className="pv-dialog-over">{children}</div> : null}
      {icon ? <span className="pv-glyph" aria-hidden="true" style={iconStyle(icon)} /> : null}
      <h1>{title}</h1>
      {actions ? <div className="pv-dialog-actions">{actions}</div> : null}
      {intro ? <p className="pv-dialog-intro">{intro}</p> : null}
    </header>
  );
}

export type DialogFooterProps = Omit<HTMLAttributes<HTMLElement>, 'children'> & {
  /** At the start: the tertiary action, such as Reset. */
  readonly start?: ReactNode;
  /** At the end: Cancel, then the primary action. */
  readonly children?: ReactNode;
  readonly className?: string;
};

/** A dialog's footer, stuck to its bottom over the whole width. */
export function DialogFooter({ start, children, className, ...rest }: DialogFooterProps) {
  return (
    <footer className={['pv-dialog-foot', className].filter(Boolean).join(' ')} {...rest}>
      {start}
      <div className="pv-dialog-foot-end">{children}</div>
    </footer>
  );
}

export interface NoticeProps {
  /** What happened, in one sentence. */
  readonly title: string;
  /** The facts that help to decide. */
  readonly detail?: ReactNode;
  /** The name of the ✕, which puts the notice off. */
  readonly dismiss: string;
  readonly onDismiss: () => void;
  /** The actions, the main one first. */
  readonly children: ReactNode;
}

/**
 * A notification at the bottom of the page (ADR 0268): what happened, what to do about it, and the
 * ✕ last, so the arrows reach the actions first. It has no timer: it asks for a decision.
 */
export function Notice({ title, detail, dismiss, onDismiss, children }: NoticeProps) {
  return (
    <section className="pv-notice" aria-label={title} data-testid="notice">
      <div className="pv-notice-text" role="status">
        <strong>{title}</strong>
        {detail ? <span> {detail}</span> : null}
      </div>
      <div className="pv-notice-actions">{children}</div>
      <button
        type="button"
        className="pv-notice-dismiss"
        aria-label={dismiss}
        onClick={onDismiss}
      />
    </section>
  );
}

export interface DurationStepperProps {
  /** Its name, e.g. "Duration". */
  readonly label: string;
  /** The lengths to choose from, in seconds, shortest first. */
  readonly choices: readonly number[];
  readonly value: number;
  readonly onChange: (seconds: number) => void;
  /** How a length reads, e.g. "1 h 5 min". */
  readonly format: (seconds: number) => string;
  /** The names of the pointer's buttons. */
  readonly shorter: string;
  readonly longer: string;
}

/**
 * A length chosen from a list (ADR 0174). The keyboard and the controller reach one control whose
 * arrows move the focus like everywhere else (AGENTS.md rule 12); Enter starts adjusting, then Up
 * and Down step through the choices, and Enter, Back or leaving the control end it. − and + are
 * for the pointer, which the keyboard skips.
 */
export function DurationStepper({
  label,
  choices,
  value,
  onChange,
  format,
  shorter,
  longer,
}: DurationStepperProps) {
  const [adjusting, setAdjusting] = useState(false);
  const at = Math.max(0, choices.indexOf(value));
  const step = (by: number) => {
    const next = choices[Math.min(choices.length - 1, Math.max(0, at + by))];
    if (next !== undefined && next !== value) onChange(next);
  };
  const first = choices[0] ?? value;
  const last = choices.at(-1) ?? value;
  return (
    <div className="pv-duration">
      <button
        type="button"
        className="pv-icon pv-sm"
        tabIndex={-1}
        aria-label={shorter}
        disabled={value <= first}
        onClick={() => step(-1)}
      >
        −
      </button>
      <button
        type="button"
        role="spinbutton"
        data-duration=""
        {...(adjusting ? { 'data-adjusting': '' } : {})}
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuetext={format(value)}
        className="pv-duration-value"
        onClick={() => setAdjusting((was) => !was)}
        onBlur={() => setAdjusting(false)}
        onKeyDown={(event) => {
          if (!adjusting) return;
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            // While adjusting, Up and Down change the length instead of moving the focus.
            event.preventDefault();
            step(event.key === 'ArrowDown' ? -1 : 1);
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
          } else if (event.key === 'Escape' || event.key === 'Backspace') {
            // Back ends adjusting and stays in the view.
            event.preventDefault();
            setAdjusting(false);
          }
        }}
      >
        {format(value)}
      </button>
      <button
        type="button"
        className="pv-icon pv-sm"
        tabIndex={-1}
        aria-label={longer}
        disabled={value >= last}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  );
}
