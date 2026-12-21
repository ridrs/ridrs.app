// node --test tests/cuts/cuts.test.ts   (Node >= 23: TypeScript types are stripped)
import assert from "node:assert/strict";
import { test } from "node:test";
import { addCut, cutsChanged, cutsParam, removeCut } from "../../src/cuts.ts";

test("cuts set by hand are positive video seconds, rounded, sorted and unique for the run", () => {
  assert.deepEqual(cutsParam([5813.474, 5575.6, 5890.27]), [5575.6, 5813.47, 5890.27]);
  assert.deepEqual(cutsParam([12.345, 12.346]), [12.35]);
  assert.deepEqual(cutsParam([0, -1, NaN, Infinity, "49", null, 49]), [49]);
  for (const x of [null, undefined, [], [0], "5,6"]) assert.equal(cutsParam(x), null);
});

test("a cut within half a second of another replaces it; removing finds it the same way", () => {
  assert.deepEqual(addCut(null, 5575.6), [5575.6]);
  assert.deepEqual(addCut([5575.6, 5890.27], 5813.47), [5575.6, 5813.47, 5890.27]);
  assert.deepEqual(addCut([5575.6], 5575.9), [5575.9]);
  assert.deepEqual(addCut([5575.6], -2), [5575.6]);
  assert.equal(removeCut([5575.6], 5575.8), null);
  assert.deepEqual(removeCut([5575.6, 5890.27], 5890.0), [5575.6]);
});

test("a rerun is needed only when the cuts differ from those of the last run", () => {
  assert.ok(cutsChanged([5575.6], null));
  assert.ok(cutsChanged(null, [5575.6]));
  assert.ok(cutsChanged([5575.6], [5575.6, 5890.27]));
  assert.ok(!cutsChanged([5575.601], [5575.6]));
  assert.ok(!cutsChanged([], undefined));
});
