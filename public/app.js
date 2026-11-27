"use strict";
/* Job Radar front end. Everything that comes from the server or from job ads is escaped
   before it reaches the page, and links are only rendered when they are http(s). */
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 200);
const arr = (a, n, len) => (Array.isArray(a) ? a : []).map(x => clean(x, len || 80)).filter(Boolean).slice(0, n);
const safeUrl = u => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (e) { return ""; } };
const $ = id => document.getElementById(id);

let me = null, ready = false, view = "home";
let cvFile = null; // set only when the file has no readable text (a scan or a photo)
let cvText = "", cvName = "", profile = null, busy = "", err = "";
let form = { roles: [], modes: ["remote", "hybrid", "onsite"], city: "", level: "" }; // roles: the ones picked, five at most
const MAX_ROLES = 5, MIN_ROLES = 3;
const sameRole = (a, b) => a.toLowerCase() === b.toLowerCase();
let search = null, trial = { startedAt: 0, endsAt: 0, over: false, searchesLeft: 6, hours: 48 };
let profileAi = true; // false when the CV was read by keywords only
let waitlist = "", q = "", stepping = false, stepFails = 0;

/* ---------- API ---------- */
async function api(path, method, body) {
  const res = await fetch(path, { method: method || "GET", credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (e) {}
  if (!res.ok) { const e = new Error((data && data.error && data.error.message) || "Something went wrong. Please try again."); e.code = data && data.error && data.error.code; e.status = res.status; throw e; }
  return data;
}

/* ---------- trial ---------- */
function trialText() {
  if (!trial.startedAt) return "Free for " + Math.round(trial.hours / 24) + " days";
  const ms = trial.endsAt - Date.now(); if (ms <= 0) return "Free trial ended";
  const h = Math.floor(ms / 36e5), m = Math.floor(ms % 36e5 / 6e4);
  return "Free trial: " + (h >= 24 ? Math.floor(h / 24) + " day " + (h % 24) + " h" : h >= 1 ? h + " h " + m + " min" : m + " min") + " left";
}
const trialOver = () => !!trial.startedAt && Date.now() >= trial.endsAt;

/* ---------- views ---------- */
const ICON = {
  cv: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h4"/></svg>`,
  scope: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>`,
  score: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h16M8 15l3.5-4 3 2.5L19 8"/></svg>`,
  why: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17l9-10"/></svg>`,
  link: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14 20 4M14 4h6v6M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`
};
function pill(fit) { const c = fit >= 70 ? "hi" : fit >= 50 ? "mid" : "lo"; return `<span class="pill ${c}"><b>${fit}</b>/100 ${fit >= 80 ? "Excellent fit" : fit >= 70 ? "Good fit" : fit >= 50 ? "Possible fit" : "Weak fit"}</span>`; }
function ago(iso) { const t = Date.parse(iso); if (isNaN(t)) return ""; const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 14 ? d + " days ago" : d < 60 ? Math.round(d / 7) + " weeks ago" : Math.round(d / 30) + " months ago"; }
const MIN_SHOWN = 10; // never show fewer cards than this when the search found that many
const STRONG = 45; // below this a match is shown under "weaker matches"
const whereText = f => f.where === "remote" ? "Remote" : f.where === "city" ? (f.city || "A city") : "Anywhere";

/* ---------- home page ---------- */
// Original line drawings: dark outline, one accent colour.
const ART = {
  cv: `<svg viewBox="0 0 120 120" class="art" aria-hidden="true"><path d="M30 14h44l20 20v70a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" class="fillc"/><path d="M74 14v16a4 4 0 0 0 4 4h16" class="fa"/><path d="M30 14h44l20 20v70a4 4 0 0 1-4 4H30a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4zM74 14v16a4 4 0 0 0 4 4h16"/><circle cx="46" cy="44" r="8" class="fa"/><path d="M38 66h44M38 78h44M38 90h28"/><path d="M104 62l2.6 6.4L113 71l-6.4 2.6L104 80l-2.6-6.4L95 71l6.4-2.6z" class="spark"/></svg>`,
  pick: `<svg viewBox="0 0 120 120" class="art" aria-hidden="true"><rect x="14" y="22" width="92" height="76" rx="10" class="fillc"/><rect x="14" y="22" width="92" height="76" rx="10"/><rect x="26" y="36" width="34" height="14" rx="7" class="fa"/><rect x="66" y="36" width="28" height="14" rx="7"/><rect x="26" y="58" width="24" height="14" rx="7"/><rect x="56" y="58" width="38" height="14" rx="7" class="fa"/><path d="M26 86h68"/><circle cx="70" cy="86" r="6" class="fa"/><path d="M12 104l2.2 5.4L20 112l-5.8 2.2L12 120l-2.2-5.8L4 112l5.8-2.6z" class="spark"/></svg>`,
  score: `<svg viewBox="0 0 120 120" class="art" aria-hidden="true"><rect x="16" y="20" width="88" height="80" rx="10" class="fillc"/><rect x="16" y="20" width="88" height="80" rx="10"/><path d="M34 74a26 26 0 1 1 52 0" class="dial"/><path d="M34 74a26 26 0 0 1 44-18.5" class="dialon"/><path d="M60 74l14-16"/><circle cx="60" cy="74" r="4" class="fa"/><path d="M34 88h30"/><path d="M78 92l10-10M80 82h8v8" class="lnk"/></svg>`
};
const words = (text, from = 0, cls = "") => text.split(" ").map((w, i) => `<span class="w d${Math.min(from + i, 15)} ${cls}">${esc(w)}</span>`).join(" ");
const TICK = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5 8.2 15 16 5.5"/></svg>`;
const STAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/></svg>`;

function homeView() {
  const cta = search ? "Open my matches" : "Find my matches";
  return `<section class="hero2">
    <div class="hero2-text">
      <span class="eyebrow rv in">Free for 2 days · No card needed</span>
      <h1 class="hero">${words("Upload your CV.")}<br>${words("Get jobs that actually", 3)} <em class="w d7 acc">fit.</em></h1>
      <p class="lead fade d9">Job Radar picks the roles you qualify for, reads companies' own careers pages, and scores every job against your CV.</p>
      <div class="hero-cta fade d11"><button class="btn primary big" data-go="start">${cta} <span aria-hidden="true">&rarr;</span></button><span class="note">Takes about two minutes.</span></div>
    </div>
    <div class="radar fade d5" aria-hidden="true">
      <div class="ring r1"></div><div class="ring r2"></div><div class="ring r3"></div><div class="sweep"></div><div class="core"></div>
      <i class="pin p1"></i><i class="pin p2"></i><i class="pin p3"></i><i class="pin p4"></i><i class="pin p5"></i>
      <div class="hit h1"><b>86</b><span>Product Analyst<small>Example · Barcelona</small></span></div>
      <div class="hit h2"><b>74</b><span>Operations Associate<small>Example · Remote</small></span></div>
      <div class="hit h3"><b>68</b><span>Strategy Intern<small>Example · Madrid</small></span></div>
      <span class="star s1">${STAR}</span><span class="star s2">${STAR}</span><span class="star s3">${STAR}</span>
    </div>
  </section>

  <section class="block center rv"><h2>Three steps. That's the whole thing.</h2></section>
  <div class="steps3">
    <div class="step3 rv t1">${ART.cv}<span class="num">1</span><h3>Drop in your CV</h3><p>PDF, Word or a photo. It's read once and never stored.</p></div>
    <div class="step3 rv t2">${ART.pick}<span class="num">2</span><h3>Confirm what you want</h3><p>We suggest five roles. You pick your level, way of working and place.</p></div>
    <div class="step3 rv t3">${ART.score}<span class="num">3</span><h3>Get scored matches</h3><p>Each job gets a fit score, the reasons why, and a link straight to the company.</p></div>
  </div>

  <section class="block center rv"><h2>What you're getting</h2></section>
  <div class="facts">
    <div class="fact rv t1"><b data-count="5">5</b><span>roles picked<br>from your CV</span></div>
    <div class="fact rv t2"><b data-count="10">10</b><span>careers systems<br>read directly</span></div>
    <div class="fact rv t3"><b data-count="100">100</b><span>point fit score,<br>with the reasons</span></div>
    <div class="fact rv t4"><b data-count="0">0</b><span>job boards between<br>you and the employer</span></div>
  </div>

  <section class="offer rv">
    <span class="blob b1"></span><span class="blob b2"></span><span class="blob b3"></span>
    <span class="star s4">${STAR}</span><span class="star s5">${STAR}</span><span class="star s6">${STAR}</span>
    <h2>Try it free</h2>
    <div class="offer-card">
      <div class="offer-left">
        <span class="badge">No card needed</span>
        <div class="price">2 days</div>
        <p class="price-sub">free, with 10 searches</p>
        <button class="btn primary big wide" data-go="start">${cta}</button>
        <p class="note">After the trial you can join the waitlist. Paid plans aren't open yet.</p>
      </div>
      <ul class="ticks">
        <li>${TICK}Roles suggested from your own CV</li>
        <li>${TICK}Only jobs you can take from where you live</li>
        <li>${TICK}A fit score out of 100 on every job</li>
        <li>${TICK}What works for you, and what could hold you back</li>
        <li>${TICK}Links straight to the company's application page</li>
        <li>${TICK}Delete your data any time, in one click</li>
      </ul>
    </div>
  </section>`;
}

// Motion: reveal sections as they scroll into view, and count the fact numbers up once.
let fxObserver = null;
function fx() {
  const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const items = document.querySelectorAll(".rv:not(.in)");
  if (still || !("IntersectionObserver" in window)) { items.forEach(el => el.classList.add("in")); return; }
  if (fxObserver) fxObserver.disconnect();
  fxObserver = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    en.target.classList.add("in"); fxObserver.unobserve(en.target);
    const b = en.target.querySelector("[data-count]");
    if (b && !b.dataset.done) {
      b.dataset.done = "1";
      const to = Number(b.dataset.count) || 0, t0 = performance.now(), from = to === 0 ? 9 : 0;
      const tick = now => { const k = Math.min(1, (now - t0) / 900), e = 1 - Math.pow(1 - k, 3); b.textContent = String(Math.round(from + (to - from) * e)); if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
  }), { threshold: 0.2 });
  items.forEach(el => fxObserver.observe(el));
}

function stepsBar(n) {
  const names = ["Your CV", "Roles", "Experience", "Where", "Matches"];
  return `<div class="steps">${names.map((t, i) => `${i ? `<span class="sep"></span>` : ""}<div class="step ${i + 1 === n ? "on" : i + 1 < n ? "done" : ""}"><i>${i + 1 < n ? "&#10003;" : i + 1}</i>${t}</div>`).join("")}</div>`;
}

function cvView() {
  return stepsBar(1) + `<h2>Start with your CV</h2><p class="lead tight">Upload it as a PDF, Word file or photo, or paste the text. Any language, any profession. It is only used to understand what you can do.</p>
  <div class="two"><div class="card">
      <label class="drop" id="drop"><input type="file" id="file" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,application/pdf,text/plain,image/png,image/jpeg"><strong>${cvName ? esc(cvName) : "Choose a PDF or drop it here"}</strong><span class="note">${cvFile ? "No text layer found (a scan or photo): the AI will read the file itself" : cvText ? cvText.split(/\s+/).length + " words read" : "PDF, Word, TXT, or a photo (PNG, JPG). Any language."}</span></label>
      <div class="field"><label class="label" for="cvText">Or paste your CV text</label><textarea id="cvText" placeholder="Paste the full text of your CV">${esc(cvText)}</textarea></div>
      <div class="rowx"><button class="btn primary" data-act="cv-next" ${busy ? "disabled" : ""}>${busy === "cv" ? `<span class="spinner"></span> Reading your CV…` : "Continue"}</button>${err ? `<span class="err" role="alert">${esc(err)}</span>` : ""}</div>
    </div>
    <div class="panel"><h3>What happens to it</h3><div class="kv">
      <p>Your CV is read once and turned into a short profile: your level, skills, languages and strengths.</p>
      <p>The CV text itself is not saved. Only the profile is kept, and it has no name and no contact details.</p>
      <p>You can delete everything at any time with "Delete my data" at the bottom of the page.</p></div></div></div>`;
}

function profileCard() {
  if (!profile) return "";
  const p = profile;
  return `<div class="panel"><span class="label">What we read from your CV</span><h3 class="mt6">${esc(p.headline || "Your profile")}</h3>
    <div class="kv">${p.level || p.years ? `<p>${esc([p.level, p.years ? p.years + " of experience" : ""].filter(Boolean).join(" · "))}</p>` : ""}
    ${(p.industries || []).length ? `<div><span class="label">Industries</span><div class="chips">${p.industries.map(x => `<span class="chip">${esc(x)}</span>`).join("")}</div></div>` : ""}
    ${p.skills.length ? `<div><span class="label">Skills</span><div class="chips">${p.skills.map(x => `<span class="chip">${esc(x)}</span>`).join("")}</div></div>` : ""}
    ${p.languages.length ? `<div><span class="label">Languages</span><div class="chips">${p.languages.map(x => `<span class="chip">${esc(x)}</span>`).join("")}</div></div>` : ""}
    ${p.strengths.length ? `<div><span class="label">Strengths</span><ul class="quals">${p.strengths.map(x => `<li class="yes">${esc(x)}</li>`).join("")}</ul></div>` : ""}
    ${p.gaps.length ? `<div><span class="label">Likely gaps</span><ul class="quals">${p.gaps.map(x => `<li class="no">${esc(x)}</li>`).join("")}</ul></div>` : ""}</div></div>`;
}

// Step 2: up to five roles, suggested from the CV.
function rolesView() {
  const sug = profile ? profile.suggestedRoles : [];
  const own = form.roles.filter(r => !sug.some(x => sameRole(x, r)));
  const all = sug.concat(own), n = form.roles.length;
  const chip = r => { const on = form.roles.some(x => sameRole(x, r)); return `<button class="chip pick ${on ? "on" : ""}" data-pick="${esc(r)}" aria-pressed="${on}">${on ? "&#10003; " : "+ "}${esc(r)}</button>`; };
  return stepsBar(2) + `<h2>${sug.length ? "Roles you qualify for" : "Which roles do you want?"}</h2><p class="lead tight">${sug.length ? "Picked from your CV. Tap one to remove it, or add your own. Up to five." : "Add up to five job titles you'd like to search for."}</p>
  ${profileAi ? "" : `<div class="banner">The AI reader was not available, so these roles are rough guesses from keywords in your CV. Check them, or add your own.</div>`}
  <div class="two"><div class="card">
      ${all.length ? `<div class="field first"><span class="label">${sug.length ? "Suggested for you" : "Your roles"} · <span id="count">${n} of ${MAX_ROLES} picked</span></span><div class="chips">${all.map(chip).join("")}</div></div>` : ""}
      <div class="field${all.length ? "" : " first"}"><label class="label" for="ownRole">${sug.length ? "Not quite right? Add your own" : "Add a role"}</label>
        <div class="addrow"><input type="text" id="ownRole" placeholder="e.g. Product Analyst" maxlength="80" autocomplete="off"><button class="btn" data-act="add-role">Add</button></div></div>
      <div class="rowx"><button class="btn" data-go="cv">Back</button><button class="btn primary" data-act="roles-next">Continue</button>${err ? `<span class="err" role="alert">${esc(err)}</span>` : ""}</div>
    </div>${profileCard() || `<div class="panel"><h3>Tip</h3><div class="kv"><p>Mix exact titles ("Financial Analyst") with ones you'd stretch for. Different titles give a wider, better search than versions of the same one.</p></div></div>`}</div>`;
}

// Step 3: experience. One tap; the CV's reading is pre-selected.
const LEVELS = [["intern", "Student or intern", "Still studying, or looking for an internship"], ["entry", "Entry level", "Graduate, or up to about 2 years of work"], ["mid", "Mid level", "Roughly 2 to 6 years"], ["senior", "Senior", "6 years or more, or leading others"]];
function expView() {
  const fromCv = profile && ({ "Student or intern": "intern", "Entry level": "entry", "Mid level": "mid", "Senior": "senior" })[profile.level];
  return stepsBar(3) + `<h2>What's your experience?</h2><p class="lead tight">This decides which level of job you see.${fromCv ? " Your CV reads as " + esc(profile.level.toLowerCase()) + (profile.years ? " (" + esc(profile.years) + ")" : "") + ", so that is selected. Change it if it's wrong." : ""}</p>
  <div class="two"><div class="card">
      <div class="opts" role="group" aria-label="Experience">${LEVELS.map(([k, t, d]) => `<button class="opt ${form.level === k ? "on" : ""}" data-level="${k}" aria-pressed="${form.level === k}"><b>${t}</b><span>${d}</span></button>`).join("")}</div>
      <div class="rowx"><button class="btn" data-go="roles">Back</button><button class="btn primary" data-act="exp-next">Continue</button>${err ? `<span class="err" role="alert">${esc(err)}</span>` : ""}</div>
    </div>${profileCard()}</div>`;
}

// Step 4: how they want to work, and where.
const MODES = [["remote", "Remote", "Work from home"], ["hybrid", "Hybrid", "Some days in the office"], ["onsite", "On-site", "At the workplace"]];
function placeView() {
  const remoteOnly = form.modes.length === 1 && form.modes[0] === "remote";
  return stepsBar(4) + `<h2>How and where do you want to work?</h2><p class="lead tight">Pick every way of working you'd accept, then tell us the place.</p>
  <div class="two"><div class="card">
      <div class="field first"><span class="label">Way of working · pick one or more</span>
        <div class="opts three" role="group" aria-label="Way of working">${MODES.map(([k, t, d]) => `<button class="opt ${form.modes.includes(k) ? "on" : ""}" data-mode="${k}" aria-pressed="${form.modes.includes(k)}"><b>${t}</b><span>${d}</span></button>`).join("")}</div></div>
      <div class="field"><label class="label" for="city">${remoteOnly ? "Where do you live?" : "Where do you want to work?"}</label>
        <input type="text" id="city" value="${esc(form.city)}" placeholder="City and country, e.g. Barcelona, Spain" maxlength="60" autocomplete="off">
        <p class="note mt6">${remoteOnly ? "Used to show only remote jobs open to people living there. Leave it empty to see remote jobs from everywhere." : form.modes.includes("remote") ? "You'll see jobs in that city and country, plus remote jobs open to people living there." : "You'll see jobs in that city and country."}</p></div>
      <div class="rowx"><button class="btn" data-go="exp">Back</button><button class="btn primary" data-act="search" ${busy ? "disabled" : ""}>${busy === "search" ? `<span class="spinner"></span> Starting…` : "Search for my matches"}</button>${err ? `<span class="err" role="alert">${esc(err)}</span>` : ""}</div>
    </div>
    <div class="panel"><span class="label">Your search so far</span><div class="kv">
      <div><span class="label">Roles</span><div class="chips">${form.roles.map(r => `<span class="chip">${esc(r)}</span>`).join("")}</div></div>
      <div><span class="label">Experience</span><p>${esc((LEVELS.find(l => l[0] === form.level) || ["", "Any level"])[1])}</p></div></div></div></div>`;
}

function progressView() {
  const s = search, p = s.progress || { done: 0, total: 1, seen: 0, shortlisted: 0 };
  const label = s.status === "error" ? "The search stopped" : s.phase === "collect" ? "Reading job sources" : "Scoring your shortlist";
  return stepsBar(5) + `<h2>Searching for you</h2><p class="lead tight">${(s.categories || []).length ? "Opening only the " + esc(s.categories.slice(0, 5).join(", ")) + " jobs. " : ""}This usually takes under a minute. Keep the page open and your matches will appear by themselves.</p>
  <div class="two"><div class="card"><span class="label">Status</span>
      <h3 class="mt8">${s.status === "error" || err ? "" : `<span class="spinner"></span> `}${esc(label)}</h3>
      <progress value="${p.done}" max="${p.total}" aria-label="Search progress">${Math.round(100 * p.done / p.total)}%</progress>
      <div class="stats"><div class="stat"><b>${p.done}/${p.total}</b><span>steps done</span></div><div class="stat"><b>${p.seen}</b><span>${p.onFile > p.seen ? "jobs opened of " + p.onFile : "jobs read"}</span></div><div class="stat"><b>${p.shortlisted || "…"}</b><span>shortlisted</span></div></div>
      <div class="srcs">${(s.sources || []).map(x => `<div class="srcrow"><span>${esc(x.name)}</span><span>${x.id === "boards" ? (x.pages || 0) + " companies · " : ""}${x.found} ${x.id === "boards" ? "jobs" : "leads"}${x.failed ? " · " + x.failed + " failed" : ""}</span></div>`).join("")}</div>
      ${err || s.status === "error" ? `<div class="rowx"><span class="err" role="alert">${esc(err || s.message)}</span>${s.status === "error" ? `<button class="btn" data-go="roles">Start again</button>` : `<button class="btn" data-act="resume">Try again</button>`}</div>` : ""}
    </div>${profileCard()}</div>`;
}

function jobCard(j) {
  const url = safeUrl(j.url), src = clean(j.source, 60), srcUrl = safeUrl(j.sourceUrl);
  const quals = arr(j.pros, 4, 120).map(x => `<li class="yes">${esc(x)}</li>`).join("") + arr(j.flags, 4, 120).map(x => `<li class="no">${esc(x)}</li>`).join("");
  return `<article class="card job"><div class="jl">
      <div class="jhead"><div class="ava">${esc((clean(j.company, 60) || "?").charAt(0).toUpperCase())}</div><div><h3>${esc(clean(j.title, 140))}</h3><div class="co">${esc(clean(j.company, 80))}</div></div></div>
      <div class="chips mt16">${[j.location, j.pay, ago(j.posted) ? "Posted " + ago(j.posted) : ""].map(x => clean(x, 70)).filter(Boolean).map(x => `<span class="chip">${esc(x)}</span>`).join("")}</div>
      <div class="rowx">${url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">Open the ad &nearr;</a>` : `<span class="note">No link was saved for this one.</span>`}</div>
      <div class="label src">${j.direct ? "Direct link to the company's own job page" : src ? "via " + (srcUrl ? `<a href="${esc(srcUrl)}" target="_blank" rel="noopener noreferrer">${esc(src)}</a>` : esc(src)) + " (job board)" : ""}</div></div>
    <div class="panel"><h3>Why this fits</h3><p class="why-text">${esc(clean(j.why, 400))}</p>${quals ? `<ul class="quals">${quals}</ul>` : ""}${pill(Math.max(0, Math.min(100, Math.round(Number(j.fit) || 0))))}</div></article>`;
}

// Good matches as cards; anything under the bar is folded away so it does not pad the list.
function jobsHtml() {
  // At least ten cards are shown when the search found that many, even if some fall under the bar; the rest fold away.
  const list = filterJobs(sortedResults()), cut = Math.max(list.filter(j => j.fit >= STRONG).length, Math.min(MIN_SHOWN, list.length));
  const strong = list.slice(0, cut), weak = list.slice(cut);
  if (!list.length) return sortedResults().length ? `<p class="note">Nothing matches that filter.</p>` : "";
  return strong.map(jobCard).join("") + (weak.length ? `<details class="weak"${strong.length ? "" : " open"}><summary>${weak.length} weaker match${weak.length === 1 ? "" : "es"}: a real obstacle on each, shown for completeness</summary>${weak.map(jobCard).join("")}</details>` : "");
}
const sortedResults = () => (search && Array.isArray(search.results) ? search.results : []).filter(j => j && j.title);
const filterJobs = all => all.filter(j => !q || (j.title + " " + (j.company || "") + " " + (j.location || "")).toLowerCase().includes(q.toLowerCase()));

function resultsView() {
  const all = sortedResults(), over = search.locked || trialOver();
  const total = search.count != null ? search.count : all.length;
  const n = over ? total : Math.max(all.filter(j => j.fit >= STRONG).length, Math.min(MIN_SHOWN, all.length)), weakN = over ? 0 : all.length - n;
  const head = `<div class="rhead"><div><h2>${n} match${n === 1 ? "" : "es"} for you</h2><p class="lead sm">${n ? "Ranked by how well each one fits your CV, your roles and where you can work." : weakN ? "Nothing fits well right now. The closest ones are listed under weaker matches." : esc(search.message || "Nothing fits yet. Try wider roles.")}</p></div>
    <div class="rowx flat">${!over ? `<button class="btn" data-go="roles" ${trial.searchesLeft > 0 ? "" : "disabled"}>Change my search</button>` : ""}</div></div>
    ${!over && me && !search.usedAi && n ? `<div class="banner">These scores come from keyword matching only, because AI scoring is not switched on for this site.</div>` : ""}
    ${!over && all.length > 4 ? `<input type="text" id="q" class="filter" value="${esc(q)}" placeholder="Filter by title, company or place" aria-label="Filter matches">` : ""}`;
  if (!over) return head + `<div id="jobs">${jobsHtml()}</div><p class="note mt8">${trial.searchesLeft} search${trial.searchesLeft === 1 ? "" : "es"} left in your free trial.</p>`;
  return head + `<div class="lock"><div class="blur" aria-hidden="true">${all.slice(0, 3).map(j => jobCard({ title: j.title, company: "Company name", location: "Location", fit: j.fit, why: "Join the waitlist to see why this role fits you and to open the ad.", pros: ["Matches your profile"], flags: [] })).join("") || `<div class="card blank"></div>`}</div>
    <div class="gate"><div class="card"><span class="label">Free trial ended</span><h3 class="mt8">Keep your matches coming</h3>
      <p class="note big">Your two free days are up${n ? ", and your " + n + " matches are saved" : ""}. Paid access isn't open yet. Leave your email and you'll be first to get it.</p>
      ${waitlist ? `<p class="okline">You're on the waitlist as ${esc(waitlist)}.</p>` : `<form id="wlForm"><input type="email" id="wlEmail" required placeholder="you@example.com" aria-label="Email address" autocomplete="email"><button class="btn primary" ${busy === "wl" ? "disabled" : ""}>Join the waitlist</button></form>${err ? `<p class="err mt10" role="alert">${esc(err)}</p>` : ""}`}
    </div></div></div>`;
}

function render() {
  let html;
  if (view !== "home" && !ready) html = `<div class="card mt44"><h3><span class="spinner"></span> Loading…</h3></div>`;
  else if (view !== "home" && !me) html = `<div class="card mt44"><h3>Job Radar can't reach its server</h3><p class="note big mt8">Check your connection and reload the page.</p></div>`;
  else html = view === "cv" ? cvView() : view === "roles" ? rolesView() : view === "exp" ? expView() : view === "place" ? placeView() : view === "progress" ? progressView() : view === "results" ? resultsView() : homeView();
  $("app").innerHTML = html;
  document.body.classList.toggle("is-home", view === "home");
  fx();
  const low = trial.startedAt && trial.endsAt - Date.now() < 6 * 36e5;
  $("barRight").innerHTML = `<span class="trial ${low ? "low" : ""}">${esc(trialText())}</span>` + (view === "home" ? `<button class="btn primary" data-go="start">${search ? "My matches" : "Find my matches"}</button>` : "");
}

function go(v) {
  err = "";
  if (v === "start") v = !search ? (profile ? "roles" : "cv") : search.status === "running" ? "progress" : "results";
  if (["roles", "exp", "place", "cv"].includes(v) && trialOver() && search) v = "results";
  if ((v === "exp" || v === "place") && form.roles.length < MIN_ROLES) v = profile ? "roles" : "cv";
  view = v; render(); window.scrollTo(0, 0);
  if (v === "progress") runSteps();
}

/* ---------- CV reading (in the browser; the file itself never leaves the device) ---------- */
function loadPdfJs() {
  return new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve();
    const s = document.createElement("script"); s.src = "/lib/pdf.min.js"; s.onload = resolve; s.onerror = () => reject(new Error("nopdf")); document.head.appendChild(s);
  });
}
const b64 = buf => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
// A .docx is a zip; the text lives in word/document.xml. Read just that one entry.
async function docxText(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf);
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("docx");
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
  for (let i = 0; i < n && v.getUint32(p, true) === 0x02014b50; i++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    if (name === "word/document.xml") {
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), raw = u.subarray(start, start + size);
      const xml = method === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
      const ta = document.createElement("textarea");
      ta.innerHTML = xml.replace(/<\/w:p>/g, "\n").replace(/<w:tab\/>/g, " ").replace(/<[^>]+>/g, "");
      return ta.value;
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error("docx");
}
async function readFile(f) {
  err = "";
  if (!f) return;
  if (f.size > 10 * 1024 * 1024) { err = "That file is over 10 MB. Paste the text instead."; return render(); }
  const isPdf = /\.pdf$/i.test(f.name) || f.type === "application/pdf", isImg = /^image\/(png|jpeg)$/.test(f.type) || /\.(png|jpe?g)$/i.test(f.name);
  cvFile = null;
  try {
    if (/\.txt$/i.test(f.name) || f.type === "text/plain") cvText = (await f.text()).slice(0, 30000);
    else if (/\.docx$/i.test(f.name)) { cvText = (await docxText(await f.arrayBuffer())).replace(/[ \t]+/g, " ").trim().slice(0, 30000); if (cvText.length < 200) throw new Error("empty"); }
    else if (isPdf || isImg) {
      const buf = await f.arrayBuffer(); let text = "";
      if (isPdf) try {
        await loadPdfJs();
        pdfjsLib.GlobalWorkerOptions.workerSrc = "/lib/pdf.worker.min.js";
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise;
        for (let i = 1; i <= Math.min(pdf.numPages, 8); i++) { const c = await (await pdf.getPage(i)).getTextContent(); text += c.items.map(x => x.str).join(" ") + "\n"; }
        text = text.replace(/[ \t]+/g, " ").trim().slice(0, 30000);
      } catch (e) { text = ""; }
      if (text.length >= 200) cvText = text;
      else { // no text layer: a scan or a photo. The file itself is sent for the AI to read.
        if (f.size > 4 * 1024 * 1024) throw new Error("bigscan");
        cvText = ""; cvFile = { type: isPdf ? "application/pdf" : /png$/i.test(f.name) || f.type === "image/png" ? "image/png" : "image/jpeg", data: b64(buf) };
      }
    } else throw new Error("type");
    cvName = f.name;
  } catch (e) {
    cvFile = null;
    err = e.message === "bigscan" ? "This looks like a scan and it is over 4 MB. Use a smaller file or paste your CV text." : e.message === "type" ? "Please use a PDF, Word (.docx), TXT, PNG or JPG file, or paste the text." : "That file couldn't be read. Paste your CV text instead.";
  }
  render();
}

async function cvNext() {
  const ta = $("cvText"); if (ta) cvText = ta.value.trim().slice(0, 30000);
  if (cvText.length >= 300) cvFile = null;
  if (!cvFile && cvText.length < 300) { err = "Add your CV first: upload a file or paste at least a few paragraphs."; return render(); }
  err = ""; busy = "cv"; render();
  try { const r = await api("/api/profile", "POST", cvFile ? { file: cvFile } : { cvText }); profile = r.profile; profileAi = r.ai !== false; form.roles = profile.suggestedRoles.slice(0, MAX_ROLES); if (profile.location) form.city = profile.location; form.level = ({ "Student or intern": "intern", "Entry level": "entry", "Mid level": "mid", "Senior": "senior" })[profile.level] || ""; busy = ""; view = "roles"; render(); window.scrollTo(0, 0); }
  catch (e) { busy = ""; err = e.message; if (e.code === "trial_over") { await refresh(); view = search ? "results" : "home"; } render(); }
}

/* ---------- search ---------- */
function pullForm() {
  if ($("city")) form.city = clean($("city").value, 60);
}
function rolesNext() {
  addOwn(true);
  if (form.roles.length < MIN_ROLES) { err = "Pick at least three roles so the search has enough to go on."; return render(); }
  go("exp");
}
function expNext() {
  if (!form.level) { err = "Pick the one closest to you."; return render(); }
  go("place");
}
// Tap a role chip: add it, or remove it if it is already picked.
function togglePick(r) {
  pullForm(); err = "";
  const i = form.roles.findIndex(x => sameRole(x, r));
  if (i >= 0) form.roles.splice(i, 1);
  else if (form.roles.length >= MAX_ROLES) err = "Five is the limit. Remove one first.";
  else form.roles.push(r);
  render();
}
// Add whatever is typed in the "your own" box. quiet = called on search, so an empty box is fine.
function addOwn(quiet) {
  const box = $("ownRole"), r = box ? clean(box.value, 80).replace(/[<>]/g, "") : "";
  pullForm(); err = "";
  if (r.length < 2) { if (!quiet) { err = "Type a job title first."; render(); } return; }
  if (form.roles.some(x => sameRole(x, r))) { if (!quiet) render(); return; }
  if (form.roles.length >= MAX_ROLES) { if (!quiet) { err = "Five is the limit. Remove one first."; render(); } return; }
  form.roles.push(r);
  if (!quiet) { render(); const nb = $("ownRole"); if (nb) nb.focus(); }
}
async function startSearch() {
  pullForm();
  addOwn(true);
  const roles = form.roles.map(r => clean(r, 80)).filter(Boolean);
  if (roles.length < MIN_ROLES) { err = "Pick at least three roles so the search has enough to go on."; return render(); }
  if (!form.modes.length) { err = "Pick at least one way of working."; return render(); }
  const remoteOnly = form.modes.length === 1 && form.modes[0] === "remote";
  if (!remoteOnly && !form.city) { err = "Tell us where you want to work, for example: Barcelona, Spain."; return render(); }
  err = ""; busy = "search"; render();
  try {
    const r = await api("/api/search", "POST", { roles, modes: form.modes, city: form.city, level: form.level || "any" });
    search = r.search; trial = r.trial; busy = ""; q = ""; stepFails = 0; go("progress");
  } catch (e) { busy = ""; err = e.message; if (e.code === "trial_over") { await refresh(); view = search ? "results" : "home"; } render(); }
}

// Drive the search forward one step at a time until it finishes.
async function runSteps() {
  if (stepping || !search || search.status !== "running") return;
  stepping = true;
  while (search && search.status === "running" && view === "progress") {
    try {
      const r = await api("/api/search/" + search.id + "/step", "POST", {});
      search = r.search; if (r.trial) trial = r.trial; stepFails = 0; err = "";
      if (r.busy) await new Promise(res => setTimeout(res, 1500));
    } catch (e) {
      if (++stepFails >= 4) { err = "The connection keeps dropping. Check your internet and try again."; break; }
      await new Promise(res => setTimeout(res, 1200 * stepFails));
    }
    if (view === "progress") render();
  }
  stepping = false;
  if (search && search.status === "done" && view === "progress") { view = "results"; render(); window.scrollTo(0, 0); }
  else if (view === "progress") render();
}

async function joinWaitlist(email) {
  err = ""; busy = "wl"; render();
  try { const r = await api("/api/waitlist", "POST", { email }); waitlist = r.email; } catch (e) { err = e.message; }
  busy = ""; render();
}

async function eraseAll() {
  const box = $("app");
  box.innerHTML = `<div class="card mt44"><h3>Delete everything Job Radar has about you?</h3><p class="note big mt8">This removes your profile, your searches and your waitlist email. It can't be undone.</p><div class="rowx"><button class="btn primary" data-act="erase-yes">Yes, delete it all</button><button class="btn" data-go="home">Keep it</button></div></div>`;
  window.scrollTo(0, 0);
}
async function eraseConfirmed() {
  try { await api("/api/me", "DELETE"); } catch (e) {}
  cvText = ""; cvName = ""; cvFile = null; profile = null; search = null; waitlist = ""; form = { roles: [], modes: ["remote", "hybrid", "onsite"], city: "", level: "" };
  await refresh(); view = "home"; render();
  $("app").insertAdjacentHTML("afterbegin", `<div class="banner mt18" role="status">Your data has been deleted.</div>`);
}

async function refresh() {
  try {
    me = await api("/api/me");
    trial = me.trial; waitlist = me.waitlist || ""; if (me.profile) profile = me.profile; search = me.search || null;
    if (search && !form.roles.length) form = { roles: arr(search.roles, 5, 80), modes: Array.isArray(search.modes) && search.modes.length ? search.modes.filter(x => ["remote", "hybrid", "onsite"].includes(x)) : ["remote", "hybrid", "onsite"], city: search.city || "", level: search.level && search.level !== "any" ? search.level : "" };
    $("credits").innerHTML = (me.credits || []).length ? "Job data: " + me.credits.map(c => `<a href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener noreferrer">${esc(c.name)}</a>`).join(", ") + "." : "";
  } catch (e) { me = null; }
}

/* ---------- events ---------- */
document.addEventListener("click", e => {
  const g = e.target.closest("[data-go]"); if (g) { pullForm(); return go(g.dataset.go); }
  const a = e.target.closest("[data-act]");
  if (a) { const act = a.dataset.act; if (act === "cv-next") cvNext(); if (act === "search") startSearch(); if (act === "add-role") addOwn(false); if (act === "roles-next") rolesNext(); if (act === "exp-next") expNext(); if (act === "resume") { err = ""; stepFails = 0; render(); runSteps(); } if (act === "erase") eraseAll(); if (act === "erase-yes") eraseConfirmed(); return; }
  const pk = e.target.closest("[data-pick]"); if (pk) return togglePick(pk.dataset.pick);
  const lv = e.target.closest("[data-level]"); if (lv) { form.level = lv.dataset.level; err = ""; return render(); }
  const md = e.target.closest("[data-mode]"); if (md) { pullForm(); const k = md.dataset.mode, i = form.modes.indexOf(k); if (i >= 0) form.modes.splice(i, 1); else form.modes.push(k); err = ""; render(); }
});
document.addEventListener("change", e => { if (e.target.id === "file") readFile(e.target.files[0]); });
document.addEventListener("input", e => { if (e.target.id === "q") { q = e.target.value; const box = $("jobs"); if (box) box.innerHTML = jobsHtml(); } });
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id === "ownRole") { e.preventDefault(); addOwn(false); } });
document.addEventListener("submit", e => { e.preventDefault(); if (e.target.id === "wlForm") joinWaitlist($("wlEmail").value); });
document.addEventListener("dragover", e => { const d = e.target.closest && e.target.closest("#drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
document.addEventListener("dragleave", e => { const d = e.target.closest && e.target.closest("#drop"); if (d) d.classList.remove("over"); });
document.addEventListener("drop", e => { const d = e.target.closest && e.target.closest("#drop"); if (d) { e.preventDefault(); readFile(e.dataTransfer.files[0]); } });
setInterval(() => { const el = document.querySelector(".trial"); if (el) el.textContent = trialText(); if (view === "results" && trialOver() && !document.querySelector(".lock")) refresh().then(render); }, 30000);

/* ---------- boot ---------- */
render();
refresh().then(() => { ready = true; render(); });
