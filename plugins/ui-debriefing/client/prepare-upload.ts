// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ExportFit } from '@ridrs/contracts';

interface Preparation {
  rename(sessionId: string, name: string): Promise<unknown>;
  persistImages(): Promise<void>;
  ensureFit?(sessionId: string): Promise<ExportFit>;
}

type Step = 'rename' | 'images' | 'fit';

type PreparedUpload =
  | { readonly state: 'ready'; readonly file: string }
  | { readonly state: 'local' }
  | { readonly state: 'failed'; readonly step: Step; readonly error: unknown };

/** A single attempt. Only the exporter knows the final path, including after a rename. */
export async function prepareUpload(
  sessionId: string,
  name: string | undefined,
  actions: Preparation,
): Promise<PreparedUpload> {
  let step: Step = 'rename';
  try {
    if (name !== undefined) await actions.rename(sessionId, name);
    step = 'images';
    await actions.persistImages();
    if (!actions.ensureFit) return { state: 'local' };
    step = 'fit';
    const fit = await actions.ensureFit(sessionId);
    if (fit.sessionId !== sessionId) throw new Error('The FIT export belongs to another ride');
    return { state: 'ready', file: fit.file };
  } catch (error) {
    return { state: 'failed', step, error };
  }
}
