// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  bleBridgeConnectorCapability,
  bleCentralCapability,
  definePlugin,
  type PluginContext,
} from '@ridrs/contracts';
import { BridgeLink } from './bridge-link.ts';

const links = new WeakMap<PluginContext['instance'], BridgeLink>();

export default definePlugin({
  initialize({ instance, capabilities }) {
    // Consumers keep one central. Each connection attempt belongs to one link only.
    const active = () => {
      const link = links.get(instance);
      if (!link) throw new Error('The companion bridge is not running');
      return link.central;
    };
    capabilities.provide(bleCentralCapability, {
      route: 'companion',
      scan: (options) => active().scan(options),
      connect: async (id, options) => active().connect(id, options),
    });
  },

  start(ctx) {
    const link = new BridgeLink(ctx);
    links.set(ctx.instance, link);
    ctx.signal.addEventListener(
      'abort',
      () => {
        links.delete(ctx.instance);
        link.stop();
      },
      { once: true },
    );
    link.start(ctx.capabilities.get(bleBridgeConnectorCapability));
  },
});
