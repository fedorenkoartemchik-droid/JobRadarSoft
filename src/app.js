// The HTTP API. Platform-neutral: takes a standard Request, returns a standard Response.
// worker.js (Cloudflare) and server.js (Node) both wrap this.
import { clean, sha256Hex } from "./util.js";
import { makeSession, readSession, sessionCookie, clearCookie, sameOrigin, withSecurityHeaders } from "./security.js";
import { createAi } from "./ai.js";
import { buildProfile } from "./profile.js";
import { newSearch, stepSearch, publicSearch } from "./pipeline.js";
import { CREDITS } from "./sources/index.js";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const fail = (status, code, message) => json({ error: { code, message } }, status);

const MAX_BODY = 64 * 1024, MAX_FILE_BODY = 6 * 1024 * 1024; // the bigger limit is only for a CV sent as a file
async function readBody(req, MAX_BODY = 64 * 1024) {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_BODY) throw Object.assign(new Error("too large"), { status: 413 });
  if (!/^application\/json/i.test(req.headers.get("content-type") || "")) throw Object.assign(new Error("json only"), { status: 415 });
  const text = await req.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error("too large"), { status: 413 });
  try { const v = JSON.parse(text); if (!v || typeof v !== "object" || Array.isArray(v)) throw 0; return v; }
  catch { throw Object.assign(new Error("bad json"), { status: 400 }); }
}

export function createApp({ store, env = {}, fetchImpl = fetch }) {
  const cfg = {
    secret: env.SESSION_SECRET || "",
    trialMs: (Number(env.TRIAL_HOURS) || 48) * 36e5,
    maxRuns: Number(env.MAX_SEARCHES_PER_TRIAL) || 10,
    maxDaily: Number(env.MAX_SEARCHES_PER_DAY) || 300
  };
  const ai = createAi(env, fetchImpl);

  const trialOf = user => {
    const started = (user && user.trialStartedAt) || 0;
    const endsAt = started ? started + cfg.trialMs : 0;
    return { startedAt: started, endsAt, over: !!started && Date.now() >= endsAt, searchesLeft: Math.max(0, cfg.maxRuns - ((user && user.searchCount) || 0)), hours: cfg.trialMs / 36e5 };
  };

  async function ipKey(req) { // hashed with the secret, so no raw IP address is ever stored
    const ip = req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
    return (await sha256Hex(cfg.secret + "|" + ip)).slice(0, 24);
  }
  const limited = async (key, max, windowSec) => (await store.hit(key, windowSec)) > max;

  return async function handle(req) {
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, ""), method = req.method;
    const secure = url.protocol === "https:";
    try {
      if (path === "/api/health") return json({ ok: true, ai: !!ai, time: new Date().toISOString() });
      if (!cfg.secret || cfg.secret.length < 16) return fail(500, "not_configured", "The server is missing SESSION_SECRET.");
      if (method !== "GET" && !sameOrigin(req)) return fail(403, "forbidden", "Cross-site requests are not allowed.");

      const ipk = await ipKey(req);
      if (await limited("all:" + ipk, 240, 60)) return fail(429, "slow_down", "Too many requests. Wait a minute and try again.");

      const userId = await readSession(cfg.secret, req.headers.get("cookie"));
      let user = userId ? await store.getUser(userId) : null;
      let setCookie = null;
      const ensureUser = async () => {
        if (user) return user;
        if (await limited("newuser:" + ipk, 20, 86400)) throw Object.assign(new Error("limit"), { status: 429 });
        const s = await makeSession(cfg.secret);
        user = { id: s.id, createdAt: Date.now(), trialStartedAt: 0, searchCount: 0, profile: null };
        await store.putUser(user); setCookie = sessionCookie(s.cookieValue, secure);
        return user;
      };
      const send = (data, status = 200) => json(data, status, setCookie ? { "set-cookie": setCookie } : {});

      /* ---- who am I ---- */
      if (path === "/api/me" && method === "GET") {
        const latest = user ? await store.latestSearchForUser(user.id) : null;
        const trial = trialOf(user);
        return send({ known: !!user, trial, profile: user ? user.profile : null, ai: !!ai, credits: CREDITS.filter(c => c.url),
          waitlist: user ? await store.onWaitlist(user.id) : "", search: latest ? publicSearch(latest, { locked: trial.over }) : null });
      }

      /* ---- erase everything about me ---- */
      if (path === "/api/me" && method === "DELETE") {
        if (user) await store.deleteUser(user.id);
        return json({ ok: true }, 200, { "set-cookie": clearCookie(secure) });
      }

      /* ---- CV -> profile ---- */
      if (path === "/api/profile" && method === "POST") {
        const body = await readBody(req, MAX_FILE_BODY);
        const cv = String(body.cvText || "").replace(/\u0000/g, "").slice(0, 30000);
        // A scanned PDF or a photo of a CV has no text to extract, so the file itself goes to Claude to read.
        let file = null;
        if (body.file && typeof body.file === "object") {
          const type = String(body.file.type || ""), data = String(body.file.data || "");
          const magic = { "application/pdf": "JVBERi0", "image/png": "iVBORw0KGgo", "image/jpeg": "/9j/" }[type];
          if (!magic || !data.startsWith(magic) || data.length > 5.6e6 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return fail(400, "bad_file", "That file can't be read. Use a PDF, a Word document, or a PNG or JPG picture of your CV, up to 4 MB.");
          if (!ai) return fail(400, "bad_file", "This file has no text in it (it looks like a scan). Paste your CV text instead.");
          file = { type, data };
        }
        if (!file && cv.trim().length < 300) return fail(400, "cv_too_short", "Add your CV first: upload a file or paste at least a few paragraphs.");
        await ensureUser();
        if (trialOf(user).over) return fail(402, "trial_over", "Your free trial has ended.");
        if (await limited("profile:" + user.id, 8, 3600) || await limited("profile-ip:" + ipk, 20, 3600)) return fail(429, "slow_down", "You've read a CV several times in a row. Try again in an hour.");
        const out = await buildProfile(cv, ai, file); // the CV is used here and not stored
        if (!out) return fail(422, "unreadable", "That file couldn't be read. Try a clearer copy, or paste your CV text instead.");
        user.profile = out.profile; await store.putUser(user);
        return send({ profile: out.profile, ai: out.ai });
      }

      /* ---- start a search ---- */
      if (path === "/api/search" && method === "POST") {
        const body = await readBody(req);
        const roles = (Array.isArray(body.roles) ? body.roles : []).map(r => clean(r, 80).replace(/[<>]/g, "")).filter(r => r.length >= 2).slice(0, 5);
        // New clients send how they want to work ("modes"); older ones send "where" directly.
        const modes = Array.isArray(body.modes) ? [...new Set(body.modes.filter(m => ["remote", "hybrid", "onsite"].includes(m)))] : [];
        const where = modes.length ? (modes.length === 1 && modes[0] === "remote" ? "remote" : "city") : ["remote", "city", "any"].includes(body.where) ? body.where : "";
        const level = ["any", "intern", "entry", "mid", "senior"].includes(body.level) ? body.level : "any";
        const city = clean(body.city, 60).replace(/[<>]/g, "");
        if (roles.length < 3) return fail(400, "need_roles", "Pick at least three roles.");
        if (!where) return fail(400, "need_where", "Choose where you want to work.");
        if (where === "city" && city.length < 2) return fail(400, "need_city", "Tell us where you want to work, for example: Barcelona, Spain.");
        await ensureUser();
        if (!user.profile) return fail(400, "need_profile", "Add your CV first.");
        const trial = trialOf(user);
        if (trial.over) return fail(402, "trial_over", "Your free trial has ended.");
        if (trial.searchesLeft <= 0) return fail(402, "no_searches_left", `You've used all ${cfg.maxRuns} searches in your free trial.`);
        if (await limited("search-ip:" + ipk, 10, 86400)) return fail(429, "slow_down", "Too many searches from this network today. Try again tomorrow.");
        if ((await store.countSearchesSince(Date.now() - 864e5)) >= cfg.maxDaily) return fail(503, "busy", "Job Radar is at capacity today. Please come back tomorrow.");
        if (Math.random() < 0.05) await store.purge(Date.now() - 30 * 864e5); // searches are kept for 30 days at most
        const search = newSearch(user.id, { roles, where, modes, city, level }, env);
        if (!search.tasks.length) return fail(400, "no_sources", "No job source covers that search yet. Try \"Remote\" or \"Anywhere\".");
        user.searchCount = (user.searchCount || 0) + 1;
        if (!user.trialStartedAt) user.trialStartedAt = Date.now(); // the trial clock starts with the first search
        await store.putUser(user); await store.putSearch(search);
        return send({ search: publicSearch(search), trial: trialOf(user) });
      }

      /* ---- one search: read, or advance one step ---- */
      const m = path.match(/^\/api\/search\/(s_[0-9a-f]{24})(\/step)?$/);
      if (m && (method === "GET" || (method === "POST" && m[2]))) {
        if (!user) return fail(401, "no_session", "Start a search first.");
        let search = await store.getSearch(m[1]);
        if (!search || search.userId !== user.id) return fail(404, "not_found", "That search doesn't exist."); // never reveal other people's searches
        const trial = trialOf(user);
        if (method === "POST" && search.status === "running") {
          if (!(await store.acquire("lock:" + search.id, 40))) return send({ search: publicSearch(search, { locked: trial.over }), busy: true });
          try {
            search = await store.getSearch(m[1]); // re-read inside the lock
            if (search.status === "running") {
              try { search = await stepSearch(search, { fetchImpl, ai, env, profile: user.profile }); }
              catch { search.status = "error"; search.message = "The search stopped unexpectedly. Please start it again."; }
              await store.putSearch(search);
            }
          } finally { await store.release("lock:" + search.id); }
        }
        return send({ search: publicSearch(search, { locked: trial.over }), trial });
      }

      /* ---- waitlist ---- */
      if (path === "/api/waitlist" && method === "POST") {
        const body = await readBody(req);
        const email = clean(body.email, 120).toLowerCase();
        if (!/^[^@\s<>]+@[^@\s<>]+\.[a-z]{2,}$/i.test(email)) return fail(400, "bad_email", "That email doesn't look right.");
        await ensureUser();
        if (await limited("waitlist:" + ipk, 5, 86400)) return fail(429, "slow_down", "Too many sign-ups from this network today.");
        await store.addWaitlist(email, user.id);
        return send({ ok: true, email });
      }

      return fail(404, "not_found", "No such endpoint.");
    } catch (e) {
      const status = e && e.status;
      if (status === 413) return fail(413, "too_large", "That request is too large.");
      if (status === 415 || status === 400) return fail(status, "bad_request", "The request could not be read.");
      if (status === 429) return fail(429, "slow_down", "Too many requests. Try again later.");
      console.error("api error", e && e.message); // message only: never log request bodies
      return fail(500, "server_error", "Something went wrong on our side. Please try again.");
    }
  };
}

export const handleApi = (app, req) => app(req).then(res => withSecurityHeaders(res, {}, req.url.startsWith("https:")));
