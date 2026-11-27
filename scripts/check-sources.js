// Checks every job source against the real internet: `npm run check:sources`.
// Run this from your own machine after setup, and whenever results look thin.
import { existsSync, readFileSync } from "node:fs";
import { planTasks, runTask, parsePlace } from "../src/sources/index.js";
import { createAi } from "../src/ai.js";

if (existsSync(".env")) for (const line of readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const env = process.env;
const roles = ["Product Analyst", "Operations Associate", "Business Analyst", "Marketing Coordinator", "Customer Success Manager"];
const runs = [
  ["Remote, entry level", { roles, where: "remote", city: "", level: "entry", place: parsePlace("") }],
  ["Barcelona, internship", { roles, where: "city", city: "Barcelona, Spain", level: "intern", place: parsePlace("Barcelona, Spain") }]
];
let bad = 0;
for (const [name, params] of runs) {
  console.log("\n" + name);
  const tasks = planTasks(params, env), seen = new Set();
  for (const t of tasks) {
    const label = t.source + (t.slug ? ":" + t.slug : "");
    if (seen.has(label)) continue; seen.add(label); // one request per source is enough for a check
    const t0 = Date.now(), out = await runTask(t, fetch, env);
    const ok = !out.error;
    if (!ok) bad++;
    console.log(`  ${ok ? "OK  " : "FAIL"} ${label.padEnd(22)} ${String(out.jobs.length).padStart(3)} jobs  ${Date.now() - t0} ms  ${out.error || (out.jobs[0] ? "e.g. " + out.jobs[0].title + " @ " + out.jobs[0].company : "(empty, but reachable)")}`);
  }
}
const ai = createAi(env, fetch);
if (!ai) console.log("\nClaude: no ANTHROPIC_API_KEY set, so scoring will use keywords only.");
else try { const r = await ai.json("Reply with only this JSON: {\"ok\":true}", "ping", { maxTokens: 20 }); console.log("\nClaude: OK (" + ai.model + ")", JSON.stringify(r)); }
catch (e) { bad++; console.log("\nClaude: FAIL (" + ai.model + ") " + e.message + ". Check the key, ANTHROPIC_MODEL and ANTHROPIC_VERSION."); }
console.log(bad ? `\n${bad} problem(s) found.` : "\nAll good.");
process.exit(bad ? 1 : 0);
