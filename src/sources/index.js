// Job sources. Each one turns a search into a few HTTP requests ("tasks") against a public
// job feed and maps the answer to one common shape. A failing source never breaks a search.
//
// Response formats were checked against the live feeds on 18 Nov 2026. Run
// `npm run check:sources` to re-check them from your own machine.
import { clean, htmlToText, fetchJson, safeUrl, xmlBlocks, xmlText } from "../util.js";
import { BOARDS } from "./boards-list.js";
import { countryName } from "../geo.js";
import { categoriesOf, inCategories } from "../categories.js";

/* ---------- location helpers ---------- */
export { parsePlace } from "../geo.js";
const ADZUNA_COUNTRIES = new Set("gb us de fr es it nl be at ch pl ca au nz in sg br mx za".split(" "));

const iso = v => { const t = typeof v === "number" ? v * 1000 : Date.parse(v); return isNaN(t) ? "" : new Date(t).toISOString().slice(0, 10); };
function pay(min, max, currency, period) {
  if (!min && !max) return "";
  const f = n => (n >= 1000 ? Math.round(n / 1000) + "k" : String(Math.round(n)));
  const range = min && max && min !== max ? f(min) + "-" + f(max) : f(max || min);
  return clean([currency, range, period ? "per " + String(period).replace(/ly$/, "").replace("annual", "year") : ""].filter(Boolean).join(" "), 40);
}

/* ---------- sources ---------- */
const himalayas = {
  id: "himalayas", credit: { name: "Himalayas", url: "https://himalayas.app" },
  plan(p) {
    const level = { intern: "Entry-level", entry: "Entry-level", mid: "Mid-level", senior: "Senior" }[p.level];
    return p.roles.map(role => {
      const u = new URL("https://himalayas.app/jobs/api/search");
      u.searchParams.set("q", p.level === "intern" ? role + " intern" : role);
      u.searchParams.set("sort", "recent");
      if (level) u.searchParams.set("seniority", level);
      if (p.where === "city" && p.place.country) u.searchParams.set("country", p.place.country);
      return { source: "himalayas", url: u.href, role };
    });
  },
  map(data) {
    return (data.jobs || []).map(j => ({
      title: j.title, company: j.companyName,
      location: (Array.isArray(j.locationRestrictions) && j.locationRestrictions.length ? "Remote: " + j.locationRestrictions.slice(0, 4).join(", ") : "Remote: worldwide"),
      remote: true, url: j.applicationLink || j.guid, // their terms: always link to their page
      desc: htmlToText((j.excerpt || "") + " " + (j.description || "")), posted: iso(j.pubDate),
      pay: pay(j.minSalary, j.maxSalary, j.currency, j.salaryPeriod),
      level: clean([].concat(j.seniority || []).join(", ") + " " + (j.employmentType || ""), 60)
    }));
  }
};

const jobicy = {
  id: "jobicy", credit: { name: "Jobicy", url: "https://jobicy.com" },
  plan(p) {
    if (p.where === "city") return []; // remote-only feed
    return p.roles.slice(0, 1).map(role => { // Jobicy refuses several requests in a row, so one is all it gets
      const u = new URL("https://jobicy.com/api/v2/remote-jobs");
      u.searchParams.set("count", "30"); u.searchParams.set("tag", role);
      return { source: "jobicy", url: u.href, role };
    });
  },
  map(data) {
    return (data.jobs || []).map(j => ({
      title: j.jobTitle, company: j.companyName, location: "Remote: " + clean(j.jobGeo || "anywhere", 60), remote: true, url: j.url,
      desc: htmlToText((j.jobExcerpt || "") + " " + (j.jobDescription || "")), posted: iso(j.pubDate),
      pay: pay(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod),
      level: clean([j.jobLevel].concat(j.jobType || []).filter(Boolean).join(", "), 60)
    }));
  }
};

const themuse = {
  id: "themuse", credit: { name: "The Muse", url: "https://www.themuse.com" },
  plan(p, env) {
    if (String((env && env.THEMUSE) || "").toLowerCase() !== "on") return []; // The Muse currently refuses app requests (HTTP 403); off unless switched on
    if (p.where === "remote") return []; // mostly on-site roles
    const level = { intern: "Internship", entry: "Entry Level", mid: "Mid Level", senior: "Senior Level" }[p.level];
    if (!level && p.where !== "city") return []; // no text search here: without a filter the page is noise
    return [1, 2].map(page => {
      const u = new URL("https://www.themuse.com/api/public/jobs");
      u.searchParams.set("page", String(page));
      if (level) u.searchParams.set("level", level);
      if (p.where === "city" && p.place.city) u.searchParams.set("location", p.place.city + (p.place.country ? ", " + p.place.country : ""));
      return { source: "themuse", url: u.href, role: "" };
    });
  },
  map(data) {
    return (data.results || []).map(j => {
      const loc = (j.locations || []).map(l => l && l.name).filter(Boolean).slice(0, 3).join(" / ");
      return {
        title: j.name, company: j.company && j.company.name, location: loc, remote: /remote|flexible/i.test(loc) ? true : null,
        url: j.refs && j.refs.landing_page, desc: htmlToText(j.contents), posted: iso(j.publication_date), pay: "",
        level: clean((j.levels || []).map(l => l && l.name).filter(Boolean).join(", "), 60)
      };
    });
  }
};

const adzuna = {
  id: "adzuna", credit: { name: "Adzuna", url: "https://www.adzuna.com" },
  plan(p, env) {
    if (!env.ADZUNA_APP_ID || !env.ADZUNA_APP_KEY || p.where === "remote" || !ADZUNA_COUNTRIES.has(p.place.code)) return [];
    // The address is built at request time (see url below), so API keys are never stored with a search.
    return p.roles.map(role => ({ source: "adzuna", code: p.place.code, city: p.place.city, what: p.level === "intern" ? role + " intern" : role, role }));
  },
  url(task, env) {
    if (!/^[a-z]{2}$/.test(task.code || "")) throw new Error("bad country");
    const u = new URL(`https://api.adzuna.com/v1/api/jobs/${task.code}/search/1`);
    u.searchParams.set("app_id", env.ADZUNA_APP_ID); u.searchParams.set("app_key", env.ADZUNA_APP_KEY);
    u.searchParams.set("what", task.what);
    if (task.city) u.searchParams.set("where", task.city);
    u.searchParams.set("results_per_page", "20"); u.searchParams.set("content-type", "application/json");
    return u.href;
  },
  map(data) {
    return (data.results || []).map(j => ({
      title: htmlToText(j.title, 160), company: j.company && j.company.display_name, location: j.location && j.location.display_name, remote: null,
      url: j.redirect_url, desc: htmlToText(j.description), posted: iso(j.created),
      pay: j.salary_is_predicted === "1" ? "" : pay(j.salary_min, j.salary_max, "", "year"), level: clean(j.contract_time || "", 30)
    }));
  }
};

// Company career pages: the public job feeds companies publish themselves (Ashby, Greenhouse, Lever).
// These are the primary source. Every link goes straight to the company's own application page.
// The list lives in boards-list.js; `npm run check:boards` rebuilds it from boards-candidates.js.
const nameOf = slug => slug.replace(/[-_.]+/g, " ").replace(/\b\w/g, m => m.toUpperCase());
// One entry per careers system. Checked against live feeds: ashby, greenhouse, lever, recruitee, personio,
// teamtailor, breezy. Written from each system's published format but not yet seen live: smartrecruiters,
// workable, bamboohr. `npm run check:boards` and `npm run selftest` show which ones really answer.
const BOARD_URL = {
  ashby: slug => "https://api.ashbyhq.com/posting-api/job-board/" + slug,
  greenhouse: slug => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`,
  lever: slug => `https://api.lever.co/v0/postings/${slug}?mode=json`,
  smartrecruiters: slug => `https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100`,
  workable: slug => `https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`,
  recruitee: slug => `https://${slug}.recruitee.com/api/offers/`,
  personio: slug => `https://${slug}.jobs.personio.de/xml`,
  teamtailor: slug => `https://${slug}.teamtailor.com/jobs.rss`,
  breezy: slug => `https://${slug}.breezy.hr/json`,
  bamboohr: slug => `https://${slug}.bamboohr.com/careers/list`
};
const XML_KINDS = new Set(["personio", "teamtailor"]);
const SUBDOMAIN_KINDS = new Set(["recruitee", "personio", "teamtailor", "breezy", "bamboohr"]); // the id is part of the web address
export const BOARD_KINDS = Object.keys(BOARD_URL);
// Systems tried when guessing a company's page. BambooHR is left out: its pages carry no company name, so a guess cannot be checked.
export const GUESS_KINDS = BOARD_KINDS.filter(k => k !== "bamboohr");

// Likely ids for a company's own careers feed, worked out from its name ("Acme Labs, Inc." -> acmelabs, acme-labs).
export function slugGuesses(company) {
  const words = String(company || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  while (words.length > 1 && /^(inc|ltd|llc|gmbh|plc|corp|corporation|co|sa|sl|ag|bv|srl|limited|company)$/.test(words[words.length - 1])) words.pop();
  if (!words.length || words.length > 5) return [];
  const joined = words.join("");
  if (joined.length < 3 || joined.length > 40) return [];
  return [...new Set([joined, words.join("-")])];
}
// Which ids to try for a company on one careers system.
export function guessesFor(kind, company) {
  const g = slugGuesses(company);
  if (!g.length) return [];
  if (SUBDOMAIN_KINDS.has(kind)) return g.slice(0, 1);
  if (kind === "smartrecruiters") { // their ids are usually the name written together with capitals: "AccorHotel"
    const camel = String(company).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]+/g, " ").trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join("");
    return [...new Set([camel, g[0]])].filter(x => /^[A-Za-z0-9]{3,40}$/.test(x));
  }
  return g;
}
export function boardTask(entry) {
  const [kind, slug] = String(entry).trim().split(":");
  if (!BOARD_URL[kind] || !/^[a-z0-9][a-z0-9_-]*$/i.test(slug || "") || slug.length > 60) return null;
  if (SUBDOMAIN_KINDS.has(kind) && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i.test(slug)) return null; // must be a valid host label
  return { source: "boards", kind, slug, url: BOARD_URL[kind](slug), role: "" };
}
// Company pages discovered while searching (a guess that turned out right). They join the list for later searches.
const found = new Set();
let onFound = null;
export const foundBoards = () => [...found];
export function rememberBoards(list, listener) { for (const e of list || []) if (boardTask(e) && found.size < 3000) found.add(String(e)); if (listener !== undefined) onFound = listener; }
const boards = {
  id: "boards", credit: { name: "Company careers pages", url: "" }, direct: true,
  maxBytes: 8_000_000, maxJobs: 400, timeoutMs: 20000, cacheMs: 3 * 36e5, // one company's list is the same for every visitor, so it is cached
  plan(p, env) {
    const list = env.COMPANY_BOARDS != null ? clean(env.COMPANY_BOARDS, 8000).split(",") : BOARDS.concat([...found]);
    return [...new Set(list.map(x => String(x).trim()))].map(boardTask).filter(Boolean).slice(0, Number(env.MAX_BOARDS) || 600)
      .map(t => (t.kind === "smartrecruiters" && p.roles ? { ...t, q: p.roles.slice(0, 5) } : t)); // big employers are searched by role, see more()
  },
  // The company name a feed gives for itself, where it gives one. Used to check a guessed page is the right company.
  nameIn(data, task) {
    const k = task.kind;
    return clean(k === "greenhouse" ? data.jobs && data.jobs[0] && data.jobs[0].company_name : k === "smartrecruiters" ? data.content && data.content[0] && data.content[0].company && data.content[0].company.name
      : k === "workable" ? data.name : k === "breezy" ? Array.isArray(data) && data[0] && data[0].company && data[0].company.name : k === "recruitee" ? data.offers && data.offers[0] && data.offers[0].company_name : "", 100);
  },
  // SmartRecruiters returns 100 jobs at most. When a company has more, ask again once per role so the right ones are not cut off.
  more(data, task) {
    if (task.kind !== "smartrecruiters" || !Array.isArray(task.q) || !(data.totalFound > (data.content || []).length)) return [];
    return task.q.map(q => task.url + "&q=" + encodeURIComponent(clean(q, 60)));
  },
  merge(data, extra) {
    const seen = new Set((data.content || []).map(j => j && j.id)), content = (data.content || []).slice();
    for (const d of extra) for (const j of (d && d.content) || []) if (j && !seen.has(j.id)) { seen.add(j.id); content.push(j); }
    return { ...data, content };
  },
  map(data, task) {
    if (task.kind === "ashby") return (data.jobs || []).filter(j => j && j.isListed !== false).map(j => ({
      title: j.title, company: nameOf(task.slug),
      location: [j.location].concat((j.secondaryLocations || []).map(x => x && x.location)).filter(Boolean).slice(0, 3).join(" / ") + (j.isRemote ? " (remote possible)" : ""),
      remote: j.workplaceType ? /remote/i.test(j.workplaceType) : (j.isRemote ? true : null), url: j.jobUrl,
      desc: clean(j.descriptionPlain, 1000), posted: iso(j.publishedAt), pay: "", level: clean(j.employmentType || "", 30)
    }));
    if (task.kind === "lever") return (Array.isArray(data) ? data : []).map(j => {
      const c = (j && j.categories) || {};
      const loc = clean([].concat(c.allLocations || c.location || []).filter(Boolean).slice(0, 3).join(" / "), 100);
      return { title: j.text, company: nameOf(task.slug), location: loc + (j.workplaceType === "remote" && !/remote/i.test(loc) ? " (remote)" : ""),
        remote: j.workplaceType === "remote" ? true : j.workplaceType === "onsite" ? false : (/remote/i.test(loc) ? true : null), url: j.hostedUrl,
        desc: clean(j.descriptionPlain, 1000), posted: typeof j.createdAt === "number" ? new Date(j.createdAt).toISOString().slice(0, 10) : "", pay: "", level: clean(c.commitment || "", 30) };
    });
    if (task.kind === "smartrecruiters") return (data.content || []).map(j => {
      const l = (j && j.location) || {}, co = (j && j.company) || {};
      return { title: j.name, company: co.name || nameOf(task.slug), location: clean(l.fullLocation || [l.city, l.region, countryName(l.country) || (l.country && String(l.country).toUpperCase())].filter(Boolean).join(", "), 100) + (l.remote ? " (remote)" : ""),
        remote: l.remote === true ? true : null, url: `https://jobs.smartrecruiters.com/${encodeURIComponent(co.identifier || task.slug)}/${encodeURIComponent(j.id)}`,
        desc: clean([j.function && j.function.label, j.department && j.department.label, j.industry && j.industry.label].filter(Boolean).join(". "), 300),
        posted: iso(j.releasedDate), pay: "", level: clean([j.experienceLevel && j.experienceLevel.label, j.typeOfEmployment && j.typeOfEmployment.label].filter(Boolean).join(", "), 60) };
    });
    if (task.kind === "workable") return (data.jobs || []).map(j => ({
      title: j.title, company: data.name || nameOf(task.slug), location: clean([j.city, j.state, j.country].filter(Boolean).join(", "), 100) + (j.telecommuting ? " (remote)" : ""),
      remote: j.telecommuting === true ? true : null, url: j.url || j.shortlink || j.application_url,
      desc: htmlToText(j.description, 1000), posted: iso(j.published_on || j.created_at), pay: "", level: clean([j.experience, j.employment_type].filter(Boolean).join(", "), 60)
    }));
    if (task.kind === "personio") return xmlBlocks(data, "position").map(x => ({
      title: xmlText(x, "name"), company: xmlText(x, "subcompany") || nameOf(task.slug), location: clean(xmlText(x, "office"), 100), remote: /remote/i.test(xmlText(x, "office")) ? true : null,
      url: `https://${task.slug}.jobs.personio.de/job/${encodeURIComponent(xmlText(x, "id"))}`,
      desc: htmlToText(xmlBlocks(x, "value").map(v => xmlText("<v>" + v + "</v>", "v")).join(" "), 1400) || clean([xmlText(x, "department"), xmlText(x, "occupationCategory").replace(/_/g, " ")].filter(Boolean).join(". "), 300),
      posted: iso(xmlText(x, "createdAt")), pay: "", level: clean([xmlText(x, "seniority"), xmlText(x, "employmentType"), xmlText(x, "schedule")].filter(Boolean).join(", "), 60)
    })).filter(j => /^https:\/\/[^/]+\/job\/\d+$/.test(j.url));
    if (task.kind === "teamtailor") return xmlBlocks(data, "item").map(x => {
      const loc = xmlBlocks(x, "tt:location").map(l => [xmlText(l, "tt:city") || xmlText(l, "tt:name"), xmlText(l, "tt:country")].filter(Boolean).join(", ")).filter(Boolean).slice(0, 3).join(" / ");
      const rs = xmlText(x, "remoteStatus").toLowerCase();
      return { title: xmlText(x, "title"), company: nameOf(task.slug), location: clean(loc, 100) + (rs === "fully" ? " (remote)" : rs === "hybrid" ? " (hybrid)" : ""), remote: rs === "fully" ? true : rs === "none" ? false : null,
        url: xmlText(x, "link"), desc: htmlToText(xmlText(x, "description"), 1400), posted: iso(xmlText(x, "pubDate")), pay: "", level: clean(xmlText(x, "tt:role"), 40) };
    });
    if (task.kind === "breezy") return (Array.isArray(data) ? data : []).map(j => {
      const l = (j && j.location) || {};
      return { title: j.name, company: (j.company && j.company.name) || nameOf(task.slug), location: clean(l.name || [l.city, l.country && l.country.name].filter(Boolean).join(", "), 100) + (l.is_remote ? " (remote)" : ""),
        remote: l.is_remote === true ? true : null, url: j.url, desc: clean([j.department, j.salary].filter(Boolean).join(". "), 300), posted: iso(j.published_date), pay: clean(j.salary, 40), level: clean(j.type && j.type.name, 40) };
    });
    if (task.kind === "bamboohr") return (data.result || []).map(j => {
      const l = (j && (j.atsLocation || j.location)) || {};
      return { title: j.jobOpeningName, company: nameOf(task.slug), location: clean([l.city, l.state || l.province, l.country].filter(Boolean).join(", "), 100) + (j.isRemote ? " (remote)" : ""),
        remote: j.isRemote === true ? true : null, url: `https://${task.slug}.bamboohr.com/careers/${encodeURIComponent(j.id)}`, desc: clean(j.departmentLabel, 200), posted: "", pay: "", level: clean(j.employmentStatusLabel, 40) };
    });
    if (task.kind === "recruitee") return (data.offers || []).filter(j => j && (!j.status || j.status === "published")).map(j => ({
      title: j.title, company: j.company_name || nameOf(task.slug), location: clean(j.location || [j.city, j.country].filter(Boolean).join(", "), 100) + (j.remote ? " (remote)" : ""),
      remote: j.remote === true ? true : j.on_site === true ? false : null, url: j.careers_url,
      desc: htmlToText(j.description, 1000), posted: iso(String(j.published_at || "").replace(" UTC", "Z").replace(" ", "T")), pay: "", level: clean(String(j.employment_type_code || "").replace(/_/g, " "), 30)
    }));
    return (data.jobs || []).map(j => {
      const loc = clean(j.location && j.location.name, 100);
      return { title: j.title, company: j.company_name || nameOf(task.slug), location: loc, remote: /remote/i.test(loc) ? true : null, url: j.absolute_url,
        desc: htmlToText(j.content, 1000), posted: iso(j.first_published || j.updated_at), pay: "", level: "" };
    });
  }
};

// Order matters: company pages are read first, so when the same job also appears on a job board the direct link wins.
export const SOURCES = { boards, himalayas, jobicy, themuse, adzuna };

export function planTasks(params, env) {
  return Object.values(SOURCES).flatMap(s => { try { return s.plan(params, env); } catch { return []; } });
}

// "Wise" and "Wise Payments Ltd" are the same company; "Accenture" and "Accent Group" are not.
export function sameCompany(a, b) {
  const words = x => String(x || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .filter(w => w && !/^(inc|ltd|llc|gmbh|plc|corp|corporation|co|sa|sl|ag|bv|srl|limited|company|group|the)$/.test(w));
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return false;
  if (x.join("") === y.join("")) return true;                       // "Four Seasons" = "FourSeasons"
  const [s2, l] = x.length <= y.length ? [x, y] : [y, x];
  return s2.join("").length >= 4 && s2.every((w, i) => l[i] === w);  // whole words in the same order from the start
}

// Only the jobs in the categories this search asked for (task.cats); the full list stays in memory for other searches.
const pick = (jobs, task) => (task.cats ? jobs.filter(j => inCategories(j, task.cats)) : jobs);

// Run one task. Always resolves: { jobs, error }.
const cache = new Map(); // address -> { at, jobs }; only for sources that set cacheMs
export const clearCache = () => cache.clear();
export async function runTask(task, fetchImpl, env = {}) {
  const src = SOURCES[task.source];
  try {
    if (!src) throw new Error("unknown source");
    const url = src.url ? src.url(task, env) : task.url;
    const key = url + (Array.isArray(task.q) ? "|" + task.q.join("|") : "") + (task.want ? "|want:" + task.want : "");
    const hit = src.cacheMs && cache.get(key);
    if (hit && Date.now() - hit.at < src.cacheMs) return { jobs: pick(hit.jobs, task), all: hit.jobs.length, error: hit.error || "", cached: true };
    // A guess at a company's page gets little patience; a known company page gets more, because big ones are slow.
    const opts = { headers: { "user-agent": "JobRadar/1.0 (job search app)" }, maxBytes: src.maxBytes, timeoutMs: task.guess ? 4000 : src.timeoutMs || 9000, raw: XML_KINDS.has(task.kind) };
    let data = await fetchJson(fetchImpl, url, opts);
    if (task.guess && task.want && src.nameIn) { // a guessed page must belong to the company we were looking for
      const name = src.nameIn(data, task);
      if (name && !sameCompany(name, task.want)) throw new Error("HTTP 404 (page belongs to " + name + ")");
    }
    const extra = src.more ? src.more(data, task) : [];
    if (extra.length) data = src.merge(data, (await Promise.all(extra.map(u => fetchJson(fetchImpl, u, opts).catch(() => null)))).filter(Boolean));
    const jobs = src.map(data, task).map(j => ({
      title: clean(j.title, 160), company: clean(j.company, 100), location: clean(j.location, 120), remote: j.remote === true ? true : j.remote === false ? false : null,
      url: safeUrl(j.url), desc: clean(j.desc, 1500), posted: clean(j.posted, 10), pay: clean(j.pay, 40), level: clean(j.level, 60), source: src.id, cats: categoriesOf(j.title)
    })).filter(j => j.title && j.url).slice(0, src.maxJobs || 120);
    if (src.cacheMs) { if (cache.size > 4000) cache.clear(); cache.set(key, { at: Date.now(), jobs }); }
    if (task.guess && jobs.length && task.kind && task.slug) { // a right guess: keep this company for future searches
      const e = task.kind + ":" + task.slug;
      if (!found.has(e) && !BOARDS.includes(e) && found.size < 3000) { found.add(e); if (onFound) try { onFound([...found]); } catch {} }
    }
    return { jobs: pick(jobs, task), all: jobs.length, error: "" };
  } catch (e) {
    const error = clean(e && e.name === "AbortError" ? "timed out" : e && e.message, 80) || "failed";
    // "No such company" is remembered too, so a wrong guess is not asked again for a while.
    if (src && src.cacheMs && /^HTTP (404|400|410|403|301|302)/.test(error) && task.url) { if (cache.size > 4000) cache.clear(); cache.set(task.url + (Array.isArray(task.q) ? "|" + task.q.join("|") : "") + (task.want ? "|want:" + task.want : ""), { at: Date.now(), jobs: [], error }); }
    return { jobs: [], all: 0, error };
  }
}

// Reads every company page on the list ahead of time, so a visitor's search finds them already in memory.
export async function warmBoards(fetchImpl, env = {}, concurrency = 8) {
  const queue = SOURCES.boards.plan({}, env); let ok = 0; const total = queue.length;
  await Promise.all(Array.from({ length: concurrency }, async () => { for (let t; (t = queue.shift());) { const r = await runTask(t, fetchImpl, env); if (!r.error) ok++; } }));
  return { ok, total };
}

export const CREDITS = Object.values(SOURCES).map(s => ({ id: s.id, ...s.credit }));
