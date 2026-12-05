// SPDX-License-Identifier: AGPL-3.0-or-later

// Keeps the UI unified (docs/design/unification): counts, per UI plugin, the literal values that
// should come from the tokens and the shared controls of @ridrs/ui-preview instead — hex colours,
// font sizes and corner radii in pixels — and fails when a plugin has more than the committed
// baseline. A plugin that drops below it tightens the baseline with `--update`, so the count only
// ever goes down.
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

type Metric = keyof typeof PATTERNS;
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
  const counts: Counts = { hex: 0, fontSize: 0, radius: 0 };
  const client = join(root, 'plugins', plugin, 'client');
  let files: string[];
  try {
    files = sources(client);
  } catch {
    return counts;
  }
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const metric of Object.keys(PATTERNS) as Metric[]) {
      counts[metric] += text.match(PATTERNS[metric])?.length ?? 0;
    }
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
  const allowed = baseline[plugin] ?? { hex: 0, fontSize: 0, radius: 0 };
  for (const metric of Object.keys(PATTERNS) as Metric[]) {
    const found = now[plugin]?.[metric] ?? 0;
    if (found > allowed[metric]) over.push(`${plugin}: ${found} ${metric} literals, baseline ${allowed[metric]}`);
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
