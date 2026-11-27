// Runs the Cloudflare D1 store against real SQLite (Node's built-in), using schema.sql.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createD1Store } from "../src/store-d1.js";
import { createApp, handleApi } from "../src/app.js";
import { fakeFetch, CV } from "./helpers/fake-upstream.js";

let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch {}

function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => { db.prepare(sql).run(...args); return { success: true }; }
  });
  return { prepare: sql => stmt(sql), batch: async list => { for (const s of list) await s.run(); } };
}

test("D1 store: same behaviour as the memory store, end to end", { skip: !DatabaseSync && "node:sqlite not available" }, async () => {
  const store = createD1Store(fakeD1());
  assert.equal(await store.hit("k", 60), 1); assert.equal(await store.hit("k", 60), 2);
  assert.equal(await store.acquire("lock", 60), true); assert.equal(await store.acquire("lock", 60), false);
  await store.release("lock"); assert.equal(await store.acquire("lock", 60), true);

  const app = createApp({ store, env: { SESSION_SECRET: "d1-secret-0123456789abcdef", ANTHROPIC_API_KEY: "k", COMPANY_BOARDS: "ashby:attio,greenhouse:typeform" }, fetchImpl: fakeFetch() });
  let cookie = "";
  const call = async (method, path, body) => {
    const res = await handleApi(app, new Request("https://t.test" + path, { method, headers: { origin: "https://t.test", "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined }));
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
  assert.equal((await call("POST", "/api/profile", { cvText: CV })).status, 200);
  let s = (await call("POST", "/api/search", { roles: ["Product Analyst", "Operations Associate", "Business Analyst", "Growth Analyst", "Operations Analyst"], where: "remote", level: "entry" })).data.search;
  for (let i = 0; i < 40 && s.status === "running"; i++) s = (await call("POST", `/api/search/${s.id}/step`, {})).data.search;
  assert.equal(s.status, "done"); assert.ok(s.results.length > 0);
  assert.equal((await call("POST", "/api/waitlist", { email: "a@b.co" })).status, 200);
  const me = (await call("GET", "/api/me")).data;
  assert.equal(me.search.id, s.id); assert.equal(me.waitlist, "a@b.co"); assert.equal(me.trial.searchesLeft, 9);
  assert.equal((await call("DELETE", "/api/me")).status, 200);
  assert.equal((await call("GET", "/api/me")).data.known, false);
});
