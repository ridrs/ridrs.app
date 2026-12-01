// SPDX-License-Identifier: AGPL-3.0-or-later
// Usage: pnpm exec tsx tests/research/freewheel/run.ts [--write]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderReport } from './report.ts';

const text = renderReport();
if (process.argv.includes('--write')) {
  const path = resolve(import.meta.dirname, '../../../docs/research/freewheel-parameter-study.md');
  writeFileSync(path, text);
  console.log(`wrote ${path}`);
} else {
  console.log(text);
}
