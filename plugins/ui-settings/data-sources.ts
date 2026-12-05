// SPDX-License-Identifier: AGPL-3.0-or-later

import { providerIdSchema, type SettingsDocument } from '@ridrs/contracts';
import { z } from 'zod';

/**
 * The provider the rider chose for each data type that has a choice (ADR 0075), and any upload
 * targets the rider switched off (ADR 0116), and any workout libraries left out (ADR 0150).
 */
export const dataSourcesDocumentSchema = z
  .object({
    sources: z.record(z.string().min(1), providerIdSchema),
    disabledUploads: z.array(providerIdSchema).optional(),
    /** Workout libraries the rider left out (ADR 0150). */
    excludedLibraries: z.array(providerIdSchema).optional(),
  })
  .strict();

export type DataSourcesDocument = z.infer<typeof dataSourcesDocumentSchema>;

export const DATA_SOURCES_DOCUMENT: SettingsDocument<DataSourcesDocument> = {
  name: 'data-sources',
  version: 1,
  schema: dataSourcesDocumentSchema,
};
