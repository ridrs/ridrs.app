// SPDX-License-Identifier: AGPL-3.0-or-later

/** The vertical crop keeps the road above the fade and the skyline below the menu. */
const landscapes = [
  { image: new URL('./assets/pictures/alpensee.webp', import.meta.url).href, position: '50% 75%' },
  {
    image: new URL('./assets/pictures/mittelmeer.webp', import.meta.url).href,
    position: '50% 45%',
  },
  { image: new URL('./assets/pictures/toskana.webp', import.meta.url).href, position: '50% 24%' },
  { image: new URL('./assets/pictures/dolomiten.webp', import.meta.url).href, position: '50% 78%' },
  { image: new URL('./assets/pictures/atlantik.webp', import.meta.url).href, position: '50% 45%' },
] as const;

const KEY = 'ridrs.ui-main-top-bar.landscape';
let inMemory = '';
let storageAvailable = true;

/** A local calendar day, independent of the ride clock. Keep the choice across UI remounts
 * even if the WebView denies access to persistent storage. */
export function dailyLandscape(now: Date) {
  const day = now.toDateString();
  let saved = inMemory;
  try {
    if (storageAvailable) saved = window.localStorage.getItem(KEY) ?? saved;
  } catch {
    storageAvailable = false;
  }
  const [lastDay, lastIndex] = saved.split('|');
  const previous = landscapes[Number(lastIndex)];
  if (lastDay === day && previous) return previous;

  const choices = landscapes.filter((picture) => picture !== previous);
  const picked = choices[Math.floor(Math.random() * choices.length)] ?? landscapes[0];
  inMemory = `${day}|${landscapes.indexOf(picked)}`;
  try {
    if (storageAvailable) window.localStorage.setItem(KEY, inMemory);
  } catch {
    storageAvailable = false;
  }
  return picked;
}
