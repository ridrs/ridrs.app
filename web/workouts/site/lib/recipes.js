// SPDX-License-Identifier: AGPL-3.0-or-later
// Workout recipes: power as a fraction of FTP per interval type, laid over a video's measured intervals.
// Pure functions, shared by the site and the tests (test/recipes.test.js).

export const DEFAULT_FTP = 250;

/*
 * Intensities are fractions of FTP, so a recipe is equally hard for every rider. Evidence (Nov 2026):
 * - Tabata 1996: 20 s at "170 % VO2max" / 10 s passive, 7–8 bouts to exhaustion. 170 % of VO2max power is
 *   roughly 225 % FTP (FTP ≈ 75 % of maximal aerobic power, MAP; Stern's 72–77 % rule). At 170 % riders
 *   manage only ~4 bouts; 7–8 bouts work at ~115 % of the power at VO2max (Physiology International 2018,
 *   "Defining the number of bouts…"; PeerJ 2020, 20s:10s at 115/130/170 % peak power). 115 % MAP ≈ 150 % FTP.
 * - Short intervals with little rest at about the power at VO2max (Rønnestad 2015, 30 s / 15 s): work ~112 %
 *   of the 5-min interval power, i.e. ~120 % FTP. The time near VO2max comes from the high average, not the peaks.
 * - Chosen: Classic 140 % / 40 % (a margin below the 150 % ceiling for 8 bouts, since FTP tests and the 75 % ratio vary).
 * - "Norwegian" 20/10 with rest above FTP: no study prescribes it. An average of ~115–118 % FTP (≈ 87–90 % MAP)
 *   keeps it in the VO2max zone and doable for 4 min; 136/120 % (average 131 % FTP ≈ 98 % MAP) is a near-maximal
 *   effort that most riders cannot hold for 8 rounds.
 */
export const RECIPES = [
  { id: 'classic', name: 'Classic Tabata', note: 'about 105–110 % of VO2max power: 8 hard but doable rounds, easy spin in the rest',
    fits: { work: [15, 25], rest: [5, 15] }, warmup: 0.55, work: 1.40, recovery: 0.40, cooldown: 0.50 },
  { id: 'norwegian', name: 'Norwegian Tabata', note: 'no real rest; average 118 % FTP keeps you near VO2max for 4 min',
    fits: { work: [15, 25], rest: [5, 15] }, warmup: 0.60, work: 1.25, recovery: 1.05, cooldown: 0.50 },
];

export const recipeById = (id) => RECIPES.find((r) => r.id === id) ?? RECIPES[0];

const inRange = (x, [lo, hi]) => x >= lo && x <= hi;

/** Recipes that suit a video's pattern ({workSec, restSec}). */
export const fittingRecipes = (pattern) => RECIPES.filter((r) => inRange(pattern.workSec, r.fits.work) && inRange(pattern.restSec, r.fits.rest));

/** Watts for a fraction of FTP, rounded to 5 W. */
export const watts = (pct, ftp) => Math.round((pct * ftp) / 5) * 5;

/**
 * Video intervals × recipe × FTP → [{startSec, endSec, type, round, pct, watts, confidence}].
 * Gaps between intervals are filled with the previous type so the timeline has no holes.
 */
export function resolveWorkout(intervals, recipe, ftp = DEFAULT_FTP) {
  return [...intervals].sort((a, b) => a.startSec - b.startSec).map((iv) => {
    const pct = recipe[iv.type] ?? recipe.recovery;
    return { startSec: iv.startSec, endSec: iv.endSec, type: iv.type, round: iv.round ?? null, pct, watts: watts(pct, ftp), confidence: iv.confidence ?? 1 };
  });
}

/** Index of the step at time s (binary search), -1 before the first, last index after the end. */
export function stepIndexAt(steps, s) {
  if (!steps.length || s < steps[0].startSec) return -1;
  let lo = 0, hi = steps.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (steps[mid].startSec <= s) lo = mid; else hi = mid - 1; }
  return lo;
}

/** Number of work rounds in a workout. */
export const roundCount = (steps) => steps.filter((x) => x.type === 'work').length;

/**
 * Overlay text events from intervals, countdowns and spoken coach callouts:
 * each spoken count shows from its actual starting number, interval boundaries show "GO" / "REST" / "DONE",
 * and coach shouts ("Round 1", "Halfway there", "Welcome to Tabata", …) show when spoken.
 * → [{startSec, endSec, text, kind}] sorted by time.
 */
export function overlayEvents(countdowns = [], { intervals = [], textEvents = [], countHold = 0.55, cueHold = 1.2 } = {}) {
  const cue = { work: 'GO', recovery: 'REST', cooldown: 'DONE' };
  const hard = [];

  for (const c of countdowns) {
    const pts = [...(c.points ?? [])]
      .filter((p) => (p.count === undefined || p.count > 0) && p.timeSec < c.targetSec - 1e-6)
      .sort((a, b) => a.timeSec - b.timeSec);
    pts.forEach((p, i) => {
      const next = pts[i + 1]?.timeSec ?? c.targetSec;
      hard.push({ startSec: p.timeSec, endSec: Math.min(p.timeSec + countHold, next), text: String(p.label ?? p.count), kind: 'count' });
    });
    if (!intervals.length && cue[c.into]) {
      hard.push({ startSec: c.targetSec, endSec: c.targetSec + cueHold, text: cue[c.into], kind: c.into });
    }
  }

  for (const iv of intervals) {
    if (iv.startSec > 0 && cue[iv.type]) {
      hard.push({ startSec: iv.startSec, endSec: iv.startSec + cueHold, text: cue[iv.type], kind: iv.type });
    }
  }
  hard.sort((a, b) => a.startSec - b.startSec);

  const shouts = [];
  const sortedTexts = [...textEvents].sort((a, b) => a.timeSec - b.timeSec);
  for (let i = 0; i < sortedTexts.length; i++) {
    const te = sortedTexts[i];
    let startSec = te.timeSec;
    const activeCue = hard.find((h) => h.kind !== 'count' && startSec >= h.startSec - 0.05 && startSec < h.startSec + 0.75);
    if (activeCue) startSec = activeCue.startSec + 0.75;
    let endSec = Math.max(startSec + 1.1, te.endSec ?? startSec + 1.5);
    const nextText = sortedTexts[i + 1];
    if (nextText && nextText.timeSec < endSec) endSec = nextText.timeSec;
    const nextHard = hard.find((h) => h.startSec > startSec + 0.15 && h.startSec < endSec);
    if (nextHard) endSec = nextHard.startSec;
    if (endSec - startSec >= 0.35) {
      shouts.push({ startSec, endSec, text: te.text, kind: te.kind ?? 'callout' });
    }
  }

  return [...hard, ...shouts].sort((a, b) => a.startSec - b.startSec);
}

/** The overlay event visible at s, or null. */
export function eventAt(events, s) {
  let found = null;
  for (const e of events) { if (e.startSec > s) break; if (s < e.endSec) found = e; }
  return found;
}

/** Length of a resolved workout in seconds. */
export function totalSec(steps) { return steps.length ? steps.at(-1).endSec - steps[0].startSec : 0; }
