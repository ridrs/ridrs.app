// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  headlessOnly,
  nativeOnly,
  nodeOnly,
  shared,
} from '../../packages/host-profiles/src/selection.ts';

// Positive expectations, independent of host exclusions, Vite discovery and resolver output.
export const expectedNative = [...shared, ...nativeOnly];
export const expectedHeadless = [...shared, ...headlessOnly, ...nodeOnly];
