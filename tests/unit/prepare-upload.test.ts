// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { prepareUpload } from '../../plugins/ui-debriefing/client/prepare-upload.ts';

function actions() {
  return {
    rename: vi.fn(async () => ({ file: 'old.ridrs' })),
    persistImages: vi.fn(async () => {}),
    ensureFit: vi.fn(async () => ({ sessionId: 'session', file: 'actual.fit', bytes: 42 })),
  };
}

describe('Preparing a finished ride for upload', () => {
  it('waits for the rename and images and uses the path returned by the exporter', async () => {
    const ports = actions();
    let finishRename!: (result: { file: string }) => void;
    ports.rename.mockReturnValueOnce(
      new Promise((resolve) => {
        finishRename = resolve;
      }),
    );
    const attempt = prepareUpload('session', 'New title', ports);
    expect(ports.rename).toHaveBeenCalledWith('session', 'New title');
    expect(ports.persistImages).not.toHaveBeenCalled();
    expect(ports.ensureFit).not.toHaveBeenCalled();
    finishRename({ file: 'different.ridrs' });
    await expect(attempt).resolves.toEqual({ state: 'ready', file: 'actual.fit' });
    expect(ports.persistImages).toHaveBeenCalledBefore(ports.ensureFit);
    expect(ports.ensureFit).toHaveBeenCalledWith('session');
  });

  it('stops at a failed rename before any image changes', async () => {
    const ports = actions();
    const error = new Error('disk full');
    ports.rename.mockRejectedValueOnce(error);
    await expect(prepareUpload('session', 'New title', ports)).resolves.toEqual({
      state: 'failed',
      step: 'rename',
      error,
    });
    expect(ports.persistImages).not.toHaveBeenCalled();
    expect(ports.ensureFit).not.toHaveBeenCalled();
  });

  it('rejects a response for another ride', async () => {
    const ports = actions();
    await expect(prepareUpload('other', undefined, ports)).resolves.toMatchObject({
      state: 'failed',
      step: 'fit',
    });
    expect(ports.rename).not.toHaveBeenCalled();
  });
});
