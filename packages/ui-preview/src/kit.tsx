// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The shared controls (docs/design/unification): thin parts over the `pv-` classes of `KIT_CSS`.
 * A plugin that cannot use a part (a native element it must keep, a test that selects by class)
 * may set the classes itself; the values live in one place either way.
 */
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from 'react';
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
