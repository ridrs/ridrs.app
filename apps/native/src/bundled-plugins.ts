// SPDX-License-Identifier: AGPL-3.0-or-later

import { manifests, modules } from 'virtual:ridrs-native-catalogue';
import type { BundledPluginSet } from '@ridrs/core';

export const bundledPlugins: BundledPluginSet = { manifests, modules };
