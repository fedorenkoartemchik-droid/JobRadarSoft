// Real end-to-end check:  npm run selftest        (reads every CV, then runs a full search for each)
//                         npm run selftest:read   (only reads the CVs: quick check that any CV is understood)
// For every CV in test-cvs/ (.txt files, or .pdf / .png / .jpg which Claude reads as a file) it does what the website does, against the real
// internet: reads the CV with Claude, takes the top five suggested roles, searches, scores.
// It prints a summary and saves the full detail to data/selftest-report.json.
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { createAi } from "../src/ai.js";
import { buildProfile } from "../src/profile.js";
import { newSearch, stepSearch, publicSearch } from "../src/pipeline.js";
import { SOURCES, warmBoards } from "../src/sources/index.js";

if (existsSync(".env")) for (const line of readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const env = process.env;
const aiLog = [];
// Same as the normal fetch, but notes what the Claude API answered (never the key).
const watchedFetch = async (url, init) => {
  const isAi = String(url).includes("/v1/messages"), t = Date.now();
  try {
    const res = await fetch(url, init);
    if (isAi) {
      let detail = "";
      try { const j = await res.clone().json(); detail = j.error ? j.error.type + ": " + j.error.message : "stop=" + j.stop_reason + " in=" + (j.usage && j.usage.input_tokens) + " out=" + (j.usage && j.usage.output_tokens); } catch { detail = "(reply was not JSON)"; }
      aiLog.push({ status: res.status, ms: Date.now() - t, detail });
    }
    return res;
  } catch (e) { if (isAi) aiLog.push({ status: 0, ms: Date.now() - t, detail: String(e && (e.cause && e.cause.code || e.message)) }); throw e; }
};
const warnings = []; const origWarn = console.warn; console.warn = (...a) => { warnings.push(a.join(" ")); };

const ai = createAi(env, watchedFetch);
const READ_ONLY = process.argv.includes("--read");
const KIND = { ".txt": "text", ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
const extOf = f => (f.match(/\.[a-z]+$/i) || [""])[0].toLowerCase();
// Words after the command pick CVs by file name:  npm run selftest -- galias   runs only test-cvs files with "galias" in the name.
const ONLY = process.argv.slice(2).filter(a => !a.startsWith("--")).map(a => a.toLowerCase());
const files = existsSync("test-cvs") ? readdirSync("test-cvs").filter(f => KIND[extOf(f)] && (!ONLY.length || ONLY.some(o => f.toLowerCase().includes(o)))).sort() : [];
if (!files.length) { console.log("Put one or more CVs (.txt, .pdf, .png, .jpg) in the test-cvs folder first."); process.exit(1); }
console.log(`Job Radar self-test: ${files.length} CV(s), Claude ${ai ? "on (" + ai.model + ")" : "OFF (no key in .env)"}\n`);
const report = { at: new Date().toISOString(), claude: ai ? ai.model : null, runs: [] };
if (!READ_ONLY) { // the running website reads all company pages when it starts; do the same here so timings are comparable
  const t0 = Date.now(), w = await warmBoards(fetch, env);
  report.warm = { ...w, ms: Date.now() - t0 };
  console.log(`Company pages read ahead of time: ${w.ok} of ${w.total} in ${((Date.now() - t0) / 1000).toFixed(0)} s (the website does this once at start-up)\n`);
}
const LEVEL = { "Student or intern": "intern", "Entry level": "entry", "Mid level": "mid", "Senior": "senior" };

for (const file of files) {
  const kind = KIND[extOf(file)];
  const cvText = kind === "text" ? readFileSync("test-cvs/" + file, "utf8") : "";
  const asFile = kind === "text" ? null : { type: kind, data: readFileSync("test-cvs/" + file).toString("base64") };
  const run = { cv: file }; report.runs.push(run);
  console.log("=== " + file);
  let t = Date.now(); const aiFrom = aiLog.length;
  const built = asFile && !ai ? null : await buildProfile(cvText, ai, asFile);
  if (!built) { run.error = "file could not be read"; run.claudeCalls = aiLog.slice(aiFrom); console.log("  COULD NOT READ THIS FILE. " + JSON.stringify(aiLog.slice(aiFrom)) + "\n"); continue; }
  const { profile, ai: usedAi } = built;
  Object.assign(run, { profileMs: Date.now() - t, profileByClaude: usedAi, profile });
  console.log(`  CV read by ${usedAi ? "Claude" : "KEYWORDS ONLY (Claude failed or is off)"} in ${run.profileMs} ms`);
  console.log(`  Level: ${profile.level || "?"} · ${profile.years || "?"} · ${profile.headline}`);
  console.log("  Industries: " + ((profile.industries || []).join(", ") || "(none)"));
  console.log("  Suggested roles: " + (profile.suggestedRoles.join(", ") || "(none)"));
  console.log("  Companies Claude would target: " + ((profile.targetCompanies || []).join(", ") || "(none)"));
  if (READ_ONLY) { run.claudeCalls = aiLog.slice(aiFrom); console.log(""); continue; }
  const roles = profile.suggestedRoles.slice(0, 5);
  if (roles.length < 3) { run.error = "fewer than 3 roles suggested"; console.log("  STOP: fewer than three roles suggested.\n"); continue; }
  // Same default as the website: if the CV says where the person lives, search near there plus remote.
  const input = profile.location ? { roles, where: "city", modes: ["remote", "hybrid", "onsite"], city: profile.location, level: LEVEL[profile.level] || "any" } : { roles, where: "any", city: "", level: LEVEL[profile.level] || "any" };
  run.input = input;
  let search = newSearch("selftest", input, env), steps = 0; t = Date.now();
  let collectMs = 0;
  while (search.status === "running" && steps++ < 120) { const was = search.phase; search = await stepSearch(search, { fetchImpl: watchedFetch, ai, env, profile }); if (was === "collect") collectMs = Date.now() - t; }
  run.collectMs = collectMs;
  const pub = publicSearch(search, { locked: false });
  const guesses = search.tasks.filter(x => x.guess), hits = guesses.filter(x => x.found > 0);
  run.companyLookups = { companiesTried: search.leads || 0, requests: guesses.length, found: hits.map(x => x.kind + ":" + x.slug + " (" + x.found + " jobs)") };
  run.fixedBoardErrors = search.tasks.filter(x => !x.guess && x.error).map(x => (x.slug ? x.kind + ":" + x.slug : x.source) + " " + x.error).slice(0, 40);
  const res = pub.results || [], direct = res.filter(j => j.direct).length;
  Object.assign(run, {
    searchMs: Date.now() - t, steps, status: search.status, message: search.message, jobsRead: search.seen, jobsOnFile: search.onFile || 0, categories: search.params.cats, scoredByClaude: !!search.usedAi,
    sources: pub.sources, results: res, directResults: direct,
    claudeCalls: aiLog.slice(aiFrom)
  });
  console.log(`  Search (${input.level}, ${input.where === "city" ? "near " + input.city + " or remote" : "anywhere"}): ${run.status} in ${(run.searchMs / 1000).toFixed(1)} s (reading ${(collectMs / 1000).toFixed(1)} s, scoring ${((run.searchMs - collectMs) / 1000).toFixed(1)} s) · opened ${search.seen} of ${search.onFile || search.seen} jobs (${(search.params.cats || ["all categories"]).join(", ")}) · ${res.filter(j => j.fit >= 45).length} good matches + ${res.filter(j => j.fit < 45).length} weaker · ${direct} direct company links · scored by ${search.usedAi ? "Claude" : "KEYWORDS ONLY"}`);
  console.log(`  Looked for the own careers page of ${run.companyLookups.companiesTried} companies named by job boards or Claude: found ${hits.length} (${hits.map(x => x.slug).slice(0, 12).join(", ") || "none"})`);
  for (const s of pub.sources || []) console.log(`    ${s.name}: ${s.found} found${s.failed ? ", " + s.failed + " failed" : ""}`);
  for (const j of res.slice(0, 10)) console.log(`    ${String(j.fit).padStart(3)}  ${j.title} @ ${j.company} · ${j.location || "?"} ${j.direct ? "[direct]" : "[" + j.source + "]"}`);
  const bad = aiLog.slice(aiFrom).filter(c => c.status !== 200 || /max_tokens/.test(c.detail));
  if (bad.length) console.log("  Claude problems: " + [...new Set(bad.map(c => c.status + " " + c.detail))].slice(0, 3).join(" | "));
  console.log("");
}
report.warnings = warnings; report.sourcesKnown = Object.keys(SOURCES);
mkdirSync("data", { recursive: true });
writeFileSync("data/selftest-report.json", JSON.stringify(report, null, 1));
console.warn = origWarn;
console.log("Full detail saved to data/selftest-report.json");
