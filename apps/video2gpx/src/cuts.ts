// Scene cuts set by hand ("Schnitt hier"): a cut the pipeline does not find (a dissolve while driving) becomes a jump there
// (rsm/pipeline/cuts.py with_user_cuts, CLI --cuts; a change reruns the rotation step and every later one, motion is reused).
// Pure data functions; only type imports, so the module also runs under `node --test` (tests/cuts/cuts.test.ts).

/** two cuts closer than this (s) are the same cut: setting one replaces the other, removing finds it */
export const CUT_SAME_S = 0.5;

const sec = (t: unknown): number | null => (typeof t === "number" && Number.isFinite(t) && t > 0 ? Math.round(t * 100) / 100 : null);

/** the value stored in app.json and passed to the run: positive video seconds rounded to 1/100 s, sorted and unique, else null (none) */
export function cutsParam(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  const out = [...new Set(v.map(sec).filter((t): t is number => t != null))].sort((a, b) => a - b);
  return out.length ? out : null;
}

/** the cuts with one at t (replacing a cut within CUT_SAME_S); an invalid t leaves them as they are */
export function addCut(v: unknown, t: number): number[] | null {
  const cur = cutsParam(v) ?? [], s = sec(t);
  if (s == null) return cutsParam(cur);
  return cutsParam([...cur.filter((x) => Math.abs(x - s) >= CUT_SAME_S), s]);
}

/** the cuts without the one within CUT_SAME_S of t */
export const removeCut = (v: unknown, t: number): number[] | null => cutsParam((cutsParam(v) ?? []).filter((x) => Math.abs(x - t) >= CUT_SAME_S));

/** have the cuts set by hand changed since the last run (then a rerun is needed for them to take effect) */
export const cutsChanged = (cur: unknown, last: unknown): boolean => JSON.stringify(cutsParam(cur)) !== JSON.stringify(cutsParam(last));
