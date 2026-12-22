// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PluginContext, ProcessRun } from '@ridrs/contracts';
import { invoke } from '@tauri-apps/api/core';
import { expect, it, vi } from 'vitest';
import plugin from './index.ts';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), Channel: class {} }));

it('never starts or attaches to a program for an already aborted caller', async () => {
  const provide = vi.fn<(_: unknown, program: ProcessRun) => void>();
  await plugin.initialize?.({ capabilities: { provide } } as unknown as PluginContext);
  const program = provide.mock.calls[0]?.[1];
  if (!program) throw new Error('Missing process.run provider');
  const signal = AbortSignal.abort();
  const request = { program: 'test', args: [], key: 'test:route' };
  await expect(program.run(request, undefined, signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  await expect(program.attach(request.key, undefined, signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(invoke).not.toHaveBeenCalled();
});
