// Tests every candidate company board against the live internet and rewrites
// src/sources/boards-list.js with the ones that work:  npm run check:boards
import { writeFileSync } from "node:fs";
import { CANDIDATES } from "../src/sources/boards-candidates.js";
import { BOARDS } from "../src/sources/boards-list.js";
import { COMPANY_NAMES } from "../src/sources/company-names.js";
import { boardTask, runTask, guessesFor, BOARD_KINDS } from "../src/sources/index.js";

// Known list + hand-picked ids + every company name tried on every careers system.
// Very short names ("Dia", "UPS") match unrelated companies too easily, so they are skipped here.
const names = Object.values(COMPANY_NAMES).flat().filter(n => n.replace(/[^A-Za-z0-9]/g, "").length >= 4);
const guessed = names.flatMap(n => BOARD_KINDS.flatMap(kind => guessesFor(kind, n).map(sl => kind + ":" + sl)));
const seenLc = new Set();
const entries = [...BOARDS, ...Object.entries(CANDIDATES).flatMap(([kind, slugs]) => slugs.map(s => kind + ":" + s)), ...guessed].filter(e => { const k = e.toLowerCase(); if (seenLc.has(k)) return false; seenLc.add(k); return true; });
const good = []; let jobs = 0, done = 0;
console.log(`Checking ${entries.length} possible company pages (${names.length} company names on ${BOARD_KINDS.length} careers systems). This takes 5 to 10 minutes…`);
async function worker(queue) {
  for (let e; (e = queue.shift());) {
    const task = boardTask(e);
    const out = task ? await runTask({ ...task, guess: !BOARDS.includes(e) }, fetch, {}) : { jobs: [], error: "bad id" };
    if (!out.error && out.jobs.length) { good.push([e, out.jobs.length]); jobs += out.jobs.length; }
    if (++done % 250 === 0) console.log(`  ${done}/${entries.length} checked, ${good.length} working`);
  }
}
const queue = [...entries];
await Promise.all(Array.from({ length: 12 }, () => worker(queue)));
good.sort((a, b) => a[0].localeCompare(b[0]));
if (good.length < 6) { console.log("Fewer than 6 boards answered, so the list was left unchanged. Check your connection."); process.exit(1); }
const lines = []; for (let i = 0; i < good.length; i += 5) lines.push("  " + good.slice(i, i + 5).map(g => JSON.stringify(g[0])).join(", "));
writeFileSync(new URL("../src/sources/boards-list.js", import.meta.url),
  `// Company career pages Job Radar reads. Each entry is "<system>:<company id>".\n// Rebuilt by \`npm run check:boards\` on ${new Date().toISOString().slice(0, 10)}: ${good.length} boards, ${jobs} open jobs at the time.\nexport const BOARDS = [\n${lines.join(",\n")}\n];\n`);
const byKind = {}; for (const [e] of good) byKind[e.split(":")[0]] = (byKind[e.split(":")[0]] || 0) + 1;
console.log(`\nDone: ${good.length} company pages work, with ${jobs} open jobs between them.`);
console.log("By careers system: " + Object.entries(byKind).map(([k, n]) => k + " " + n).join(", "));
console.log("Saved to src/sources/boards-list.js. Restart the app (Ctrl+C, then npm start) to use them.");
