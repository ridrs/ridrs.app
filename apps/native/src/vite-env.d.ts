// SPDX-License-Identifier: AGPL-3.0-or-later

/// <reference types="vite/client" />

/** The ridrs version (root package.json), set by vite.config.ts. */
declare const __RIDRS_VERSION__: string;

declare module 'virtual:ridrs-native-catalogue' {
  export const manifests: import('@ridrs/core').BundledPluginSet['manifests'];
  export const modules: import('@ridrs/core').BundledPluginSet['modules'];
}
