// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The skyline of a picture of classes (ADR 0165): in each column the first row from the top that
 * is not sky; -1 where the column's top is not sky (something reaches above the picture) or where
 * the column is sky to its foot.
 *
 * `classes` holds a class index per pixel, row by row; `sky` is the sky's index.
 */
export function skylineOf(classes: Uint8Array, width: number, height: number, sky = 0): Int32Array {
  const out = new Int32Array(width).fill(-1);
  for (let x = 0; x < width; x += 1) {
    if (classes[x] !== sky) continue;
    for (let y = 1; y < height; y += 1) {
      if (classes[y * width + x] !== sky) {
        out[x] = y;
        break;
      }
    }
  }
  return out;
}

/** The skyline at `x` px (a pixel's centre at +0.5), linear between columns; none where a neighbour has none. */
export function skylineAt(skyline: Int32Array, x: number): number | undefined {
  const f = x - 0.5;
  const c0 = Math.floor(f);
  if (c0 < 0 || c0 + 1 >= skyline.length) return undefined;
  const a = skyline[c0] as number;
  const b = skyline[c0 + 1] as number;
  if (a < 0 || b < 0) return undefined;
  const t = f - c0;
  return a + (b - a) * t;
}
