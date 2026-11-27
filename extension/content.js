(() => {
  if (window.__jobRadar) return; window.__jobRadar = true;
  const { clean, esc } = JR;
  const send = msg => new Promise(res => { try { chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; res(r || {}); }); } catch (e) { res({}); } });
  const isTop = window.top === window;

  /* ---------- 1. Hand-off to the Job Radar board ---------- */
  if (document.querySelector('meta[name="job-radar-board"]')) {
    const parents = Array.from(location.ancestorOrigins || []);
    if (!parents.some(o => JR.BOARD_PARENTS.includes(o))) return;
    let ready = false, timer = null; const tried = new Set();
    const push = async () => {
      if (!ready) return;
      const r = await send({ type: "UNSYNCED" });
      const fresh = (r.jobs || []).filter(j => !tried.has(j.id));
      if (!fresh.length) return;
      fresh.forEach(j => tried.add(j.id));
      window.postMessage({ source: "jr-ext", type: "JOBS", jobs: fresh.map(j => ({ id: j.id, title: j.title, company: j.company, location: j.location, url: j.url, fit: j.fit, pros: j.pros, flags: j.flags, site: j.site, desc: j.desc || "", posted: j.posted || "", deadline: j.deadline || "" })) }, "*");
    };
    window.addEventListener("message", e => {
      if (e.source !== window || !e.data || e.data.source !== "jr-page") return;
      if (e.data.type === "READY") { ready = true; push(); }
      if (e.data.type === "SAVED" && Array.isArray(e.data.ids)) send({ type: "SYNCED", ids: e.data.ids.slice(0, 100) });
    });
    chrome.storage.onChanged.addListener(ch => { if (ch.jobs) { clearTimeout(timer); timer = setTimeout(push, 1500); } });
    window.postMessage({ source: "jr-ext", type: "HELLO" }, "*");
    return;
  }

  /* ---------- 2. Page scanner ---------- */
  const host = location.hostname.replace(/^www\./, "");
  const ATS = /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|teamtailor\.com|recruitee\.com|personio\.(de|com)|bamboohr\.com|factorialhr\.com|factorial\.com|breezy\.hr|join\.com)$/i;
  const JOB_SITES = /(linkedin\.com|venturecapitalcareers\.com|welcometothejungle\.com|wellfound\.com|otta\.com|indeed\.[a-z.]+|glassdoor\.[a-z.]+|startup\.jobs|workinstartups\.com|ycombinator\.com|jobteaser\.com|eurotechjobs\.com|efinancialcareers\.[a-z.]+|jobgether\.com|remoteok\.com|weworkremotely\.com|remotive\.com)$/i;
  const JOB_PATH = /\/(jobs?|careers?|vacanc(y|ies)|openings?|positions?|join(-us)?|work-with-us|internships?|opportunit(y|ies))(\/|$|\?|\.)/i;
  if (!isTop && !ATS.test(host)) return;

  const ROLE_WORD = /(intern|analyst|associate|manager|specialist|coordinator|officer|consultant|trainee|graduate|fellow|assistant|strategist|researcher|operations|strategy|venture|investment|product|partnerships|chief of staff|founder|business|growth|marketing|finance|engineer|developer|designer|lead|director|head of|scientist|recruiter|executive|representative|advisor|student)/i;
  const siteName = () => clean((document.querySelector('meta[property="og:site_name"]') || {}).content, 80) || host.split(".").slice(-2, -1)[0].replace(/^\w/, c => c.toUpperCase());
  const text = el => el ? clean(el.innerText || el.textContent, 400) : "";
  const strip = html => { const d = document.createElement("div"); d.innerHTML = String(html || "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, ""); return clean(d.textContent, 6000); };

  function fromJsonLd() {
    const out = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
      let data; try { data = JSON.parse(s.textContent); } catch (e) { return; }
      const walk = n => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach(walk);
        if (n["@graph"]) walk(n["@graph"]);
        const type = [].concat(n["@type"] || []);
        if (!type.includes("JobPosting") || !n.title) return;
        const locs = [].concat(n.jobLocation || []).map(l => { const a = (l && l.address) || {}; return typeof a === "string" ? a : [a.addressLocality, a.addressRegion, typeof a.addressCountry === "object" ? a.addressCountry.name : a.addressCountry].filter(Boolean).join(", "); }).filter(Boolean);
        const remote = /TELECOMMUTE/i.test(String(n.jobLocationType || ""));
        out.push({ title: clean(n.title, 160), company: clean((n.hiringOrganization || {}).name, 100) || siteName(), location: (remote ? "Remote" + (locs.length ? " · " : "") : "") + locs.slice(0, 2).join(" / "), remote, url: n.url && /^https?:/.test(n.url) && !isTop ? n.url : location.href, desc: strip(n.description), posted: clean(n.datePosted, 30), deadline: clean(n.validThrough, 30) });
      };
      walk(data);
    });
    return out;
  }

  // LinkedIn is only ever read from the page Artem has open: no extra requests, no clicking, no paging.
  function fromLinkedIn() {
    const out = [], done = new Set();
    document.querySelectorAll('a[href*="/jobs/view/"]').forEach(a => {
      const id = (a.href.match(/\/jobs\/view\/(?:[^/?]*-)?(\d{6,})/) || [])[1]; if (!id || done.has(id)) return;
      const card = a.closest("li, [data-job-id], [data-occludable-job-id], .job-card-container, .base-card, article") || a.parentElement; if (!card) return;
      const t = card.querySelector(".job-card-list__title, .job-card-container__link, .base-search-card__title, .artdeco-entity-lockup__title") || a;
      const title = clean((t.getAttribute("aria-label") || text(t)).split("\n")[0], 160).replace(/\s+with verification$/i, "");
      if (!title) return;
      // Company and place: named classes when LinkedIn still uses them, otherwise the lines of text under the title
      const lines = (card.innerText || "").split("\n").map(x => clean(x, 120)).filter(x => x && x.toLowerCase() !== title.toLowerCase() && !/with verification$/i.test(x));
      const company = text(card.querySelector(".job-card-container__primary-description, .artdeco-entity-lockup__subtitle, .base-search-card__subtitle")) || lines[0] || "";
      const place = text(card.querySelector(".job-card-container__metadata-item, .job-card-container__metadata-wrapper, .artdeco-entity-lockup__caption, .job-search-card__location")) || lines.find(x => x !== company && /\((remote|hybrid|on-?site)\)|,/i.test(x)) || "";
      const time = card.querySelector("time");
      done.add(id);
      out.push({ title, company, location: place, url: "https://www.linkedin.com/jobs/view/" + id + "/", posted: (time && (time.getAttribute("datetime") || JR.relDate(text(time)))) || JR.relDate(card.innerText || "") });
    });
    // The job he has clicked on: the panel on the right holds the full ad, which is what the rules need.
    const d = document.querySelector('#job-details, .jobs-description__content, .show-more-less-html__markup, [class*="jobs-description-content"], [class*="jobs-box__html-content"]');
    const h = document.querySelector('.job-details-jobs-unified-top-card__job-title, .top-card-layout__title, [class*="unified-top-card__job-title"], .jobs-details h1, .jobs-search__job-details h1');
    const id = (location.href.match(/currentJobId=(\d+)/) || location.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/) || [])[1];
    if (d && h && id) {
      const top = text(document.querySelector('.job-details-jobs-unified-top-card__primary-description-container, [class*="unified-top-card__primary-description"], [class*="unified-top-card__tertiary-description"], .topcard__flavor-row'));
      const pills = text(document.querySelector('.job-details-fit-level-preferences, [class*="job-insight"], [class*="fit-level-preferences"]'));
      const place = clean(top.split("·")[0], 80) + (/\b(remote|hybrid|on-?site)\b/i.test(pills + " " + top) ? " (" + (pills + " " + top).match(/\b(remote|hybrid|on-?site)\b/i)[1] + ")" : "");
      out.push({ title: text(h), company: text(document.querySelector('.job-details-jobs-unified-top-card__company-name, [class*="unified-top-card__company-name"], .topcard__org-name-link')), location: place, url: "https://www.linkedin.com/jobs/view/" + id + "/", desc: clean(d.innerText, 6000), posted: JR.relDate(top) });
    }
    return out;
  }

  function fromBoards() {
    const out = [];
    document.querySelectorAll(".posting").forEach(p => { const a = p.querySelector("a.posting-title, a[href]"); if (a) out.push({ title: text(p.querySelector('[data-qa="posting-name"], h5')), company: siteName(), location: text(p.querySelector(".location, .sort-by-location")), context: text(p.querySelector(".posting-categories")), url: a.href }); });
    document.querySelectorAll(".opening, tr.job-post").forEach(p => { const a = p.querySelector("a[href]"); if (a) out.push({ title: text(a.querySelector("p, .body--medium") || a).split("\n")[0], company: siteName(), location: text(p.querySelector(".location, .body__secondary, .body--metadata")), url: a.href }); });
    return out;
  }

  // Any other careers page: links that look like job titles.
  function fromLinks() {
    const out = [];
    document.querySelectorAll("a[href]").forEach(a => {
      let u; try { u = new URL(a.href, location.href); } catch (e) { return; }
      if (!/^https?:$/.test(u.protocol)) return;
      const lines = (a.innerText || "").split("\n").map(x => clean(x, 200)).filter(Boolean);
      const head = a.querySelector("h1,h2,h3,h4,h5,strong,[class*='title' i]");
      const okTitle = x => x && x.length >= 6 && x.length <= 110 && x.split(" ").length <= 14 && ROLE_WORD.test(x);
      const title = clean(head && okTitle(clean(head.innerText, 160)) ? head.innerText : lines.slice(0, 4).find(okTitle), 160);
      if (!okTitle(title)) return;
      const jobLink = JOB_PATH.test(u.pathname) || /(job|career|position|opening|posting|vacanc|role)/i.test(u.pathname + u.search) || ATS.test(u.hostname);
      if (!jobLink) return;
      if (/^(view|see|browse|all|open|our|search|find|explore|apply|join|post|careers?|jobs?)\b/i.test(title) && title.split(" ").length <= 4) return;
      // Context for location: the card itself if the link wraps a whole card, otherwise its small parent box.
      let parts;
      if (lines.length >= 3) parts = lines;
      else {
        let box = a;
        for (let i = 0; i < 3 && box.parentElement; i++) { const p = box.parentElement; if ((p.innerText || "").length > 500 || p.querySelectorAll("a[href]").length > 4) break; box = p; }
        parts = (box.innerText || "").split("\n").map(x => clean(x, 200)).filter(Boolean);
      }
      parts = parts.filter(x => x !== title);
      const ctx = clean(parts.join(" | "), 240);
      const loc = parts.find(x => x.length <= 80 && (JR.REMOTE.test(x) || /\((on-?site|hybrid|remote)\)/i.test(x) || /^[A-Z][A-Za-zÀ-ÿ .'-]{1,28},\s?[A-Z]/.test(x)));
      const m = loc ? [0, loc] : null;
      const slug = (u.pathname.match(/\/(?:compan(?:y|ies)|organizations)\/([^/]+)/) || [])[1];
      const company = slug ? decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : siteName();
      out.push({ title, company, location: m ? clean(m[1], 80) : "", context: ctx, url: u.href });
    });
    return out;
  }

  // Open a matching job's own page quietly and pull the ad text, so it can be scored properly.
  let enriched = 0;
  async function readAd(job) {
    let u; try { u = new URL(job.url); } catch (e) { return; }
    if (u.origin !== location.origin || u.hostname.endsWith("linkedin.com") || job.url === JR.canonUrl(location.href)) return;
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(job.url, { credentials: "include", signal: ctl.signal }); clearTimeout(to);
      if (!res.ok) return;
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      let desc = "";
      doc.querySelectorAll('script[type="application/ld+json"]').forEach(s => { try { const walk = n => { if (!n || typeof n !== "object") return; if (Array.isArray(n)) return n.forEach(walk); if (n["@graph"]) walk(n["@graph"]); if ([].concat(n["@type"] || []).includes("JobPosting") && n.description && !desc) desc = strip(n.description); }; walk(JSON.parse(s.textContent)); } catch (e) {} });
      if (!desc) {
        doc.querySelectorAll("script,style,noscript,nav,header,footer,svg,form").forEach(x => x.remove());
        const main = doc.querySelector("main, article, [role='main']") || doc.body;
        const body = clean(main ? main.textContent : "", 6000);
        const meta = clean((doc.querySelector('meta[property="og:description"], meta[name="description"]') || {}).content, 1500);
        desc = body.length > 400 ? body : clean(meta + " " + body, 6000);
      }
      if (desc.length > 80) job.desc = desc;
    } catch (e) {}
  }

  const seen = new Map(); // id -> scored job
  let settings = null, forced = false, hidden = false, totalScanned = 0;

  let scanning = false, again = false;
  async function scan() {
    if (scanning) { again = true; return; }
    scanning = true;
    try { await scanOnce(); } finally { scanning = false; if (again) { again = false; later(1500); } }
  }
  async function scanOnce() {
    settings = settings || await JR.getSettings();
    const ld = fromJsonLd();
    const known = JOB_SITES.test(host) || ATS.test(host) || JOB_PATH.test(location.pathname) || (settings.sites || []).includes(host);
    if (!ld.length && !known && !forced) return;
    let raw = ld.slice();
    if (host.endsWith("linkedin.com")) raw = raw.concat(fromLinkedIn());
    else raw = raw.concat(fromBoards(), fromLinks());
    const fresh = [], pageIds = new Set(), dropped = [];
    for (const r of raw) {
      const url = JR.canonUrl(r.url, location.href); const title = clean(r.title, 160);
      if (!url || !title) continue;
      const id = "ext-" + JR.hash(url);
      pageIds.add(id);
      const old = seen.get(id);
      if (old && (old.desc || !r.desc)) continue;
      const job = { id, title, company: clean(r.company, 100) || (old && old.company) || siteName(), location: clean(r.location, 100) || (old && old.location) || "", context: clean(r.context, 240), url, desc: r.desc || "", remote: r.remote, posted: r.posted || (old && old.posted) || "", deadline: r.deadline || "", site: host };
      Object.assign(job, JR.score(job, settings));
      if (old && old.fit >= settings.minScore && job.fit < settings.minScore) dropped.push(id); // the full ad ruled it out
      delete job.context;
      seen.set(id, job); fresh.push(job);
    }
    totalScanned = seen.size;
    // Read the full ad for anything close to the bar, score again with it, and only then decide.
    const near = fresh.filter(j => j.fit >= settings.minScore - 20 && !j.blocked && !j.old && !j.tooSenior);
    if (isTop) draw();
    for (const j of near.sort((a, b) => b.fit - a.fit)) {
      if (j.desc || enriched >= 20) continue;
      enriched++; await readAd(j); if (j.desc) Object.assign(j, JR.score(j, settings)); await new Promise(r => setTimeout(r, 900));
    }
    const good = near.filter(j => j.fit >= settings.minScore);
    if (isTop) draw();
    if (dropped.length) await send({ type: "DROP", ids: dropped });
    if (fresh.length || forced) await send({ type: "FOUND", jobs: good, scanned: totalScanned });
  }

  /* ---------- 3. The little widget in the corner ---------- */
  let root = null, open = false;
  function draw() {
    const matches = [...seen.values()].filter(j => j.fit >= settings.minScore).sort((a, b) => b.fit - a.fit);
    if (hidden || (!matches.length && !forced)) { if (root) root.host.style.display = "none"; return; }
    if (!root) {
      const hostEl = document.createElement("div"); hostEl.id = "job-radar-widget";
      hostEl.style.cssText = "all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647;";
      root = hostEl.attachShadow({ mode: "open" });
      document.documentElement.appendChild(hostEl);
      root.addEventListener("click", e => {
        const act = e.target.closest("[data-act]"); if (!act) return;
        if (act.dataset.act === "toggle") { open = !open; draw(); }
        if (act.dataset.act === "hide") { hidden = true; draw(); }
        if (act.dataset.act === "board") send({ type: "OPEN_BOARD" });
      });
    }
    root.host.style.display = "";
    const rows = matches.slice(0, 25).map(j => `<a class="row" href="${esc(j.url)}" target="_blank" rel="noopener"><span class="sc ${j.fit >= 70 ? "hi" : ""}">${j.fit}</span><span class="tx"><b>${esc(j.title)}</b><i>${esc([j.company, j.location].filter(Boolean).join(" · "))}</i></span></a>`).join("");
    root.innerHTML = `<style>
      *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
      .pill{display:flex;align-items:center;gap:8px;background:#0f172a;color:#fff;border:0;border-radius:999px;padding:10px 16px 10px 12px;font-size:13px;font-weight:600;cursor:pointer;box-shadow:0 6px 24px rgba(15,23,42,.28);margin-left:auto}
      .dot{width:10px;height:10px;border-radius:50%;background:#2f5bff;box-shadow:0 0 0 3px rgba(47,91,255,.35)}
      .panel{width:340px;max-height:440px;display:flex;flex-direction:column;background:#fff;color:#0f172a;border-radius:18px;box-shadow:0 12px 40px rgba(15,23,42,.25);margin-bottom:10px;overflow:hidden;border:1px solid #e2e8f0}
      .head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 10px;font-size:15px;font-weight:700}
      .head small{display:block;font-weight:500;color:#64748b;font-size:12px;margin-top:2px}
      .x{border:0;background:#f1f5f9;border-radius:50%;width:26px;height:26px;cursor:pointer;color:#475569;font-size:14px}
      .list{overflow:auto;padding:0 8px 6px}
      .row{display:flex;gap:10px;align-items:flex-start;padding:9px 8px;border-radius:12px;text-decoration:none;color:inherit}
      .row:hover{background:#f4f6f9}
      .sc{flex:none;width:34px;height:34px;border-radius:10px;background:#eef2ff;color:#2f5bff;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center}
      .sc.hi{background:#2f5bff;color:#fff}
      .tx{display:flex;flex-direction:column;min-width:0}
      .tx b{font-size:13px;font-weight:600;line-height:1.3}
      .tx i{font-style:normal;font-size:12px;color:#64748b;margin-top:1px}
      .empty{padding:6px 16px 14px;font-size:13px;color:#64748b}
      .foot{padding:10px 12px 12px;border-top:1px solid #e2e8f0;display:flex;gap:8px;align-items:center;justify-content:space-between}
      .btn{white-space:nowrap;border:0;background:#0f172a;color:#fff;border-radius:999px;padding:8px 14px;font-size:12px;font-weight:600;cursor:pointer}
      .foot span{font-size:11px;color:#64748b}
    </style>
    ${open ? `<div class="panel"><div class="head"><div>Job Radar<small>${totalScanned} job${totalScanned === 1 ? "" : "s"} read on this page, ${matches.length} match${matches.length === 1 ? "es" : ""} you</small></div><button class="x" data-act="hide" title="Hide on this page">✕</button></div>
      ${matches.length ? `<div class="list">${rows}</div>` : `<div class="empty">Nothing on this page fits your criteria.</div>`}
      <div class="foot"><span>${matches.length ? "Saved. They reach your board when you open it." : ""}</span><button class="btn" data-act="board">Open my board</button></div></div>` : ""}
    <button class="pill" data-act="toggle"><span class="dot"></span>${matches.length ? matches.length + " match" + (matches.length === 1 ? "" : "es") : "No matches"}</button>`;
  }

  /* ---------- 4. Keep up with pages that load as you scroll ---------- */
  let t = null, rescans = 0, lastUrl = location.href;
  const later = ms => { clearTimeout(t); t = setTimeout(() => scan().catch(() => {}), ms); };
  new MutationObserver(muts => {
    if (muts.every(m => m.target.id === "job-radar-widget" || (m.target.closest && m.target.closest("#job-radar-widget")))) return;
    if (rescans++ < 60) later(1500);
  }).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(() => { if (location.href !== lastUrl) { lastUrl = location.href; rescans = 0; later(1200); } }, 1000);

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === "SCAN_NOW") { forced = true; hidden = false; open = true; settings = null; scan().then(() => reply({ scanned: totalScanned, matches: [...seen.values()].filter(j => j.fit >= settings.minScore).length })); return true; }
  });
  chrome.storage.onChanged.addListener(ch => { if (ch.settings) settings = null; });

  later(1200);
  // In a tab opened by "Run my searches": scroll down so lazy lists load.
  if (isTop) send({ type: "AM_I_RUNNER" }).then(r => {
    if (!r.runner) return;
    forced = true; let n = 0;
    const step = setInterval(() => { window.scrollTo(0, document.documentElement.scrollHeight); if (++n >= 5) { clearInterval(step); later(800); } }, 1500);
  });
})();
