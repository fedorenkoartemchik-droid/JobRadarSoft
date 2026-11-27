// Runs the extension's background worker in Node with a fake Chrome and fake feeds.
import { readFileSync } from "node:fs"; import vm from "node:vm"; import assert from "node:assert";
const dir = "/home/claude/job-radar-ext/"; const store = {};
const day = n => new Date(Date.now() - n * 864e5).toISOString();
const feeds = {
  "https://api.ashbyhq.com/posting-api/job-board/notion": { jobs: [
    { title: "Strategy & Operations Intern", jobUrl: "https://jobs.ashbyhq.com/notion/1", isRemote: true, location: "Remote, Europe", publishedAt: day(5), descriptionPlain: "Join us as an intern." },
    { title: "Business Operations Intern", jobUrl: "https://jobs.ashbyhq.com/notion/2", isRemote: true, location: "Remote, EMEA", publishedAt: day(45), descriptionPlain: "old one" },
    { title: "Venture Analyst Intern", jobUrl: "https://jobs.ashbyhq.com/notion/3", isRemote: true, location: "San Francisco, CA", publishedAt: day(2), descriptionPlain: "x" },
    { title: "Business Operations Manager", jobUrl: "https://jobs.ashbyhq.com/notion/4", isRemote: true, location: "Remote, Europe", publishedAt: day(2), descriptionPlain: "Seven years of experience needed." },
    { title: "Growth Intern", jobUrl: "https://jobs.ashbyhq.com/notion/5", isRemote: true, location: "Remote", publishedAt: day(1), descriptionPlain: "Internship at our early-stage startup: work with the founders on strategy, research and AI tools. For students." },
    { title: "Product Intern", jobUrl: "https://jobs.ashbyhq.com/notion/6", isRemote: true, location: "Remote", publishedAt: day(1), descriptionPlain: "Internship at our early-stage startup: work with the founders on strategy, research and AI tools. For students." },
    { title: "Research Intern", jobUrl: "https://jobs.ashbyhq.com/notion/7", isRemote: true, location: "Remote", publishedAt: day(1), descriptionPlain: "Internship at our early-stage startup: work with the founders on strategy, research and AI tools. For students." },
    { title: "Senior Software Engineer", jobUrl: "https://jobs.ashbyhq.com/notion/8", isRemote: true, location: "Remote", publishedAt: day(1), descriptionPlain: "x" } ] },
  "https://boards-api.greenhouse.io/v1/boards/wise/jobs": { jobs: [
    { id: 11, title: "Graduate Strategy Analyst", absolute_url: "https://boards.greenhouse.io/wise/jobs/11", location: { name: "Remote - Europe" }, first_published: day(3), company_name: "Wise" },
    { id: 12, title: "Junior Operations Analyst", absolute_url: "https://boards.greenhouse.io/wise/jobs/12", location: { name: "Remote - Europe" }, first_published: day(3), company_name: "Wise" } ] },
  "https://boards-api.greenhouse.io/v1/boards/wise/jobs/11": { content: "&lt;p&gt;Our &lt;b&gt;graduate&lt;/b&gt; programme for new analysts.&lt;/p&gt;" },
  "https://boards-api.greenhouse.io/v1/boards/wise/jobs/12": { content: "&lt;p&gt;You have 6+ years of experience in operations.&lt;/p&gt;" },
  "https://api.lever.co/v0/postings/spotify?mode=json": [
    { text: "Business Strategy Intern", hostedUrl: "https://jobs.lever.co/spotify/a", workplaceType: "remote", categories: { location: "Stockholm" }, createdAt: Date.now() - 4 * 864e5, descriptionPlain: "x" },
    { text: "Investment Analyst Intern", hostedUrl: "https://jobs.lever.co/spotify/b", workplaceType: "remote", categories: { location: "New York" }, createdAt: Date.now() - 4 * 864e5, descriptionPlain: "x" } ]
};
const hima = { jobs: [
  { title: "Founders Associate Intern", companyName: "Tinyco", applicationLink: "https://himalayas.app/companies/tinyco/jobs/fa-intern", locationRestrictions: [], pubDate: Math.floor(Date.now() / 1000) - 86400, excerpt: "Internship at a seed-stage startup.", description: "<p>Work with the founders on fundraising and operations. For final-year students who have built a side project.</p>" },
  { title: "Strategy Intern", companyName: "Usco", applicationLink: "https://himalayas.app/companies/usco/jobs/s-intern", locationRestrictions: ["United States"], pubDate: Math.floor(Date.now() / 1000) - 86400, excerpt: "Internship", description: "<p>Startup.</p>" },
  { title: "Senior Strategy Manager", companyName: "Bigco", applicationLink: "https://himalayas.app/companies/bigco/jobs/ssm", locationRestrictions: [], pubDate: Math.floor(Date.now() / 1000) - 86400, excerpt: "", description: "<p>8+ years of experience in strategy.</p>" } ] };
let calls = 0;
const ctx = { console, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 1)), clearTimeout, setInterval: () => 0, clearInterval: () => {}, AbortController, URL, Date, Promise,
  fetch: async url => { calls++; const d = url.startsWith('https://himalayas.app/jobs/api/search') ? hima : feeds[url]; return { ok: !!d, json: async () => d, text: async () => JSON.stringify(d || "") }; },
  chrome: { storage: { local: { get: async k => { const o = {}; [].concat(k).forEach(x => { if (store[x] !== undefined) o[x] = JSON.parse(JSON.stringify(store[x])); }); return o; }, set: async o => { Object.assign(store, JSON.parse(JSON.stringify(o))); } }, onChanged: { addListener() {} } },
    action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} }, offscreen: { hasDocument: async () => true, createDocument: async () => {}, closeDocument: async () => {} },
    runtime: { getPlatformInfo() {}, sendMessage: async () => ({}), onMessage: { addListener() {} }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } }, alarms: { onAlarm: { addListener() {} }, get: async () => null, create() {}, clear: async () => {} }, tabs: { create: async () => {} } } };
ctx.self = ctx; ctx.importScripts = f => vm.runInContext(readFileSync(dir + f, "utf8"), ctx);
vm.createContext(ctx); vm.runInContext(readFileSync(dir + "background.js", "utf8") + "\nself.__run = runSearches; self.__JR = JR;", ctx);
assert.equal(ctx.__JR.FEEDS.length, 138);
store.settings = { searches: [], seeded: 2 };
const res = await ctx.__run("test");
const jobs = Object.values(store.jobs || {}); const t = jobs.map(j => j.title).sort();
console.log(res.sites.map(x => x.name + ": " + x.scanned + " read, " + x.added + " kept")); for (const j of jobs.sort((a, b) => b.fit - a.fit)) console.log(j.fit, j.title, "|", j.company, "|", j.location, "|", j.posted, "|", j.flags.join("; "));
assert(t.includes("Strategy & Operations Intern"), "fresh remote intern kept");
assert(!t.includes("Business Operations Intern"), "45-day-old job dropped");
assert(!t.includes("Venture Analyst Intern") && !t.includes("Investment Analyst Intern"), "remote tied to the US dropped");
assert(!t.includes("Business Operations Manager"), "not entry level dropped");
assert(!t.includes("Senior Software Engineer"));
assert.equal(jobs.filter(j => j.company === "Notion").length, 3, "three per company");
assert(t.includes("Graduate Strategy Analyst") && !t.includes("Junior Operations Analyst"), "greenhouse ad text: 6 years asked means out");
assert(t.includes("Business Strategy Intern"));
assert(t.includes("Founders Associate Intern") && !t.includes("Strategy Intern") && !t.includes("Senior Strategy Manager"), "Himalayas: open-to-all kept, US-only and senior dropped");
assert(jobs.find(j => j.title === "Founders Associate Intern").site === "himalayas.app");
assert(jobs.every(j => j.url.startsWith("https://") && !j.gh));
// undated page job is kept but flagged; settings change the limit
const s = { ...ctx.__JR.DEFAULTS };
const u = ctx.__JR.score({ title: "Strategy Intern", location: "Remote" }, s); assert(u.fit >= 55 && u.flags.some(f => /date not shown/i.test(f)));
assert.equal(ctx.__JR.score({ title: "Strategy Intern", location: "Remote", posted: day(31) }, s).fit, 0);
assert(ctx.__JR.score({ title: "Strategy Intern", location: "Remote", posted: day(30) }, s).fit >= 55);
assert(ctx.__JR.score({ title: "Strategy Intern", location: "Remote", posted: day(45) }, { ...s, maxAgeDays: 60 }).fit >= 55);
assert(ctx.__JR.score({ title: "Strategy Intern", location: "Remote - US or Europe", remote: true }, s).pros.includes("Remote"));
console.log("ALL OK, fetches:", calls);
