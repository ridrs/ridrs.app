// SPDX-License-Identifier: AGPL-3.0-or-later

// Keeps the UI unified (docs/design/unification): counts, per UI plugin, the literal values that
// should come from the tokens and the shared controls of @ridrs/ui-preview instead — hex colours,
// font sizes and corner radii in pixels — and fails when a plugin has more than the committed
// baseline. A plugin that drops below it tightens the baseline with `--update`, so the count only
// ever goes down.
//
// `role` counts the rules that draw a role the kit owns once more: a rule whose selector ends in a
// button, close, dialog frame or dialog footer class of the plugin (`.xx-button`, `.xx-primary`,
// `.xx-close`, `.xx-dialog-panel`, …) and that sets a height, padding, radius or font in px. Those
// come from `buttonClass`, `pv-dialog-close`, `pv-dialog-frame` and `DialogFooter`. A dialog's
// size (`min(…px, 100%)`) is its own and is not counted.
//
//   pnpm check:ui-values [--update]
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const baselinePath = join(root, 'scripts/ui-values-baseline.json');

/** What is counted: a literal that a token or a shared control already gives. */
const PATTERNS = {
  hex: /#[0-9a-fA-F]{3,8}\b/g,
  fontSize: /font-size:\s*\d+(?:\.\d+)?px|fontSize:\s*['"]?\d/g,
  radius: /border-radius:\s*[1-9]\d*px|borderRadius:\s*['"]?[1-9]/g,
} as const;

/** The last compound of a selector names a role the kit owns. */
const ROLE_SELECTOR =
  /\.[a-z]{2,4}-(?:[a-z]+-)*(?:button|primary|secondary|danger|close|back|save|start|continue|cta|finish|dialog-panel|dialog-close|dialog-foot)(?![\w-])[^\s>+~]*$/;
/** A declaration that sets what the role's control gives: a size, a padding, a radius or a font in px. */
const ROLE_VALUE = /(?:^|;)\s*(?:min-height|height|border-radius|font-size|padding|font)\s*:(?![^;]*min\()[^;]*\b\d+(?:\.\d+)?px/;

function roleRules(text: string): number {
  let found = 0;
  for (const rule of text.matchAll(/([^{}`]+)\{([^{}]*)\}/g)) {
    const selectors = (rule[1] ?? '').split(',').map((part) => part.trim().split('\n').pop() ?? '');
    if (selectors.some((selector) => ROLE_SELECTOR.test(selector)) && ROLE_VALUE.test(rule[2] ?? '')) found += 1;
  }
  return found;
}

type Metric = keyof typeof PATTERNS | 'role';
type Counts = Record<Metric, number>;
type Baseline = Record<string, Counts>;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function count(plugin: string): Counts {
  const counts: Counts = { hex: 0, fontSize: 0, radius: 0, role: 0 };
  const client = join(root, 'plugins', plugin, 'client');
  let files: string[];
  try {
    files = sources(client);
  } catch {
    return counts;
  }
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const metric of Object.keys(PATTERNS) as (keyof typeof PATTERNS)[]) {
      counts[metric] += text.match(PATTERNS[metric])?.length ?? 0;
    }
    counts.role += roleRules(text);
  }
  return counts;
}

const plugins = readdirSync(join(root, 'plugins'))
  .filter((name) => name.startsWith('ui-'))
  .sort();
const now: Baseline = Object.fromEntries(plugins.map((plugin) => [plugin, count(plugin)]));

if (process.argv.includes('--update')) {
  writeFileSync(baselinePath, `${JSON.stringify(now, null, 2)}\n`);
  console.log(`Wrote ${relative(root, baselinePath)}.`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline;
const over: string[] = [];
const under: string[] = [];
for (const plugin of plugins) {
  const allowed = { hex: 0, fontSize: 0, radius: 0, role: 0, ...baseline[plugin] };
  for (const metric of ['hex', 'fontSize', 'radius', 'role'] as const) {
    const found = now[plugin]?.[metric] ?? 0;
    if (found > allowed[metric])
      over.push(`${plugin}: ${found} ${metric === 'role' ? 'role rules' : `${metric} literals`}, baseline ${allowed[metric]}`);
    if (found < allowed[metric]) under.push(`${plugin}: ${metric} ${allowed[metric]} → ${found}`);
  }
}

if (under.length > 0) {
  console.log(`Fewer literals than the baseline (run \`pnpm check:ui-values --update\`):\n  ${under.join('\n  ')}`);
}
if (over.length > 0) {
  console.error(
    `UI values: use the --ridrs-* tokens and the controls of @ridrs/ui-preview instead of literals (docs/design/unification).\n  ${over.join('\n  ')}`,
  );
  process.exit(1);
}
