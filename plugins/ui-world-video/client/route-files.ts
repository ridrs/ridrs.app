// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteOffer } from '@ridrs/contracts';
import type { Messages } from './i18n/en.ts';

/**
 * The files the video world plays, from the availability of the ridden route's offer (ADR 0068):
 * those of a route that is ready, else why there are none, in the rider's words. A route that
 * failed, such as a stream that broke off during the ride (ADR 0178), says its downloader's reason.
 */
export function routeFilesOf(
  availability: RouteOffer['availability'] | undefined,
  text: Messages,
): { readonly files: Readonly<Record<string, string>> } | { readonly problem: string } {
  switch (availability?.state) {
    case 'ready':
      return availability.files ? { files: availability.files } : { problem: text.notOnDevice };
    case 'failed':
      return { problem: availability.reason };
    case 'fetching':
    case 'importing':
      return { problem: text.stillComing };
    default:
      return { problem: text.notOnDevice };
  }
}
