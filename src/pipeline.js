// The search pipeline. A search advances one small step per request, so each request stays
// short (important on serverless hosts) and the page can show live progress.
//
//   collect: fetch job feeds a few at a time, de-duplicate, keyword-score every job found
//   score:   send the shortlist to Claude in small batches for the real fit score
//   done:    ranked results
import { clean, randomId, urlKey, jobSig, daysAgo } from "./util.js";
import { planTasks, runTask, parsePlace, SOURCES, GUESS_KINDS, boardTask, slugGuesses, guessesFor } from "./sources/index.js";
import { quickScore, scoreBatch, fallbackScore } from "./rank.js";
import { categoriesFor } from "./categories.js";

export const LIMITS = { tasksPerStep: 40, shortlist: 36, batch: 6, parallel: 3, perCompany: 3, enoughLocal: 12, strong: 45, results: 25, minQuick: 24, minFit: 30, maxCandidates: 600, directFirst: 45, maxAgeDays: 90, leadCompanies: 24, leadMinH: 40 };
const isDirect = c => !!(SOURCES[c.source] && SOURCES[c.source].direct);
export const directOnly = env => String((env && env.DIRECT_ONLY) || "on").toLowerCase() !== "off";

export function newSearch(userId, input, env) {
  // "city" = where the person is based. Used for "near me" and also to judge which remote jobs they can take.
  const place = input.where === "any" ? parsePlace("") : parsePlace(input.city);
  const modes = Array.isArray(input.modes) && input.modes.length ? input.modes : input.where === "remote" ? ["remote"] : ["remote", "hybrid", "onsite"];
  // cats: the job categories this search opens (worked out from the roles). null means all of them.
  const params = { roles: input.roles, where: input.where, modes, city: input.where === "any" ? "" : input.city || "", level: input.level, place, cats: categoriesFor(input.roles) };
  const tasks = planTasks(params, env).map(t => ({ ...t, done: false, found: 0, error: "" }));
  return { id: "s_" + randomId(12), userId, createdAt: Date.now(), status: "running", phase: "collect", params, tasks, candidates: [], queue: [], scored: [], results: [], seen: 0, usedAi: false, aiFailed: 0, message: "" };
}

export async function stepSearch(search, { fetchImpl, ai, env, profile }) {
  if (search.status !== "running") return search;

  if (search.phase === "collect") {
    const todo = search.tasks.filter(t => !t.done).slice(0, LIMITS.tasksPerStep);
    const out = await Promise.all(todo.map(t => runTask({ ...t, cats: search.params.cats }, fetchImpl, env)));
    const urls = new Set(search.candidates.map(c => urlKey(c.url)));
    const sigs = new Map(search.candidates.map((c, i) => [jobSig(c.company, c.title), i])); // company+title -> where it sits
    todo.forEach((t, i) => {
      t.done = true; t.error = out[i].error; t.found = out[i].jobs.length;
      search.onFile = (search.onFile || 0) + (out[i].all || 0); // jobs these sources hold in total; only the right categories were opened
      for (const j of out[i].jobs) {
        search.seen++;
        const k = urlKey(j.url), sig = jobSig(j.company, j.title);
        if (!k || urls.has(k)) continue;
        // Same job already seen? Keep one copy, and if this copy is the company's own page it replaces a job-board copy.
        const at = sig ? sigs.get(sig) : undefined;
        if (at !== undefined && !(isDirect(j) && !isDirect(search.candidates[at]))) continue;
        const age = daysAgo(j.posted); if (age != null && age > LIMITS.maxAgeDays) continue;
        const q = quickScore(j, search.params, profile);
        if (q.h < LIMITS.minQuick) continue; // clearly unrelated: don't keep it
        urls.add(k);
        const cand = { ...j, far: !!q.far, desc: clean(j.desc, 1400), id: "j" + (search.nextId = (search.nextId || 0) + 1), h: q.h, hPros: q.pros, hFlags: q.flags };
        if (at !== undefined) search.candidates[at] = cand;
        else { if (sig) sigs.set(sig, search.candidates.length); search.candidates.push(cand); }
      }
    });
    if (search.candidates.length > LIMITS.maxCandidates) search.candidates = search.candidates.sort((a, b) => b.h - a.h).slice(0, LIMITS.maxCandidates);
    todo.forEach(t => { if (t.guess) t.error = ""; }); // a wrong guess at a company's page is not a failure
    if (search.tasks.every(t => t.done) && !search.expanded) {
      // Second pass. Job boards told us which companies are hiring for these roles: now look for each
      // company's own careers feed, so the link we show goes straight to the company.
      search.expanded = true;
      const have = new Set(search.tasks.filter(t => t.slug).map(t => t.kind + ":" + t.slug.toLowerCase()));
      // Employers Claude named for this person's industries come first; companies seen on job boards fill the rest.
      const names = ((profile && profile.targetCompanies) || []).concat(
        search.candidates.filter(c => !isDirect(c) && c.h >= LIMITS.leadMinH).sort((a, b) => b.h - a.h).map(c => c.company));
      const seenCo = new Set(); let companies = 0;
      for (const name of names) {
        const guesses = slugGuesses(name), key = guesses[0];
        if (!key || seenCo.has(key)) continue;
        seenCo.add(key); if (++companies > LIMITS.leadCompanies) break;
        for (const kind of GUESS_KINDS) for (const slug of guessesFor(kind, name)) {
          const t = boardTask(kind + ":" + slug);
          if (t && !have.has(kind + ":" + slug.toLowerCase())) { have.add(kind + ":" + slug.toLowerCase()); search.tasks.push({ ...t, guess: true, want: clean(name, 60), ...(kind === "smartrecruiters" ? { q: search.params.roles.slice(0, 5) } : {}), done: false, found: 0, error: "" }); }
        }
      }
      search.leads = companies;
    }
    if (search.tasks.every(t => t.done)) {
      if (directOnly(env)) search.candidates = search.candidates.filter(isDirect); // only links to the company's own page
      // Jobs that would mean moving country are shown only when there is little close to home.
      // "Little" means few close-to-home jobs that actually look like a match, not few jobs of any kind.
      if (search.candidates.filter(c => !c.far && c.h >= LIMITS.directFirst).length >= LIMITS.enoughLocal) search.candidates = search.candidates.filter(c => !c.far);
      // Direct company listings that match well go first; job-board listings (if allowed) only fill the places left.
      const direct = c => (isDirect(c) && c.h >= LIMITS.directFirst ? 1 : 0);
      search.queue = search.candidates.sort((a, b) => direct(b) - direct(a) || b.h - a.h).slice(0, LIMITS.shortlist);
      search.kept = search.candidates.length; search.candidates = [];
      search.phase = "score";
      if (!search.queue.length) finish(search);
    }
    return search;
  }

  if (search.phase === "score") {
    // Several small batches at once: each Claude call takes a few seconds, so running them side by side is what keeps a search fast.
    const batches = []; while (batches.length < LIMITS.parallel && search.queue.length) batches.push(search.queue.splice(0, LIMITS.batch));
    const canAi = ai && search.aiFailed < 3;
    const all = await Promise.all(batches.map(async batch => {
      if (!canAi) return null;
      for (let attempt = 0; attempt < 2; attempt++) { // one retry: a garbled reply is usually fine the second time
        try { const r = await scoreBatch(batch, search.params, profile, ai); search.usedAi = true; return r; } catch (e) { if (attempt === 0) continue; search.aiFailed++; console.warn("Job Radar: Claude could not score a batch, using keywords for it. Reason: " + ((e && e.message) || "unknown")); return null; }
      }
    }));
    batches.forEach((batch, b) => batch.forEach((j, i) => {
      const scores = all[b], sc = (scores && scores[i]) || fallbackScore(j);
      search.scored.push({ title: j.title, company: j.company, location: j.location, pay: j.pay, url: j.url, posted: j.posted, source: j.source, ai: !!(scores && scores[i]), ...sc });
    }));
    if (!search.queue.length) finish(search);
    return search;
  }
  return search;
}

function finish(search) {
  // Best first, and no more than three from one company, so one big employer cannot fill the page.
  const perCo = new Map();
  search.results = search.scored.filter(j => j.fit >= LIMITS.minFit).sort((a, b) => b.fit - a.fit).filter(j => {
    const k = String(j.company || "").toLowerCase().replace(/[^a-z0-9]+/g, ""), n = (perCo.get(k) || 0) + 1;
    perCo.set(k, n); return n <= LIMITS.perCompany;
  }).slice(0, LIMITS.results);
  search.scored = []; search.queue = []; search.candidates = [];
  search.phase = "done"; search.status = "done"; search.finishedAt = Date.now();
  const real = search.tasks.filter(t => !t.guess), failed = real.filter(t => t.error).length;
  if (!search.results.length) search.message = failed === real.length && failed
    ? "The job sources could not be reached just now. Please try again in a few minutes."
    : "No company on our list is advertising a close match for those roles in that location right now. Try wider job titles, another level, or \"Anywhere\".";
}

// What the browser is allowed to see. Task addresses and internal fields stay on the server.
export function publicSearch(search, { locked = false } = {}) {
  const per = LIMITS.batch * LIMITS.parallel;
  const scoreSteps = search.phase === "collect" ? Math.ceil(LIMITS.shortlist / per) : Math.ceil(Math.min(LIMITS.shortlist, search.kept || 0) / per);
  const total = Math.max(1, search.tasks.length + scoreSteps);
  const collected = search.tasks.filter(t => t.done).length;
  const scoredSteps = search.phase === "collect" ? 0 : search.phase === "done" ? total - collected : Math.ceil((search.scored || []).length / per);
  const sources = Object.keys(SOURCES).map(id => {
    const ts = search.tasks.filter(t => t.source === id);
    return ts.length ? { id, name: SOURCES[id].credit.name, found: ts.reduce((n, t) => n + t.found, 0), failed: ts.filter(t => t.error).length, tasks: ts.length, pages: id === "boards" ? ts.filter(t => t.found > 0).length : undefined } : null;
  }).filter(Boolean);
  const view = {
    id: search.id, status: search.status, phase: search.phase, createdAt: search.createdAt,
    roles: search.params.roles, where: search.params.where, modes: search.params.modes, city: search.params.city, level: search.params.level, categories: search.params.cats || [],
    progress: { done: Math.min(total, collected + scoredSteps), total, seen: search.seen, onFile: search.onFile || 0, shortlisted: search.phase === "collect" ? 0 : Math.min(search.kept || 0, LIMITS.shortlist) },
    sources, usedAi: search.usedAi, message: search.message, locked, count: search.results.length, results: []
  };
  if (search.status === "done") {
    view.results = locked
      ? search.results.slice(0, 3).map(j => ({ title: j.title, fit: j.fit })) // teaser only: no company, no link
      : search.results.map(j => ({ title: j.title, company: j.company, location: j.location, pay: j.pay, url: j.url, posted: j.posted, fit: j.fit, pros: j.pros, flags: j.flags, why: j.why, ai: j.ai, direct: !!(SOURCES[j.source] && SOURCES[j.source].direct), source: SOURCES[j.source] ? SOURCES[j.source].credit.name : "", sourceUrl: SOURCES[j.source] ? SOURCES[j.source].credit.url : "" }));
  }
  return view;
}
