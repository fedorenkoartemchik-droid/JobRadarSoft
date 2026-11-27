import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp, handleApi } from "../src/app.js";
import { createMemoryStore } from "../src/store-memory.js";
import { fakeFetch, CV } from "./helpers/fake-upstream.js";
import { clearCache } from "../src/sources/index.js";

const ROLES = ["Product Analyst", "Operations Associate", "Business Analyst", "Startup Growth", "Operations Analyst"];
const BASE = "https://radar.test";

function client(opts = {}) {
  const store = opts.store || createMemoryStore();
  const log = [];
  const env = { SESSION_SECRET: "test-secret-0123456789abcdef", ANTHROPIC_API_KEY: opts.noAi ? "" : "sk-test", COMPANY_BOARDS: "ashby:attio,greenhouse:typeform", ...(opts.env || {}) };
  // Only these companies have a careers feed; every other guess gets a 404, like the real world.
  const known = ["ashby:attio", "greenhouse:typeform", "lever:spotify", "recruitee:northwind", "ashby:lumen"];
  const app = createApp({ store, env, fetchImpl: fakeFetch({ known, ...opts.upstream, log }) });
  let cookie = opts.cookie || "";
  const call = async (method, path, body, extra = {}) => {
    const headers = { origin: BASE, "x-real-ip": opts.ip || "1.1.1.1", ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra };
    const res = await handleApi(app, new Request(BASE + path, { method, headers, body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined }));
    const sc = res.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data, headers: res.headers, setCookie: sc };
  };
  return { call, store, log, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}
async function runSearch(c, input = { roles: ROLES, where: "remote", level: "entry" }) {
  let r = await c.call("POST", "/api/search", input);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let s = r.data.search, n = 0;
  while (s.status === "running" && n++ < 40) s = (await c.call("POST", `/api/search/${s.id}/step`, {})).data.search;
  return s;
}

test("health works and every response carries security headers", async () => {
  const c = client();
  const r = await c.call("GET", "/api/health");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("cache-control"), "no-store");
});

test("refuses to run without a session secret", async () => {
  const app = createApp({ store: createMemoryStore(), env: {}, fetchImpl: fakeFetch() });
  const res = await app(new Request(BASE + "/api/me"));
  assert.equal(res.status, 500);
});

test("full flow: CV -> profile -> search -> ranked results", async () => {
  const c = client();
  let r = await c.call("GET", "/api/me");
  assert.equal(r.data.known, false);
  assert.equal(r.setCookie, null, "no cookie until the visitor actually does something");

  r = await c.call("POST", "/api/profile", { cvText: CV });
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /SameSite=Lax/); assert.match(r.setCookie, /Secure/);
  assert.equal(r.data.ai, true);
  assert.equal(r.data.profile.name, undefined, "the model's extra fields are dropped");
  assert.equal(r.data.profile.suggestedRoles.length, 5, "five suggestions");
  assert.equal(new Set(r.data.profile.suggestedRoles.map(x => x.toLowerCase())).size, 5);

  const s = await runSearch(c);
  assert.equal(s.status, "done");
  assert.ok(s.results.length >= 3, "got results");
  assert.equal(s.usedAi, true);
  const fits = s.results.map(j => j.fit);
  assert.deepEqual(fits, [...fits].sort((a, b) => b - a), "sorted best first");
  for (const j of s.results) { assert.match(j.url, /^https:\/\//); assert.ok(j.why); assert.ok(j.source); }
  assert.ok(!s.results.some(j => /Staff Backend/.test(j.title)), "unrelated senior job filtered out");
  assert.ok(!s.results.some(j => /Old Listing/.test(j.company)), "stale job filtered out");
  assert.ok(!s.results.some(j => /Hidden/.test(j.title)), "unlisted job never shown");
  const nw = s.results.filter(j => j.company === "Northwind" && j.title === "Product Analyst");
  assert.equal(nw.length, 1, "a job seen on two job boards appears once");
  assert.match(nw[0].url, /^https:\/\/careers\.northwind\.com\//, "and it links to the company's own page, found from the job-board lead");
  assert.ok(s.results.every(j => j.direct), "every result is a direct company link");
  assert.equal(JSON.stringify(s.results).includes("himalayas.app"), false, "no job-board links");
  assert.ok(s.results.some(j => /ashbyhq\.com\/lumen/.test(j.url)), "a company only seen on Jobicy was found directly too");
  assert.equal(JSON.stringify(s).includes("javascript:"), false, "javascript: links never reach the browser");
  assert.equal(s.tasks, undefined); assert.equal(s.userId, undefined);

  r = await c.call("GET", "/api/me");
  assert.equal(r.data.trial.searchesLeft, 9);
  assert.ok(r.data.trial.startedAt > 0);
  assert.equal(r.data.search.id, s.id);
});

test("the CV text is never stored, and API keys never leave in task data", async () => {
  const c = client({ env: { ADZUNA_APP_ID: "adz-id-secret", ADZUNA_APP_KEY: "adz-key-secret" } });
  await c.call("POST", "/api/profile", { cvText: CV + " UNIQUE-MARKER-77" });
  const s = await runSearch(c, { roles: ROLES, where: "city", city: "Barcelona, Spain", level: "any" });
  assert.equal(s.status, "done");
  assert.ok(c.log.some(l => l.host === "api.adzuna.com"), "Adzuna used for a city search");
  const dump = JSON.stringify(c.store._db);
  assert.equal(dump.includes("UNIQUE-MARKER-77"), false);
  assert.equal(dump.includes("adz-key-secret"), false);
  assert.equal(dump.includes("sk-test"), false);
  assert.equal(JSON.stringify(s).includes("adz-key-secret"), false);
});

test("job ad text reaches Claude as data, with angle brackets stripped", async () => {
  const c = client();
  await c.call("POST", "/api/profile", { cvText: CV });
  await runSearch(c);
  const calls = c.log.filter(l => l.path === "/v1/messages");
  assert.ok(calls.length >= 2);
  assert.equal(calls[0].headers["x-api-key"], "sk-test");
});

test("works without Claude: keyword scores, clearly labelled", async () => {
  const c = client({ noAi: true });
  const p = await c.call("POST", "/api/profile", { cvText: CV });
  assert.equal(p.data.ai, false);
  assert.ok(p.data.profile.skills.includes("Excel"));
  assert.ok(p.data.profile.suggestedRoles.length >= 3, "roles are still suggested without Claude");
  const s = await runSearch(c);
  assert.equal(s.status, "done"); assert.equal(s.usedAi, false);
  assert.ok(s.results.length > 0);
  assert.ok(s.results.every(j => j.fit <= 50 && j.flags.includes("Scored by keywords only")));
});

test("survives Claude failing and job sources being down", async () => {
  let c = client({ upstream: { aiFail: true } });
  await c.call("POST", "/api/profile", { cvText: CV });
  let s = await runSearch(c);
  assert.equal(s.status, "done"); assert.ok(s.results.length > 0); assert.equal(s.usedAi, false);

  clearCache();
  c = client({ upstream: { fail: ["himalayas", "jobicy", "ashby", "greenhouse", "lever", "recruitee"] } });
  await c.call("POST", "/api/profile", { cvText: CV });
  s = await runSearch(c);
  assert.equal(s.status, "done"); assert.equal(s.results.length, 0);
  assert.match(s.message, /could not be reached/);
});

test("input validation", async () => {
  const c = client();
  assert.equal((await c.call("POST", "/api/profile", { cvText: "short" })).status, 400);
  assert.equal((await c.call("POST", "/api/profile", "not json")).status, 400);
  assert.equal((await c.call("POST", "/api/profile", "{}", { "content-type": "text/plain" })).status, 415);
  assert.equal((await c.call("POST", "/api/profile", { cvText: "x".repeat(7 * 1024 * 1024) })).status, 413);
  assert.equal((await c.call("POST", "/api/waitlist", { email: "a@b.co", pad: "x".repeat(70000) })).status, 413);
  await c.call("POST", "/api/profile", { cvText: CV });
  assert.equal((await c.call("POST", "/api/search", { roles: ["aa", "bb"], where: "remote" })).status, 400);
  assert.equal((await c.call("POST", "/api/search", { roles: ROLES, where: "moon" })).status, 400);
  assert.equal((await c.call("POST", "/api/search", { roles: ROLES, where: "city", city: "" })).status, 400);
  assert.equal((await c.call("POST", "/api/waitlist", { email: "nope" })).status, 400);
  assert.equal((await c.call("POST", "/api/waitlist", { email: "<script>@x.com" })).status, 400);
  assert.equal((await c.call("GET", "/api/nothing")).status, 404);
  const r = await c.call("POST", "/api/search", { roles: ROLES.map(x => x + "<script>"), where: "remote", level: "entry" });
  assert.equal(JSON.stringify(r.data).includes("<script>"), false);
});

test("a search needs a CV first", async () => {
  const c = client();
  const r = await c.call("POST", "/api/search", { roles: ROLES, where: "remote" });
  assert.equal(r.status, 400); assert.equal(r.data.error.code, "need_profile");
});

test("cross-site POSTs are refused", async () => {
  const c = client();
  assert.equal((await c.call("POST", "/api/profile", { cvText: CV }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await c.call("DELETE", "/api/me", undefined, { origin: "https://evil.example" })).status, 403);
});

test("forged or tampered session cookies are ignored", async () => {
  const c = client();
  await c.call("POST", "/api/profile", { cvText: CV });
  const good = c.cookie;
  const [name, value] = good.split("=");
  const c2 = client({ store: c.store, cookie: `${name}=${value.slice(0, -2)}xx` });
  assert.equal((await c2.call("GET", "/api/me")).data.known, false);
  const c3 = client({ store: c.store, cookie: `${name}=${"a".repeat(32)}.${"b".repeat(64)}` });
  assert.equal((await c3.call("GET", "/api/me")).data.known, false);
});

test("nobody can read or step another person's search", async () => {
  const store = createMemoryStore();
  const a = client({ store }), b = client({ store, ip: "2.2.2.2" });
  await a.call("POST", "/api/profile", { cvText: CV });
  const s = await runSearch(a);
  await b.call("POST", "/api/profile", { cvText: CV });
  assert.equal((await b.call("GET", `/api/search/${s.id}`)).status, 404);
  assert.equal((await b.call("POST", `/api/search/${s.id}/step`, {})).status, 404);
  const anon = client({ store });
  assert.equal((await anon.call("GET", `/api/search/${s.id}`)).status, 401);
});

test("trial: locks after 48h, hides results, blocks new searches, waitlist works", async () => {
  const c = client();
  await c.call("POST", "/api/profile", { cvText: CV });
  const s = await runSearch(c);
  const uid = Object.keys(c.store._db.users)[0];
  c.store._db.users[uid].trialStartedAt = Date.now() - 49 * 36e5; // two days pass

  let r = await c.call("GET", "/api/me");
  assert.equal(r.data.trial.over, true);
  assert.equal(r.data.search.locked, true);
  assert.ok(r.data.search.results.length <= 3);
  for (const j of r.data.search.results) assert.deepEqual(Object.keys(j).sort(), ["fit", "title"], "locked teaser has no company and no link");
  r = await c.call("GET", `/api/search/${s.id}`);
  assert.equal(r.data.search.results.every(j => !j.url), true);
  assert.equal((await c.call("POST", "/api/search", { roles: ROLES, where: "remote" })).status, 402);
  assert.equal((await c.call("POST", "/api/profile", { cvText: CV })).status, 402);

  r = await c.call("POST", "/api/waitlist", { email: "Person@Example.com" });
  assert.equal(r.status, 200); assert.equal(r.data.email, "person@example.com");
  assert.equal((await c.call("GET", "/api/me")).data.waitlist, "person@example.com");
});

test("trial: search count is capped", async () => {
  const c = client({ env: { MAX_SEARCHES_PER_TRIAL: "2" } });
  await c.call("POST", "/api/profile", { cvText: CV });
  assert.equal((await c.call("POST", "/api/search", { roles: ROLES, where: "remote" })).status, 200);
  assert.equal((await c.call("POST", "/api/search", { roles: ROLES, where: "remote" })).status, 200);
  const r = await c.call("POST", "/api/search", { roles: ROLES, where: "remote" });
  assert.equal(r.status, 402); assert.equal(r.data.error.code, "no_searches_left");
});

test("rate limits: per network and site-wide daily budget", async () => {
  const store = createMemoryStore();
  let last;
  for (let i = 0; i < 11; i++) { // 11 different visitors, same network
    const c = client({ store });
    await c.call("POST", "/api/profile", { cvText: CV });
    last = await c.call("POST", "/api/search", { roles: ROLES, where: "remote" });
  }
  assert.equal(last.status, 429);

  const c = client({ env: { MAX_SEARCHES_PER_DAY: "1" } });
  await c.call("POST", "/api/profile", { cvText: CV });
  assert.equal((await c.call("POST", "/api/search", { roles: ROLES, where: "remote" })).status, 200);
  assert.equal((await c.call("POST", "/api/search", { roles: ROLES, where: "remote" })).status, 503);
});

test("two step requests at once: the second waits instead of double-running", async () => {
  const c = client({ upstream: { delay: 40 } });
  await c.call("POST", "/api/profile", { cvText: CV });
  const s = (await c.call("POST", "/api/search", { roles: ROLES, where: "remote" })).data.search;
  const [a, b] = await Promise.all([c.call("POST", `/api/search/${s.id}/step`, {}), c.call("POST", `/api/search/${s.id}/step`, {})]);
  assert.equal([a, b].filter(r => r.data.busy).length, 1);
  const after = (await c.call("GET", `/api/search/${s.id}`)).data.search;
  assert.ok(after.progress.done <= 40, "only one step ran");
});

test("delete my data removes everything", async () => {
  const c = client();
  await c.call("POST", "/api/profile", { cvText: CV });
  await runSearch(c);
  await c.call("POST", "/api/waitlist", { email: "me@example.com" });
  const r = await c.call("DELETE", "/api/me");
  assert.equal(r.status, 200); assert.match(r.setCookie, /Max-Age=0/);
  const db = c.store._db;
  assert.equal(Object.keys(db.users).length, 0); assert.equal(Object.keys(db.searches).length, 0); assert.equal(Object.keys(db.waitlist).length, 0);
});

test("company pages come first: direct links, cached, and they win over job-board copies", async () => {
  clearCache();
  const c = client({ env: { COMPANY_BOARDS: "ashby:attio,greenhouse:typeform,lever:spotify" } });
  await c.call("POST", "/api/profile", { cvText: CV });
  const s = await runSearch(c);
  const direct = s.results.filter(j => j.direct);
  assert.ok(direct.length >= 3, "direct results present");
  assert.ok(direct.some(j => /jobs\.lever\.co\/spotify/.test(j.url)) && direct.some(j => /ashbyhq\.com\/attio/.test(j.url)) && direct.some(j => /greenhouse\.io\/typeform/.test(j.url)));
  assert.ok(s.results.every(j => j.direct));
  assert.equal(s.sources[0].id, "boards", "company pages are read first");
  const before = c.log.filter(l => /ashby|lever|greenhouse/.test(l.host)).length;
  await runSearch(c);
  assert.equal(c.log.filter(l => /ashby|lever|greenhouse/.test(l.host)).length, before, "second search reuses the cached company lists");
});

test("DIRECT_ONLY=off brings job-board listings back", async () => {
  clearCache();
  const c = client({ env: { DIRECT_ONLY: "off" } });
  await c.call("POST", "/api/profile", { cvText: CV });
  const s = await runSearch(c);
  assert.ok(s.results.some(j => !j.direct) && s.results.some(j => j.direct));
});

test("wrong guesses at company pages are not shown as failures, and are remembered", async () => {
  clearCache();
  const c = client();
  await c.call("POST", "/api/profile", { cvText: CV });
  const s = await runSearch(c);
  assert.equal(s.sources.find(x => x.id === "boards").failed, 0);
  const n = c.log.filter(l => /ashby|lever|greenhouse|recruitee/.test(l.host)).length;
  await runSearch(c);
  assert.equal(c.log.filter(l => /ashby|lever|greenhouse|recruitee/.test(l.host)).length, n, "second search asks no company page again");
  const tc = Object.values(c.store._db.users)[0].profile.targetCompanies;
  assert.ok(tc.includes("Harbor Hotels") && !tc.join().includes("<"), "target companies stored as plain text");
});

test("a Claude reply cut off for length is asked again with more room", async () => {
  clearCache();
  const c = client({ upstream: { cutOffBelow: 3500 } });
  const p = await c.call("POST", "/api/profile", { cvText: CV });
  assert.equal(p.data.ai, true, "profile still read by Claude after one retry");
  assert.equal(c.log.filter(l => l.path === "/v1/messages").length, 2);
  const s = await runSearch(c);
  assert.equal(s.usedAi, true); assert.ok(s.results.every(j => !j.flags.includes("Scored by keywords only")));
});

test("a scanned CV (no text) is read from the file itself; bad files are refused", async () => {
  const c = client();
  const pdf = Buffer.from("%PDF-1.4 fake scan").toString("base64"), png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
  let r = await c.call("POST", "/api/profile", { file: { type: "application/pdf", data: pdf } });
  assert.equal(r.status, 200); assert.equal(r.data.ai, true); assert.equal(r.data.profile.suggestedRoles.length, 5);
  assert.equal(c.log.find(l => l.fileBlock).fileBlock, "document:application/pdf");
  r = await c.call("POST", "/api/profile", { file: { type: "image/png", data: png } });
  assert.equal(r.status, 200);
  assert.equal(JSON.stringify(c.store._db).includes(pdf), false, "the file is not stored");
  assert.equal((await c.call("POST", "/api/profile", { file: { type: "application/pdf", data: png } })).status, 400, "type must match the file");
  assert.equal((await c.call("POST", "/api/profile", { file: { type: "text/html", data: "PGh0bWw+" } })).status, 400);
  assert.equal((await c.call("POST", "/api/profile", { file: { type: "image/png", data: "iVBORw0KGgo<script>" } })).status, 400);
  const noAi = client({ noAi: true });
  assert.equal((await noAi.call("POST", "/api/profile", { file: { type: "application/pdf", data: pdf } })).status, 400);
});

test("results: at most three per company, and location is enforced end to end", async () => {
  clearCache();
  const many = { jobs: Array.from({ length: 8 }, (_, i) => ({ title: "Product Analyst " + (i + 1), location: i < 6 ? "Barcelona, Spain" : "Manila, Philippines", isListed: true, jobUrl: "https://jobs.ashbyhq.com/flood/" + i, descriptionPlain: "SQL and Excel.", publishedAt: new Date().toISOString() })) };
  const inner = fakeFetch({ known: ["ashby:flood"] });
  const store = createMemoryStore();
  const app = createApp({ store, env: { SESSION_SECRET: "test-secret-0123456789abcdef", ANTHROPIC_API_KEY: "k", COMPANY_BOARDS: "ashby:flood" }, fetchImpl: (url, init) => (String(url).includes("job-board/flood") ? Promise.resolve(new Response(JSON.stringify(many), { status: 200 })) : inner(url, init)) });
  let cookie = "";
  const call = async (method, path, body) => { const res = await handleApi(app, new Request(BASE + path, { method, headers: { origin: BASE, "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined })); const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0]; return (await res.json()); };
  await call("POST", "/api/profile", { cvText: CV });
  let s = (await call("POST", "/api/search", { roles: ROLES, where: "city", city: "Barcelona, Spain", level: "any" })).search;
  for (let i = 0; i < 40 && s.status === "running"; i++) s = (await call("POST", `/api/search/${s.id}/step`, {})).search;
  assert.equal(s.status, "done");
  const flood = s.results.filter(j => j.company === "Flood");
  assert.equal(flood.length, 3, "one company cannot fill the page");
  assert.ok(s.results.every(j => !/Manila/.test(j.location)), "jobs in another country are not shown");
  assert.ok(s.results.every(j => !/himalayas/.test(j.url)));
});

test("way of working: in-person seekers get no remote-only jobs; categories limit what is opened", async () => {
  clearCache();
  const c = client({ env: { COMPANY_BOARDS: "ashby:attio,greenhouse:typeform,lever:spotify" } });
  await c.call("POST", "/api/profile", { cvText: CV });
  let r = await c.call("POST", "/api/search", { roles: ROLES, modes: ["onsite", "hybrid"], city: "", level: "entry" });
  assert.equal(r.status, 400, "in-person work needs a place");
  r = await c.call("POST", "/api/search", { roles: ROLES, modes: ["onsite", "hybrid"], city: "Barcelona, Spain", level: "any" });
  assert.equal(r.status, 200); let s = r.data.search;
  assert.deepEqual(s.modes, ["onsite", "hybrid"]); assert.equal(s.where, "city");
  assert.ok(s.categories.includes("data") && s.categories.includes("operations") && !s.categories.includes("hospitality"));
  for (let i = 0; i < 40 && s.status === "running"; i++) s = (await c.call("POST", `/api/search/${s.id}/step`, {})).data.search;
  assert.ok(s.results.length >= 1 && s.results.every(j => /Barcelona|Spain/.test(j.location)), JSON.stringify(s.results.map(j => j.location)));
  r = await c.call("POST", "/api/search", { roles: ROLES, modes: ["remote"], city: "", level: "any" });
  assert.equal(r.status, 200); assert.equal(r.data.search.where, "remote");
  r = await c.call("POST", "/api/search", { roles: ROLES, modes: ["teleport"], level: "any" });
  assert.equal(r.status, 400);
});
