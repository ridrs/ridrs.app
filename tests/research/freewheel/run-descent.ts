// SPDX-License-Identifier: AGPL-3.0-or-later
// Usage: pnpm exec tsx tests/research/freewheel/run-descent.ts [--write]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderDescentReport } from './descent-report.ts';

const text = renderDescentReport();
if (process.argv.includes('--write')) {
  const path = resolve(import.meta.dirname, '../../../docs/research/descent-pedalling-study.md');
  writeFileSync(path, text);
  console.log(`wrote ${path}`);
} else {
  console.log(text);
}
