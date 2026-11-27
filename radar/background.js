importScripts("shared.js");

const MAX_JOBS = 600;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let running = false;

async function getJobs() { return (await chrome.storage.local.get("jobs")).jobs || {}; }

// Merge freshly scanned jobs into storage. Returns how many were new.
let writeChain = Promise.resolve();
function addJobs(list) {
  const run = async () => {
    const jobs = await getJobs(); let added = 0;
    for (const j of list) {
      if (!j || !j.id || !j.url) continue;
      const old = jobs[j.id];
      if (old) { if (j.desc && !old.desc) { old.desc = j.desc; } if (j.fit > old.fit) Object.assign(old, { fit: j.fit, pros: j.pros, flags: j.flags }); continue; }
      jobs[j.id] = { ...j, foundAt: Date.now(), synced: false }; added++;
    }
    const maxAge = (await JR.getSettings()).maxAgeDays || 30;
    for (const id of Object.keys(jobs)) { const a = JR.ageDays(jobs[id].posted); if (a != null && a > maxAge) delete jobs[id]; }
    const ids = Object.keys(jobs);
    if (ids.length > MAX_JOBS) ids.sort((a, b) => jobs[a].foundAt - jobs[b].foundAt).slice(0, ids.length - MAX_JOBS).forEach(id => delete jobs[id]);
    await chrome.storage.local.set({ jobs });
    await badge(jobs);
    return added;
  };
  writeChain = writeChain.then(run, run);
  return writeChain;
}

function markSynced(ids) {
  const run = async () => {
    const jobs = await getJobs();
    (ids || []).forEach(id => { if (jobs[id]) jobs[id].synced = true; });
    await chrome.storage.local.set({ jobs }); await badge(jobs);
  };
  writeChain = writeChain.then(run, run);
  return writeChain;
}

async function badge(jobs) {
  const s = await JR.getSettings();
  const n = Object.values(jobs).filter(j => !j.synced && j.fit >= s.minScore).length;
  await chrome.action.setBadgeBackgroundColor({ color: "#2f5bff" });
  await chrome.action.setBadgeText({ text: n ? String(n) : "" });
}

/* ---------- Background search: pages are fetched silently, no tab is ever opened ---------- */
async function getText(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try { const r = await fetch(url, { credentials: "include", redirect: "follow", signal: ctl.signal }); return r.ok ? await r.text() : null; }
  catch (e) { return null; } finally { clearTimeout(t); }
}
async function ensureReader() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["DOM_PARSER"], justification: "Read job listings out of fetched pages" });
}
const askReader = msg => chrome.runtime.sendMessage({ target: "offscreen", ...msg }).catch(() => ({}));

// Ashby careers pages are empty until scripts run, so use Ashby's public job-board feed instead.
function ashbyJobs(data, company) {
  return ((data && data.jobs) || []).filter(j => j && j.isListed !== false && j.title && j.jobUrl).map(j => ({
    title: JR.clean(j.title, 160), company,
    location: (j.isRemote && !JR.REMOTE.test(j.location || "") ? "Remote · " : "") + [j.location].concat(j.secondaryLocations ? j.secondaryLocations.map(x => x && x.location) : []).filter(Boolean).slice(0, 3).join(" / "),
    remote: !!j.isRemote, url: j.jobUrl, desc: JR.clean(j.descriptionPlain, 6000), posted: JR.clean(j.publishedAt, 10)
  }));
}

async function readSource(q, s, known) {
  const u = new URL(q.url); const host = u.hostname.replace(/^www\./, "");
  let raw;
  const org = u.hostname === "jobs.ashbyhq.com" && u.pathname.split("/").filter(Boolean)[0];
  if (org) {
    const t = await getText("https://api.ashbyhq.com/posting-api/job-board/" + encodeURIComponent(org));
    if (!t) return { read: false, scanned: 0, good: [] };
    try { raw = ashbyJobs(JSON.parse(t), q.name || org); } catch (e) { return { read: false, scanned: 0, good: [] }; }
  } else {
    const html = await getText(q.url);
    if (!html) return { read: false, scanned: 0, good: [] };
    raw = (await askReader({ type: "PARSE_LIST", html, url: q.url })).jobs || [];
  }
  const seen = new Map();
  for (const r of raw) {
    const url = JR.canonUrl(r.url, q.url), title = JR.clean(r.title, 160);
    if (!url || !title) continue;
    const id = "ext-" + JR.hash(url);
    if (seen.has(id) && !r.desc) continue;
    const job = { id, title, company: JR.clean(r.company, 100) || host, location: JR.clean(r.location, 100), context: JR.clean(r.context, 240), url, desc: r.desc || "", remote: r.remote, posted: r.posted || "", deadline: r.deadline || "", site: host };
    Object.assign(job, JR.score(job, s)); delete job.context;
    seen.set(id, job);
  }
  // Read the full ad for anything close to the bar (the ad text decides startup, area and work-permit rules),
  // politely: one at a time, 14 per source at most. Then score again and keep what passes.
  const near = [...seen.values()].filter(j => j.fit >= s.minScore - 20 && !j.blocked && !j.old && !j.tooSenior).sort((a, b) => b.fit - a.fit);
  let n = 0;
  for (const j of near) {
    if (j.desc || known[j.id] || n >= 14) continue;
    let h = ""; try { h = new URL(j.url).hostname; } catch (e) {}
    if (h.endsWith("linkedin.com")) continue;
    n++; await sleep(1200);
    const html = await getText(j.url);
    if (html) { j.desc = (await askReader({ type: "PARSE_AD", html })).desc || ""; if (j.desc) Object.assign(j, JR.score(j, s)); }
  }
  const good = near.filter(j => j.fit >= s.minScore).sort((a, b) => b.fit - a.fit);
  for (const j of seen.values()) traceJob(j);
  return { read: true, scanned: seen.size, good };
}

// Only used by the Terminal run: a record of every job seen, so the rules can be checked and Claude can judge the survivors.
function traceJob(j) {
  if (self.__trace) self.__trace.push({ title: j.title, company: j.company, location: j.location, fit: j.fit, pros: j.pros, flags: j.flags, site: j.site, url: j.url, posted: j.posted, hard: !!(j.blocked || j.old || j.tooSenior), desc: (j.desc || "").slice(0, 3500) });
}

/* ---------- Company careers feeds: plain data from each company's hiring system ---------- */
const FEED_URL = {
  ashby: slug => "https://api.ashbyhq.com/posting-api/job-board/" + encodeURIComponent(slug),
  greenhouse: slug => "https://boards-api.greenhouse.io/v1/boards/" + encodeURIComponent(slug) + "/jobs",
  lever: slug => "https://api.lever.co/v0/postings/" + encodeURIComponent(slug) + "?mode=json"
};
const HOST = { ashby: "jobs.ashbyhq.com", greenhouse: "greenhouse.io", lever: "jobs.lever.co" };
const nice = slug => slug.replace(/[-_]+/g, " ").replace(/(^|\s)\S/g, m => m.toUpperCase());
async function getFeed(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
  try { const r = await fetch(url, { credentials: "omit", signal: ctl.signal }); return r.ok ? await r.json() : null; }
  catch (e) { return null; } finally { clearTimeout(t); }
}
function feedJobs(kind, slug, data) {
  if (kind === "ashby") return ashbyJobs(data, nice(slug));
  if (kind === "greenhouse") return ((data && data.jobs) || []).filter(j => j && j.title && j.absolute_url).map(j => ({
    title: JR.clean(j.title, 160), company: JR.clean(j.company_name, 100) || nice(slug), location: JR.clean(j.location && j.location.name, 100),
    url: j.absolute_url, desc: "", posted: JR.clean(j.first_published || j.updated_at, 10), gh: j.id
  }));
  if (kind === "lever") return (Array.isArray(data) ? data : []).filter(j => j && j.text && j.hostedUrl).map(j => {
    const c = j.categories || {}, loc = JR.clean([].concat(c.allLocations || c.location || []).filter(Boolean).slice(0, 3).join(" / "), 100);
    return { title: JR.clean(j.text, 160), company: nice(slug), location: (j.workplaceType === "remote" && !JR.REMOTE.test(loc) ? "Remote · " : "") + loc,
      remote: j.workplaceType === "remote" ? true : undefined, url: j.hostedUrl, desc: JR.clean(j.descriptionPlain, 6000),
      posted: typeof j.createdAt === "number" ? new Date(j.createdAt).toISOString().slice(0, 10) : "" };
  });
  return [];
}
// Reads one company's feed and keeps its best matches (three per company at most).
async function readFeed(entry, s) {
  const i = entry.indexOf(":"), kind = entry.slice(0, i), slug = entry.slice(i + 1);
  if (!FEED_URL[kind]) return { read: false, scanned: 0, good: [] };
  const data = await getFeed(FEED_URL[kind](slug));
  if (!data) return { read: false, scanned: 0, good: [] };
  let raw = []; try { raw = feedJobs(kind, slug, data); } catch (e) { return { read: false, scanned: 0, good: [] }; }
  const good = [];
  for (const r of raw) {
    const url = JR.canonUrl(r.url); if (!url) continue;
    const job = { id: "ext-" + JR.hash(url), title: r.title, company: r.company, location: r.location, url, desc: r.desc || "", remote: r.remote, posted: r.posted || "", deadline: "", site: HOST[kind], gh: r.gh };
    Object.assign(job, JR.score(job, s)); traceJob(job);
    // A feed holds every job at the company: only titles that say intern, graduate, junior and so on go further.
    if (entryLevel(job, s) && !job.blocked && !job.old) good.push(job);
  }
  good.sort((a, b) => b.fit - a.fit); good.length = Math.min(good.length, 6);
  for (const j of good) { // Greenhouse sends the ad text separately: fetch it and score again with it
    if (kind === "greenhouse" && j.gh) {
      const d = await getFeed("https://boards-api.greenhouse.io/v1/boards/" + encodeURIComponent(slug) + "/jobs/" + encodeURIComponent(j.gh));
      if (d && d.content) { j.desc = JR.textOf(d.content, 6000); Object.assign(j, JR.score(j, s)); }
    }
    delete j.gh;
  }
  const keep = good.filter(j => j.fit >= s.minScore).sort((a, b) => b.fit - a.fit).slice(0, 3);
  return { read: true, scanned: raw.length, good: keep };
}
// From the company feeds only roles whose TITLE says intern, graduate, junior and so on are kept.
// (A level word somewhere in the ad text is not enough: "projects graduate to larger instances" fooled it.)
const entryLevel = (j, s) => JR.hits(j.title.toLowerCase(), s.level).length > 0;
async function runFeeds(s, result) {
  const feeds = JR.FEEDS, sum = { name: "", url: "", scanned: 0, added: 0, read: true }; let ok = 0, done = 0;
  for (let i = 0; i < feeds.length; i += 6) {
    await chrome.storage.local.set({ runState: { running: true, now: `company feeds ${Math.min(i + 6, feeds.length)} of ${feeds.length}` } });
    const rs = await Promise.all(feeds.slice(i, i + 6).map(f => readFeed(f, s).catch(() => ({ read: false, scanned: 0, good: [] }))));
    for (const r of rs) { done++; if (r.read) ok++; sum.scanned += r.scanned; if (r.good.length) sum.added += await addJobs(r.good); }
    await sleep(300);
  }
  sum.name = `Company careers feeds (${ok} of ${done} read)`;
  result.sites.push(sum); result.added += sum.added;
}

/* ---------- Remote-job boards with open data feeds. Each listing says who may apply, which the rules check. ---------- */
const BOARD_SEARCHES = ["founders associate intern", "chief of staff intern", "strategy intern", "operations intern", "business analyst intern", "venture intern", "investment intern", "research intern", "product intern", "growth intern", "ai automation intern", "finance intern", "partnerships intern", "startup internship", "internship europe", "working student", "graduate analyst", "junior strategy", "junior operations", "founder associate", "trainee", "fellowship"];
const day = t => { const n = typeof t === "number" ? t * (t < 1e12 ? 1000 : 1) : Date.parse(t); return isNaN(n) ? "" : new Date(n).toISOString().slice(0, 10); };
const places = x => (Array.isArray(x) ? x : String(x || "").split(/[,;\/|]|\s+or\s+|\s+and\s+/)).map(v => JR.clean(v, 40)).filter(Boolean);
const whereLine = only => only.length ? "Remote: " + only.slice(0, 5).join(", ") + (only.length > 5 ? " +" + (only.length - 5) : "") : "Remote: worldwide";
const BOARDS = [
  { name: "Himalayas", site: "himalayas.app", urls: () => BOARD_SEARCHES.map(q => "https://himalayas.app/jobs/api/search?sort=recent&q=" + encodeURIComponent(q)), wait: 900,
    map: d => ((d && d.jobs) || []).map(j => { const only = places(j.locationRestrictions); return { title: j.title, company: j.companyName, only, location: whereLine(only), url: j.applicationLink || j.guid, desc: JR.textOf((j.excerpt || "") + " " + (j.description || ""), 6000), posted: day(j.pubDate) }; }) },
  { name: "Remotive", site: "remotive.com", urls: () => ["intern", "internship", "junior", "graduate", "founder associate", "chief of staff"].map(q => "https://remotive.com/api/remote-jobs?search=" + encodeURIComponent(q)), wait: 1500,
    map: d => ((d && d.jobs) || []).map(j => { const only = places(j.candidate_required_location); return { title: j.title, company: j.company_name, only, location: whereLine(only), url: j.url, desc: JR.textOf(j.description, 6000), posted: day(j.publication_date) }; }) },
  { name: "Jobicy", site: "jobicy.com", urls: () => ["https://jobicy.com/api/v2/remote-jobs?count=50&tag=intern"], wait: 1500, // refuses several requests in a row
    map: d => ((d && d.jobs) || []).map(j => { const only = places(j.jobGeo); return { title: j.jobTitle, company: j.companyName, only, location: whereLine(only), url: j.url, desc: JR.textOf((j.jobExcerpt || "") + " " + (j.jobDescription || ""), 6000), posted: day(j.pubDate) }; }) },
  { name: "Arbeitnow", site: "arbeitnow.com", urls: () => [1, 2, 3].map(n => "https://www.arbeitnow.com/api/job-board-api?page=" + n), wait: 1200, // European startups, many in Germany
    map: d => ((d && d.data) || []).map(j => ({ title: j.title, company: j.company_name, location: (j.remote ? "Remote · " : "") + JR.clean(j.location, 80), remote: j.remote ? true : undefined, url: j.url, desc: JR.textOf(j.description, 6000), posted: day(j.created_at) })) },
  { name: "Remote OK", site: "remoteok.com", urls: () => ["https://remoteok.com/api?tags=intern", "https://remoteok.com/api?tags=junior"], wait: 1500,
    map: d => (Array.isArray(d) ? d : []).filter(j => j && j.position).map(j => { const only = places(j.location); return { title: j.position, company: j.company, only, location: whereLine(only), url: j.url || (j.slug ? "https://remoteok.com/remote-jobs/" + j.slug : ""), desc: JR.textOf(j.description, 6000), posted: day(j.date || j.epoch) }; }) }
];
async function runBoards(s, result) {
  for (const B of BOARDS) {
    const sum = { name: "", url: "https://" + B.site, scanned: 0, added: 0, read: true }, seen = new Map(), perCo = {}; let ok = 0; const urls = B.urls();
    for (const u of urls) {
      await chrome.storage.local.set({ runState: { running: true, now: B.name + " " + (urls.indexOf(u) + 1) + " of " + urls.length } });
      const data = await getFeed(u); let rows = [];
      try { rows = data ? B.map(data) : []; if (data) ok++; } catch (e) { rows = []; }
      for (const r of rows) {
        if (!r || !r.title || !r.url) continue;
        const url = JR.canonUrl(r.url); if (!url) continue;
        const id = "ext-" + JR.hash(url); if (seen.has(id)) continue;
        const job = { id, ...r, title: JR.clean(r.title, 160), company: JR.clean(r.company, 100), remote: r.remote === undefined && r.only ? true : r.remote, url, deadline: "", site: B.site };
        Object.assign(job, JR.score(job, s)); seen.set(id, job);
        traceJob(job);
      }
      await sleep(B.wait);
    }
    sum.scanned = seen.size;
    const good = [...seen.values()].filter(j => j.fit >= s.minScore).sort((a, b) => b.fit - a.fit).filter(j => { const k = j.company.toLowerCase(); perCo[k] = (perCo[k] || 0) + 1; return perCo[k] <= 2; });
    for (const j of good) delete j.only;
    if (good.length) sum.added = await addJobs(good);
    sum.name = `${B.name} (${ok} of ${urls.length} requests read)`; sum.read = ok > 0;
    result.sites.push(sum); result.added += sum.added;
  }
}

async function runSearches(trigger) {
  if (running) return { busy: true };
  running = true;
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  const s = await JR.getSettings();
  const result = { startedAt: Date.now(), trigger, sites: [], added: 0, skipped: [] };
  try {
    await ensureReader();
    for (const q of s.searches || []) {
      let host = ""; try { host = new URL(q.url).hostname; } catch (e) { continue; }
      // LinkedIn does not allow automated reading, so it is only read when Artem browses it himself.
      if (host.endsWith("linkedin.com")) { result.skipped.push(q.name || host); continue; }
      await chrome.storage.local.set({ runState: { running: true, now: q.name || host } });
      let r = { read: false, scanned: 0, good: [] };
      try { r = await readSource(q, s, await getJobs()); } catch (e) {}
      const added = r.good.length ? await addJobs(r.good) : 0;
      result.sites.push({ name: q.name || host, url: q.url, scanned: r.scanned, added, read: r.read });
      result.added += added;
      await sleep(1500);
    }
    if (s.himalayasOn !== false) await runBoards(s, result);
    if (s.feedsOn !== false) await runFeeds(s, result);
  } finally {
    clearInterval(keepAlive);
    running = false;
    result.finishedAt = Date.now();
    await chrome.storage.local.set({ lastRun: result, runState: { running: false } });
    try { await chrome.offscreen.closeDocument(); } catch (e) {}
  }
  return result;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.target === "offscreen") return false;
  (async () => {
    if (msg.type === "FOUND") {
      const added = await addJobs(msg.jobs || []);
      reply({ added });
    } else if (msg.type === "DROP") { // a job that looked fine in a list turned out, once its ad was read, to be one he cannot take
      const { jobs = {} } = await chrome.storage.local.get("jobs"); let n = 0;
      for (const id of (msg.ids || []).slice(0, 100)) if (jobs[id] && !jobs[id].synced) { delete jobs[id]; n++; }
      if (n) { await chrome.storage.local.set({ jobs }); await badge(jobs); }
      reply({ dropped: n });
    } else if (msg.type === "AM_I_RUNNER") {
      reply({ runner: false });
    } else if (msg.type === "UNSYNCED") {
      const s = await JR.getSettings(); const jobs = await getJobs();
      // Score again with the current rules, so jobs saved by an older version do not slip through.
      const fresh = Object.values(jobs).filter(j => !j.synced).map(j => ({ ...j, ...JR.score(j, s) }));
      reply({ jobs: fresh.filter(j => j.fit >= s.minScore).sort((a, b) => b.fit - a.fit).slice(0, 40) });
    } else if (msg.type === "SYNCED") {
      await markSynced(msg.ids); reply({ ok: true });
    } else if (msg.type === "RUN_SEARCHES") {
      runSearches("button"); reply({ started: true });
    } else if (msg.type === "OPEN_BOARD") {
      await chrome.tabs.create({ url: JR.BOARD_URL }); reply({ ok: true });
    } else if (msg.type === "SETTINGS_CHANGED") {
      await setAlarm(); await badge(await getJobs()); reply({ ok: true });
    } else reply({});
  })();
  return true;
});

async function setAlarm() {
  const s = await JR.getSettings();
  if (!s.autoRun) { await chrome.alarms.clear("daily"); return; }
  // Only create the timer if it is missing, so saving settings never restarts it or triggers a run.
  if (!(await chrome.alarms.get("daily"))) chrome.alarms.create("daily", { delayInMinutes: 2, periodInMinutes: 24 * 60 });
}
chrome.alarms.onAlarm.addListener(a => { if (a.name === "daily") runSearches("daily"); });
// First install or update: add the built-in sources once and switch the daily run on.
async function seed() {
  const s = await JR.getSettings();
  if (s.seeded === 2) return;
  const have = new Set((s.searches || []).map(q => q.url));
  s.searches = [...(s.searches || []), ...JR.SEED.filter(q => !have.has(q.url))];
  s.autoRun = true; s.seeded = 2;
  await JR.saveSettings(s);
}
chrome.runtime.onInstalled.addListener(async () => { await seed(); await setAlarm(); await badge(await getJobs()); });
chrome.runtime.onStartup.addListener(async () => { await chrome.storage.local.set({ runState: { running: false } }); await badge(await getJobs()); });
