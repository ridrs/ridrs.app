// SPDX-License-Identifier: AGPL-3.0-or-later
// ridrs.app hands /workouts/* to the ridrs-workouts Worker (Service Binding WORKOUTS) unchanged.
import { describe, expect, it } from "vitest";
import { route } from "../src/router.js";

describe("workouts route", () => {
  it("forwards /workouts paths to the binding", async () => {
    const seen = [];
    const WORKOUTS = { fetch: async (r) => { seen.push(r.url); return new Response("from workouts", { status: 207 }); } };
    for (const path of ["/workouts", "/workouts/", "/workouts/v/abc.json"]) {
      const res = await route(new Request(`https://ridrs.app${path}`), { WORKOUTS });
      expect(res.status).toBe(207);
    }
    expect(seen).toEqual(["https://ridrs.app/workouts", "https://ridrs.app/workouts/", "https://ridrs.app/workouts/v/abc.json"]);
  });

  it("answers 503 without the binding and leaves look-alike paths alone", async () => {
    expect((await route(new Request("https://ridrs.app/workouts/"), {})).status).toBe(503);
    const WORKOUTS = { fetch: async () => new Response("no", { status: 207 }) };
    expect((await route(new Request("https://ridrs.app/workoutsx"), { WORKOUTS }))?.status).not.toBe(207);
  });
});
