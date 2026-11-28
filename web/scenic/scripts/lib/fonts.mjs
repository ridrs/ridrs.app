// SPDX-License-Identifier: AGPL-3.0-or-later
// The ridrs typefaces, self-hosted (no Google Fonts request): the weights the sites use, latin + latin-ext only.
// Shared by the builds of ridrs Scenic and ridrs Workouts; each site has the @fontsource packages in its own node_modules.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const FONTS = { 'chakra-petch': ['600-italic', '700-italic'], 'jetbrains-mono': ['500'], 'plus-jakarta-sans': ['400', '500', '600', '700'] };

/** Copies the woff2 files and licences from `<root>/node_modules/@fontsource` to `<dist>/vendor/fonts` and writes fonts.css. */
export function vendorFonts(root, dist) {
  const out = join(dist, 'vendor/fonts');
  const fontCss = [];
  mkdirSync(out, { recursive: true });
  for (const [pkg, weights] of Object.entries(FONTS)) {
    const dir = join(root, 'node_modules/@fontsource', pkg);
    cpSync(join(dir, 'LICENSE'), join(out, `${pkg}.LICENSE`));
    for (const w of weights) for (const subset of ['latin-ext', 'latin']) {
      const css = readFileSync(join(dir, `${subset}-${w}.css`), 'utf8')
        .replace(/, url\([^)]*\.woff\) format\('woff'\)/g, '')
        .replace(/url\(\.\/files\/([^)]+\.woff2)\)/g, (_, f) => { cpSync(join(dir, 'files', f), join(out, f)); return `url(${f})`; });
      fontCss.push(css);
    }
  }
  writeFileSync(join(out, 'fonts.css'), fontCss.join('\n'));
}
