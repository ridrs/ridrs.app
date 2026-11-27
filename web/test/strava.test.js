// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { route } from "../src/router.js";
import { decryptEvent, makeEnv, newClient, signedRequest } from "./helpers.js";

const STATE = "A".repeat(10) + "b.c~d-" + "9".repeat(16);

describe("Strava OAuth bounce & result", () => {
  it("bounces code, state and granted scope to ridrs://oauth/strava and polls /strava/oauth/status", async () => {
    const scope = "read,profile:read_all,profile:write,activity:read_all,activity:write";
    const res = await route(
      new Request(`https://ridrs.app/strava/oauth/callback?code=strava_code-1&state=${STATE}&scope=${encodeURIComponent(scope)}`),
      {},
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await res.text();
    const csp = res.headers.get("content-security-policy");
    const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
    const hash = createHash("sha256").update(script).digest("base64");
    expect(csp).toContain(`script-src 'sha256-${hash}'`);
    expect(script).toContain("/strava/oauth/status");
    expect(script).toContain(`ridrs://oauth/strava?code=strava_code-1&state=${STATE}&scope=${encodeURIComponent(scope)}`);
  });

  it("rejects invalid or repeated scope parameters", async () => {
    const get = (q) => route(new Request(`https://ridrs.app/strava/oauth/callback?${q}`), {});
    expect((await get(`code=abc&state=${STATE}&scope=bad%20scope`)).status).toBe(400);
    expect((await get(`code=abc&state=${STATE}&scope=read&scope=activity:write`)).status).toBe(400);
    expect((await get(`error=access_denied&state=${STATE}&scope=read`)).status).toBe(400);
  });

  it("records and polls sign-in results on /strava/oauth/result and /strava/oauth/status", async () => {
    const env = makeEnv();
    const post = (path, body) =>
      route(
        new Request(`https://ridrs.app${path}`, {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "content-type": "application/json", "cf-connecting-ip": "8.8.8.8" },
        }),
        env,
      );
    expect((await (await post("/strava/oauth/status", { state: STATE })).json()).status).toBe("pending");
    expect((await post("/strava/oauth/result", { state: STATE, ok: true })).status).toBe(204);
    expect((await (await post("/strava/oauth/status", { state: STATE })).json()).status).toBe("ok");
  });
});

describe("Strava stateless OAuth token & refresh proxy", () => {
  let env;
  let calls;

  beforeEach(() => {
    calls = [];
    env = makeEnv({ STRAVA_CLIENT_ID: "12345", STRAVA_CLIENT_SECRET: "strava-top-secret" });
    vi.stubGlobal("fetch", async (url, init) => {
      const body = new URLSearchParams(init.body);
      calls.push({ url: String(url), method: init.method, params: Object.fromEntries(body.entries()) });
      if (body.get("code") === "valid_code" && body.get("client_secret") === "strava-top-secret") {
        return new Response(
          JSON.stringify({
            token_type: "Bearer",
            access_token: "acc_tok_1",
            refresh_token: "ref_tok_1",
            expires_at: 1800000000,
            athlete: { id: 77, firstname: "Alex", lastname: "Rider" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (body.get("refresh_token") === "valid_refresh" && body.get("client_secret") === "strava-top-secret") {
        return new Response(
          JSON.stringify({
            token_type: "Bearer",
            access_token: "acc_tok_2",
            refresh_token: "ref_tok_2",
            expires_at: 1800021600,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ message: "Bad Request", errors: [{ field: "code", code: "invalid" }] }), {
        status: 400,
      });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const post = (path, body, { type = "application/json", ip = "5.5.5.5" } = {}) =>
    route(
      new Request(`https://ridrs.app${path}`, {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body),
        headers: { ...(type ? { "content-type": type } : {}), "cf-connecting-ip": ip },
      }),
      env,
    );

  it("exchanges an authorization code without storing any token or secret", async () => {
    const res = await post("/strava/oauth/token", { code: "valid_code" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const json = await res.json();
    expect(json).toEqual({
      access_token: "acc_tok_1",
      refresh_token: "ref_tok_1",
      expires_at: 1800000000,
    });
    expect(calls).toEqual([
      {
        url: "https://www.strava.com/oauth/token",
        method: "POST",
        params: {
          client_id: "12345",
          client_secret: "strava-top-secret",
          code: "valid_code",
          grant_type: "authorization_code",
        },
      },
    ]);
    const dbDump = JSON.stringify(env.DB.raw.prepare("SELECT * FROM devices").all());
    expect(dbDump).not.toContain("acc_tok_1");
    expect(dbDump).not.toContain("ref_tok_1");
  });

  it("refreshes a token statelessly", async () => {
    const res = await post("/strava/oauth/refresh", { refresh_token: "valid_refresh" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      access_token: "acc_tok_2",
      refresh_token: "ref_tok_2",
      expires_at: 1800021600,
    });
    expect(calls[0].params).toEqual({
      client_id: "12345",
      client_secret: "strava-top-secret",
      refresh_token: "valid_refresh",
      grant_type: "refresh_token",
    });
  });

  it("answers 401 when Strava rejects the code or refresh token, and 502 when unconfigured", async () => {
    expect((await post("/strava/oauth/token", { code: "expired_code" })).status).toBe(401);
    expect((await post("/strava/oauth/refresh", { refresh_token: "revoked_refresh" })).status).toBe(401);
    env.STRAVA_CLIENT_SECRET = undefined;
    expect((await post("/strava/oauth/token", { code: "valid_code" })).status).toBe(502);
  });

  it("validates bodies, methods and rate limits per IP", async () => {
    expect((await post("/strava/oauth/token", {})).status).toBe(400);
    expect((await post("/strava/oauth/refresh", { refresh_token: "bad space" })).status).toBe(400);
    expect((await post("/strava/oauth/token", { code: "valid_code" }, { type: "text/plain" })).status).toBe(415);
    expect((await route(new Request("https://ridrs.app/strava/oauth/token"), env)).status).toBe(405);
    let last;
    for (let i = 0; i < 61; i++) {
      last = await post("/strava/oauth/refresh", { refresh_token: "valid_refresh" }, { ip: "7.7.7.7" });
    }
    expect(last.status).toBe(429);
  });
});

describe("Strava device registration & webhooks", () => {
  let env;
  let notified;

  beforeEach(() => {
    notified = [];
    env = makeEnv({
      STRAVA_WEBHOOK_VERIFY_TOKEN: "verify-strava-123",
      STRAVA_WEBHOOK_SUBSCRIPTION_ID: "98765",
    });
    env.MAILBOX_HUB = {
      idFromName: (id) => id,
      get: (id) => ({
        fetch: async (url, init) => {
          if (String(url).endsWith("/notify")) notified.push({ id, event: JSON.parse(init.body) });
          return new Response("ok");
        },
      }),
    };
    vi.stubGlobal("fetch", async (url, init) => {
      expect(String(url)).toBe("https://www.strava.com/api/v3/athlete");
      const token = init.headers.authorization.replace("Bearer ", "");
      return token === "strava_good"
        ? new Response(JSON.stringify({ id: 67890, firstname: "Alex" }), { status: 200 })
        : new Response("no", { status: 401 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const post = (path, body, headers = {}) =>
    route(
      new Request(`https://ridrs.app${path}`, {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body),
        headers,
      }),
      env,
    );

  async function registerStrava(client, token = "strava_good") {
    const res = await post("/devices", {
      provider: "strava",
      token,
      sign_pub: client.signPub,
      enc_pub: client.encPub,
      name: "ridrs",
    });
    expect(res.status).toBe(200);
    return (await res.json()).device_id;
  }

  it("verifies GET /strava/webhook subscription challenges", async () => {
    const ok = await route(
      new Request(
        "https://ridrs.app/strava/webhook?hub.mode=subscribe&hub.verify_token=verify-strava-123&hub.challenge=ch_abc_1",
      ),
      env,
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ "hub.challenge": "ch_abc_1" });

    const badToken = await route(
      new Request(
        "https://ridrs.app/strava/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=ch_abc_1",
      ),
      env,
    );
    expect(badToken.status).toBe(401);

    const badMode = await route(
      new Request(
        "https://ridrs.app/strava/webhook?hub.mode=unsubscribe&hub.verify_token=verify-strava-123&hub.challenge=ch_abc_1",
      ),
      env,
    );
    expect(badMode.status).toBe(400);
  });

  it("registers a Strava device under strava.<id> and delivers encrypted activity events", async () => {
    const c = newClient();
    const deviceId = await registerStrava(c);
    const devRow = env.DB.raw.prepare("SELECT athlete_id FROM devices WHERE device_id = ?").get(deviceId);
    expect(devRow.athlete_id).toBe("strava.67890");

    // Wrong subscription_id is rejected
    expect(
      (
        await post("/strava/webhook", {
          subscription_id: 11111,
          object_type: "activity",
          aspect_type: "create",
          object_id: 555,
          owner_id: 67890,
          event_time: 1700000100,
          updates: {},
        })
      ).status,
    ).toBe(401);

    // Authorized activity create & delete
    const createRes = await post("/strava/webhook", {
      subscription_id: 98765,
      object_type: "activity",
      aspect_type: "create",
      object_id: 555,
      owner_id: 67890,
      event_time: 1700000100,
      updates: {},
    });
    expect(createRes.status).toBe(200);

    const ts = Math.floor(Date.now() / 1000);
    const updates = await (
      await route(await signedRequest(c, deviceId, "GET", "/updates?since=0&limit=10", { ts }), env)
    ).json();
    expect(updates.events).toHaveLength(1);
    expect(updates.events[0].type).toBe("STRAVA_ACTIVITY_CREATED");
    expect(JSON.parse(decryptEvent(c, deviceId, updates.events[0]))).toMatchObject({
      type: "STRAVA_ACTIVITY_CREATED",
      object_id: 555,
      owner_id: 67890,
    });
    expect(notified).toHaveLength(1);
  });

  it("purges queued activity events immediately on athlete deauthorization and delivers STRAVA_DEAUTHORIZED", async () => {
    const c = newClient();
    const deviceId = await registerStrava(c);

    await post("/strava/webhook", {
      subscription_id: 98765,
      object_type: "activity",
      aspect_type: "create",
      object_id: 555,
      owner_id: 67890,
      event_time: 1700000100,
      updates: {},
    });
    await post("/strava/webhook", {
      subscription_id: 98765,
      object_type: "activity",
      aspect_type: "update",
      object_id: 555,
      owner_id: 67890,
      event_time: 1700000105,
      updates: { title: "Secret Morning Ride" },
    });
    expect(env.DB.raw.prepare("SELECT COUNT(*) n FROM events WHERE device_id = ?").get(deviceId).n).toBe(2);

    const deauth = await post("/strava/webhook", {
      subscription_id: 98765,
      object_type: "athlete",
      aspect_type: "update",
      object_id: 67890,
      owner_id: 67890,
      event_time: 1700000200,
      updates: { authorized: "false" },
    });
    expect(deauth.status).toBe(200);

    const rows = env.DB.raw.prepare("SELECT * FROM events WHERE device_id = ?").all(deviceId);
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe("STRAVA_DEAUTHORIZED");
    const plain = JSON.parse(decryptEvent(c, deviceId, rows[0]));
    expect(plain).toEqual({ type: "STRAVA_DEAUTHORIZED", timestamp: "1700000200" });
  });
});
