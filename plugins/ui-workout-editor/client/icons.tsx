// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from 'react';
import type { NewStepKind } from './model.ts';

/** Line icons of the editor: 20 × 20, drawn in the current colour, hidden from assistive technology. */
function Icon({ children, size = 18 }: { readonly children: ReactNode; readonly size?: number }) {
  return (
    <svg
      className="we-icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const GripIcon = () => (
  <Icon size={16}>
    {[6, 10, 14].flatMap((y) =>
      [7, 13].map((x) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={0.9} fill="currentColor" stroke="none" />
      )),
    )}
  </Icon>
);

export const ChevronIcon = () => (
  <Icon size={16}>
    <path d="M6 8l4 4 4-4" />
  </Icon>
);

export const RepeatIcon = () => (
  <Icon>
    <path d="M4 9V7.5A2.5 2.5 0 0 1 6.5 5H15l-2.5-2.5M16 11v1.5A2.5 2.5 0 0 1 13.5 15H5l2.5 2.5" />
  </Icon>
);

export const MoreIcon = () => (
  <Icon size={16}>
    {[5, 10, 15].map((x) => (
      <circle key={x} cx={x} cy={10} r={1.2} fill="currentColor" stroke="none" />
    ))}
  </Icon>
);

export const PlusIcon = () => (
  <Icon size={16}>
    <path d="M10 4v12M4 10h12" />
  </Icon>
);

const KIND_PATHS: Record<NewStepKind, ReactNode> = {
  'warm-up': <path d="M2 15h4l8-8h4" />,
  steady: <path d="M2 15h3V8h10v7h3" />,
  ramp: <path d="M2 16h3l10-10v10h3" />,
  range: <path d="M2 15h3V6h10v9h3M5 10h10" strokeDasharray="2 2" />,
  'cool-down': <path d="M2 7h4l8 8h4" />,
  'free-ride': (
    <>
      <circle cx={5.5} cy={13} r={3} />
      <circle cx={14.5} cy={13} r={3} />
      <path d="M5.5 13l3-6h4l2 6M8.5 7H7" />
    </>
  ),
  'max-effort': <path d="M11 2L4 11h5l-1 7 7-9h-5z" />,
  'interval-block': (
    <path d="M4 9V7.5A2.5 2.5 0 0 1 6.5 5H15l-2.5-2.5M16 11v1.5A2.5 2.5 0 0 1 13.5 15H5l2.5 2.5" />
  ),
  tabata: (
    <>
      <circle cx={10} cy={11} r={6} />
      <path d="M10 8v3l2 1.5M8 2h4" />
    </>
  ),
};

export const KindIcon = ({ kind }: { readonly kind: NewStepKind }) => (
  <Icon size={22}>{KIND_PATHS[kind]}</Icon>
);
