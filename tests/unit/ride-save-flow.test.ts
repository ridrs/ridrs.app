// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TrainingUpload } from '@ridrs/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  createRideSave,
  type SaveDraft,
  uploadTargets,
} from '../../plugins/ui-debriefing/client/ride-save.ts';

const draft: SaveDraft = {
  title: 'Morning Spin',
  rename: 'Morning Spin',
  dataImage: { startedAt: 123, render: () => 'jpeg' },
  discard: ['one.jpg', 'two.jpg'],
  targets: ['first', 'second'],
};
function setup() {
  const actions = {
    rename: vi.fn(async () => {}),
    delete: vi.fn(async () => {}),
    saveData: vi.fn(async () => ({ file: 'data.jpg' })),
    discard: vi.fn(async (_file: string) => {}),
    ensureFit: vi.fn(async () => ({ sessionId: 'ride', file: 'final.fit', bytes: 22 })),
    upload: vi.fn(
      async (service: string, sessionId: string): Promise<TrainingUpload> => ({
        state: 'uploaded',
        service,
        sessionId,
      }),
    ),
  };
  const controller = new AbortController();
  return { actions, controller, save: createRideSave('ride', actions, controller.signal) };
}

describe('Saving a ride and retrying individual failures', () => {
  it('waits for the rename, reports image and upload failures separately, and retries just those effects', async () => {
    const { actions, save } = setup();
    let release!: () => void;
    actions.rename.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    actions.saveData.mockRejectedValueOnce(new Error('disk full'));
    actions.upload
      .mockResolvedValueOnce({ service: 'first', sessionId: 'ride', state: 'uploaded' })
      .mockRejectedValueOnce(new Error('service unavailable'));
    const first = save(draft);
    expect(save(draft)).toBe(first);
    expect(actions.saveData).not.toHaveBeenCalled();
    expect(actions.upload).not.toHaveBeenCalled();
    release();
    await expect(first).resolves.toEqual({
      images: ['data'],
      failed: [{ service: 'second', sessionId: 'ride', state: 'failed', reason: 'unreachable' }],
    });
    await expect(save(draft)).resolves.toEqual({ images: [], failed: [] });
    expect(actions.rename).toHaveBeenCalledTimes(1);
    expect(actions.discard.mock.calls).toEqual([['one.jpg'], ['two.jpg']]);
    expect(actions.saveData).toHaveBeenCalledTimes(2);
    expect(actions.upload.mock.calls.map(([service]) => service)).toEqual([
      'first',
      'second',
      'second',
    ]);
    expect(actions.upload).toHaveBeenLastCalledWith('second', 'ride', 'final.fit', 'Morning Spin');
  });
  it('keeps a failed discard independent of a completed upload', async () => {
    const { actions, save } = setup();
    actions.discard.mockRejectedValueOnce(new Error('read only'));
    await expect(save(draft)).resolves.toEqual({ images: ['one.jpg'], failed: [] });
    await expect(save(draft)).resolves.toEqual({ images: [], failed: [] });
    expect(actions.ensureFit).toHaveBeenCalledTimes(1);
    expect(actions.upload).toHaveBeenCalledTimes(2);
    expect(actions.discard.mock.calls).toEqual([['one.jpg'], ['two.jpg'], ['one.jpg']]);
  });
  it('saves locally without an exporter and does not hide a refused deletion', async () => {
    const { actions, save } = setup();
    await save({ ...draft, targets: [] });
    expect(actions.ensureFit).not.toHaveBeenCalled();
    expect(actions.saveData).toHaveBeenCalledOnce();
    actions.delete.mockRejectedValueOnce(new Error('read only'));
    await expect(save('delete')).resolves.toMatchObject({ problem: 'delete' });
    await expect(save('delete')).resolves.toEqual({ images: [], failed: [] });
  });
  it('never sends a file after its dialog has gone away', async () => {
    const { actions, controller, save } = setup();
    actions.ensureFit.mockImplementationOnce(async () => {
      controller.abort(new Error('closed'));
      return { sessionId: 'ride', file: 'late.fit', bytes: 4 };
    });
    await expect(save(draft)).rejects.toThrow('closed');
    expect(actions.upload).not.toHaveBeenCalled();
  });
  it('selects only enabled accounts, including a failed destination awaiting reconnection', () => {
    const targets = uploadTargets(
      [
        { service: 'off', state: 'connected' },
        { service: 'ok', state: 'connected' },
        { service: 'lost', state: 'disconnected' },
        { service: 'none', state: 'disconnected' },
      ],
      (service) => service !== 'off',
      (service) =>
        service === 'lost' ? { service, sessionId: 'ride', state: 'failed' } : undefined,
    );
    expect(targets.map((account) => account.service)).toEqual(['ok', 'lost']);
  });
});
