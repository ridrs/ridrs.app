// SPDX-License-Identifier: AGPL-3.0-or-later
// The prompt of an AI hero picture (ridrs_app ADR 0133): the scene of the text model (src/pictures.js), the fixed rules and a random
// variety. Pure, shared by the admin page and the tests. Its wording comes from the pilot of 2026-12-01; a change of the rules
// here or in src/pictures.js needs a new VERSION in src/openrouter.js.

const LAYOUT = 'Ultra-wide 21:9 composition. Put the road, the cyclist and the main landmark entirely within the right 45 % of the frame. '
  + 'Keep the left 55 % calm, rather dark and low in contrast (hillside, forest or haze, without people, buildings or bright highlights), '
  + 'because an interface panel covers it. One continuous scene with one continuous horizon: no seam, no split, no border, no panel drawn '
  + 'in the picture. Nothing important in the bottom fifth.';
const REALISM = 'It must look like a real, unedited photograph that a photographer actually took on location at this exact place: the real '
  + 'geography as it is there, with the true shape of the coast, valleys, mountains and settlements, how land and water really lie and '
  + 'which side the sea or the valley is on. Do not invent, mirror or rearrange the landscape; no fjord-like inlets, lakes or extra '
  + 'mountains where the real place has none. Natural camera lens and exposure, real-world scale; no painterly, fantasy, HDR or '
  + 'computer-render look.';
const LETTERING = 'Show every building, also a famous one, without any lettering: no name, sign or writing on its façade or roof.';
const style = (extras) => 'Photorealistic landscape photograph, true to the place and its road, natural colours, sharp detail. '
  + `${extras.includes('riders') ? 'The cyclists small,' : 'One lone road cyclist, small,'} seen from behind. `
  + `${extras.includes('traffic') ? 'No text' : 'No cars, no text'}, no signs with writing, no logos, no watermarks.`;

const SKIES = { blue: ['deep blue sky with a few small clouds at most', 'clear, saturated blue sky'],
  other: ['dramatic broken clouds with the sun breaking through', 'high thin veil clouds softening the light',
    'soft overcast with bright gaps, low clouds clinging to the higher slopes'] };
const MOODS = ['early morning: low warm sun from the side, long shadows, light mist lying in the lower valleys',
  'late morning: fresh, crisp light and very clear air', 'midday: high bright sun and strong colours',
  'late afternoon: warm golden light and long soft shadows',
  'shortly before sunset: glowing warm light on the high slopes while the valleys lie in soft shade'];
const RAIN = 'just after a rain shower: wet, shining road and fresh, saturated colours as the clouds break up';
const VIEWS = ['seen from high above, looking down on the road', 'seen from road level, a little behind the cyclist',
  'seen from across the valley or bay, with the road running along the slope'];
const EXTRAS = {
  houses: 'A few houses or a small village typical of this region, in its local style and materials, in the right part of the frame or far away.',
  traffic: 'One or two ordinary cars or a motorbike on the road, small and well ahead of or behind the cyclist, without readable number plates.',
  vegetation: 'Vegetation typical of exactly this region in the right foreground (its typical trees, shrubs, flowers or crops), true to the season.',
  riders: 'A small group of two or three road cyclists riding together instead of a lone rider.',
  detail: 'One local detail by the road, such as a small chapel, an old stone wall, grazing animals or a café terrace, without readable writing.',
};

/**
 * A random variety, so that not every picture is road and rock in the midday sun: two in three skies are blue, and the light, the
 * viewpoint and two extras change. `rand` gives numbers in [0, 1).
 */
export function variety(rand = Math.random) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const blue = rand() < 2 / 3, sky = pick(blue ? SKIES.blue : SKIES.other), mood = pick(blue ? MOODS : [...MOODS, RAIN]), view = pick(VIEWS);
  const first = pick(Object.keys(EXTRAS)), extras = [first, pick(Object.keys(EXTRAS).filter((e) => e !== first))];
  return { blue, extras, text: `Time of day and light: ${mood}. Sky: ${sky}. Viewpoint: ${view}. ${extras.map((e) => EXTRAS[e]).join(' ')}` };
}

/** The whole prompt; its guesses (`uncertain`) and its light, which the variety sets, stay out. The editor may edit all of it. */
export function heroPrompt(scene, v) {
  const marks = scene.landmarks.length ? ` Landmarks: ${scene.landmarks.join(', ')}.` : '';
  const famous = scene.signature.length ? ['What this place is famous for must be clearly visible and recognisable, as part of the main subject on '
    + `the right, the most important first: ${scene.signature.join('; ')}.`] : [];
  return [`${scene.motif}. ${scene.sceneDescription} Road: ${scene.road}. Season: ${scene.season}.${marks}`, ...famous,
    LAYOUT, style(v.extras), LETTERING, v.text, REALISM].join('\n\n');
}
