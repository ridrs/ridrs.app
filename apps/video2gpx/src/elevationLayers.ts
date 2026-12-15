// SPDX-License-Identifier: AGPL-3.0-or-later
export type EvidenceLayer = "axis" | "lidar" | "terrain";
export interface Layers extends Record<EvidenceLayer, boolean> {
  compact?: boolean;
  conflict: boolean;
  confidence: boolean;
  accepted: boolean;
  rejected: boolean;
  pitch: boolean;
  final: boolean;
  reference: boolean;
  p13: boolean;
  tunnel: boolean;
  filled: boolean;
  rug: boolean;
  grade: boolean;
  src: Record<string, boolean>;
}
export const DEFAULT_LAYERS: Layers = {
  conflict: true, confidence: true, accepted: false, rejected: false, pitch: false,
  axis: false, lidar: false, terrain: false, final: true, reference: true,
  p13: true, tunnel: true, filled: true, rug: true, grade: true, src: {},
};

/** Keep the same comparisons on both charts. The GPX may be the only available line. */
export function chartLayers(settings: Layers, expanded: boolean, hasProfile: boolean): Layers {
  const reference = !hasProfile || settings.reference;
  if (expanded) return { ...settings, reference };
  const { axis, lidar, confidence } = settings;
  return {
    ...DEFAULT_LAYERS, compact: true, src: {}, reference, axis, lidar, confidence,
    p13: false, tunnel: false, filled: false, rug: false, grade: false,
  };
}
