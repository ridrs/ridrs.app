// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The design tokens of ridrs, one set (docs/design/unified): the language of the route cards on Ride
 * and of the route box in the ride. A surface is the navy card (gradient and light edge), shapes
 * are 8 / 12 / 16 px or a pill, a label is small mono capitals, a number is tabular, volt marks the
 * action and the progress, cyan the focus and the information. Plugins draw with these names only.
 *
 * The main screen sets them on the document (`kinetic.tsx`). The spacing scale and the control
 * heights are the one value per role of docs/design/unification.
 */
export const TOKENS = `
  --ridrs-bg: #07090e; --ridrs-surface: #0e1523; --ridrs-surface-raised: #17233a;
  --ridrs-card-glow: #2a4a78; --ridrs-card-top: #1b2d4d; --ridrs-card-bottom: #0d1626;
  --ridrs-card: radial-gradient(120% 90% at 85% 0%, var(--ridrs-card-glow) 0%, transparent 60%), linear-gradient(160deg, var(--ridrs-card-top), var(--ridrs-card-bottom));
  --ridrs-card-quiet: linear-gradient(160deg, #15233b, #0d1626);
  --ridrs-edge: inset 0 0 0 1px rgb(255 255 255 / .12);
  --ridrs-shadow: 0 10px 28px rgb(0 0 0 / .38);
  --ridrs-line: rgb(255 255 255 / .14);
  --ridrs-text: #f1f5f9; --ridrs-text-muted: #b0bdd1;
  --ridrs-accent: #ccff00; --ridrs-accent-text: #07090e; --ridrs-on-accent: #07090e;
  --ridrs-info: #00f0ff; --ridrs-ok: #3ddc84; --ridrs-warn: #ffb62e; --ridrs-danger: #ff5a6e;
  --ridrs-favourite: #ccff00; --ridrs-focus: #00f0ff;
  --ridrs-radius-sm: 8px; --ridrs-radius: 12px; --ridrs-radius-lg: 16px; --ridrs-radius-pill: 999px;
  --ridrs-gap: 16px; --ridrs-gap-sm: 8px;
  --ridrs-space-1: 4px; --ridrs-space-2: 8px; --ridrs-space-3: 12px; --ridrs-space-4: 16px;
  --ridrs-space-5: 24px; --ridrs-space-6: 40px;
  --ridrs-control-sm: 32px; --ridrs-control: 40px; --ridrs-control-lg: 56px;
  --ridrs-font-text: 'Plus Jakarta Sans', sans-serif; --ridrs-font-display: 'Chakra Petch', sans-serif;
  --ridrs-font-mono: 'JetBrains Mono', monospace;
  --ridrs-size-label: 11px; --ridrs-size-small: 13px; --ridrs-size-body: 15px; --ridrs-size-title: 19px;
  --ridrs-size-value: 28px; --ridrs-size-hero: 40px;
  --ridrs-ease: .15s ease;
  --ridrs-focus-ring: 3px solid var(--ridrs-focus);
`;
