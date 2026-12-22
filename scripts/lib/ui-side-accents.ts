// SPDX-License-Identifier: AGPL-3.0-or-later

// A side border or an inset shadow follows the box's own corner radius.
// Straight separators and the workout HUD's independent zone bars are fine.
const side = /\bborder-?(?:left|inline-?start)(?:-?(?:width|color|style))?['"]?\s*:\s*['"`]?([^;'"`},]+)/gi;
const reset = /^(?:0(?:px)?|none|transparent|unset)(?:\s|$)/i;
const shorthand = /\bborder-?(?:width|color|style)\s*:\s*['"]?([^;{}'"`,]+)/gi;
const offsets = /(?:^|[\s:])(0|[\d.]+(?:px|r?em)|var\([^)]+\)|\$value(?:px|r?em)?)\s+(-?[\d.]+(?:px|r?em)?)(?:\s|$)/i;

// CSS uses top left, top right, bottom right, bottom left. A two- or three-value
// radius takes its bottom left from the top right. Preserve explicit square corners.
function roundLeft(body: string): boolean | undefined {
  const values = /\bborder-?radius['"]?\s*:\s*['"`]?([^;,'"`/]+)/i
    .exec(body.replace(/var\([^)]+\)/g, 'token'))?.[1]?.trim().split(/\s+/);
  if (values) {
    const [top, right = top, , bottom = right] = values;
    return [top, bottom].some((value) => value && !reset.test(value));
  }
  if (/\bborder-?(?:top|bottom)-?left-?radius\s*:\s*(?!\s*0\b)/i.test(body)) return true;
  return undefined;
}

function* accents(body: string): Generator<number> {
  for (const match of body.matchAll(side)) {
    if (!reset.test(match[1]?.trim() ?? '')) yield match.index;
  }
  for (const match of body.matchAll(shorthand)) {
    const [top, right, bottom, left, extra] = match[1]?.trim().split(/\s+/) ?? [];
    if (!extra && left && left !== right && top === bottom && !reset.test(left)) yield match.index;
  }
  // Inspect each shadow separately. An all-around ring and a progress line both have x = 0.
  for (const match of body.matchAll(/[^;,{}'"`]+/g)) {
    const index = match[0].search(/\binset(?=\s|$)/i);
    if (index < 0) continue;
    const [, x, y] = offsets.exec(match[0]) ?? [];
    if (x && y && Number.parseFloat(x) !== 0 && Number.parseFloat(y) === 0) yield match.index + index;
  }
}

// Associate .row[aria-selected] and .row:hover with .row, never with an ancestor.
// React style objects can also spread a named base style such as {...PANEL, ...}.
export function sideAccents(source: string): number[] {
  if (!/border-?(?:(?:top|bottom)-?left-?)?radius/i.test(source)) return [];
  const text = source
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .replace(/\$\{[^{}\n]+\}/g, '$value');
  const rounded = new Set<string>();
  const rules = [];
  for (const match of text.matchAll(/\{([^{}]*)\}/g)) {
    const body = match[1] ?? '';
    if (!/border|inset/i.test(body)) continue;
    const head = text.slice(Math.max(0, match.index - 512), match.index).split(/[{}`;]/).pop() ?? '';
    const radius = roundLeft(body);
    const targets = head.split(',').map((selector) => selector.trim().split(/\s+|[>+~]/).pop() ?? '');
    const name = /\bconst\s+(\w+)\s*=\s*$/.exec(head)?.[1];
    if (radius) {
      if (name) rounded.add(name);
      for (const target of targets) if (/^\.[\w-]+$/.test(target)) rounded.add(target);
    }
    rules.push({ body, targets, radius, start: match.index + 1 });
  }
  const lines = new Set<number>();
  for (const { body, targets, radius, start } of rules) {
    const inheritsRadius = targets.some((target) =>
      !target.includes('::') && rounded.has(/^\.[\w-]+/.exec(target)?.[0] ?? ''),
    ) || [...body.matchAll(/\.\.\.(\w+)/g)].some((spread) => rounded.has(spread[1] ?? ''));
    if (!(radius ?? inheritsRadius)) continue;
    for (const offset of accents(body)) lines.add(text.slice(0, start + offset).split('\n').length);
  }
  return [...lines].sort((a, b) => a - b);
}
