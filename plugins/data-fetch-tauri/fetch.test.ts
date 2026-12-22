// SPDX-License-Identifier: AGPL-3.0-or-later

import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import fixture from '../../tests/fixtures/contracts/native-ipc.json' with { type: 'json' };
import { createTauriFetch } from './fetch.ts';

type Args = Record<string, unknown>;

beforeAll(() => {
  // Tauri's mocks expect a browser-like `window`; in Node the global object serves as one.
  (globalThis as { window?: unknown }).window ??= globalThis;
});
afterEach(() => clearMocks());

describe('createTauriFetch', () => {
  it('shares progress in bytes, completion and stale attempt errors with Rust', async () => {
    const f = fixture.download;
    const job = { url: f.url, target: f.target };
    mockIPC((command, args) => {
      if (command === f.active) return [{ target: f.target, job: f.job }];
      if (command === f.attach) return Promise.reject(f.error);
      if (command !== f.start) throw new Error(command);
      const channel = (args as Args).onProgress as { onmessage: (p: unknown) => void };
      channel.onmessage(f.progress);
      return f.done;
    });
    const provider = createTauriFetch();
    const counts: unknown[] = [];
    await expect(provider.fetch(job, (p) => counts.push(p))).resolves.toEqual({
      size: f.done.size,
      etag: undefined,
    });
    expect(counts).toEqual([{ received: f.progress.received, size: undefined }]);
    const attach = (await provider.active?.())?.get(f.target);
    if (!attach) throw new Error('transfer missing');
    await expect(attach(job)).rejects.toBe(f.error);
  });

  it('rejects before IPC and gives each download its own native id across provider restarts', async () => {
    const ids: unknown[] = [];
    mockIPC((_, args) => {
      ids.push((args as Args).job);
      return { size: 8, etag: null };
    });
    const job = { url: 'https://example.invalid/a', target: 'videos/a.mp4' };
    await expect(
      createTauriFetch().fetch(job, undefined, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(ids).toEqual([]);
    await createTauriFetch().fetch(job);
    await createTauriFetch().fetch(job);
    expect(new Set(ids).size).toBe(2);
  });

  it('downloads through media_fetch and reports its progress', async () => {
    const calls: [string, Args][] = [];
    mockIPC((command, args) => {
      calls.push([command, args as Args]);
      const channel = (args as Args).onProgress as { onmessage: (m: unknown) => void };
      channel.onmessage({ received: 5, size: 10 });
      channel.onmessage({ received: 10, size: null });
      return { size: 10, etag: null };
    });
    const progress: unknown[] = [];
    const result = await createTauriFetch().fetch(
      { url: 'https://example.org/a.zip', target: 'videos/s/a.zip', expected: { etag: '"v1"' } },
      (p) => progress.push(p),
    );
    expect(result).toEqual({ size: 10, etag: undefined });
    expect(progress).toEqual([
      { received: 5, size: 10 },
      { received: 10, size: undefined },
    ]);
    expect(calls[0]?.[0]).toBe('media_fetch');
    expect(calls[0]?.[1]).toMatchObject({
      job: expect.stringMatching(/^fetch-[0-9a-f-]{36}$/),
      url: 'https://example.org/a.zip',
      target: 'videos/s/a.zip',
      expectedEtag: '"v1"',
    });
  });

  it('cancels the running download when the signal aborts', async () => {
    const commands: string[] = [];
    let finish: (value: unknown) => void = () => {};
    mockIPC((command) => {
      commands.push(command);
      return command === 'media_fetch' ? new Promise((done) => (finish = done)) : null;
    });
    const abort = new AbortController();
    const running = createTauriFetch().fetch(
      { url: 'https://example.org/a.zip', target: 'a.zip' },
      undefined,
      abort.signal,
    );
    abort.abort();
    finish({ size: 0, etag: null });
    await running;
    expect(commands).toEqual(['media_fetch', 'media_fetch_cancel']);
  });

  it('takes over the listed attempt and cancels only through its new listener', async () => {
    const calls: [string, Args][] = [];
    let finish: (value: unknown) => void = () => {};
    const request = { url: 'https://example.org/a.zip', target: 'videos/a.zip' };
    mockIPC((command, args) => {
      calls.push([command, args as Args]);
      if (command === 'media_fetch_active') return [{ job: 'original', target: request.target }];
      if (command === 'media_fetch_attach') return new Promise((done) => (finish = done));
      return null;
    });
    const active = await createTauriFetch().active?.();
    const attach = active?.get(request.target);
    if (!attach) throw new Error('Missing native download');
    const signal = new AbortController();
    const updates: unknown[] = [];
    const result = attach(request, (progress) => updates.push(progress), signal.signal);
    const args = calls[1]?.[1];
    expect(args).toMatchObject({
      ...request,
      job: 'original',
      listener: expect.any(String),
      expectedEtag: null,
    });
    const channel = args?.onProgress as { onmessage: (m: unknown) => void };
    channel.onmessage({ received: 5, size: 10 });
    signal.abort();
    finish({ size: 10, etag: null });
    await result;
    channel.onmessage({ received: 6, size: 10 });
    expect(updates).toEqual([{ received: 5, size: 10 }]);
    expect(calls.map(([cmd]) => cmd)).toEqual([
      fixture.download.active,
      fixture.download.attach,
      fixture.download.cancel,
    ]);
    expect(calls[2]?.[1]).toEqual({ job: 'original', listener: args?.listener });
  });

  it('refuses a target outside the media storage before asking Rust', async () => {
    mockIPC(() => null);
    await expect(
      createTauriFetch().fetch({ url: 'https://example.org/a.zip', target: '../a.zip' }),
    ).rejects.toThrow('Invalid app file path');
  });
});
