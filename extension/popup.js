const $ = id => document.getElementById(id);
const say = (t, bad) => { $("msg").textContent = t || ""; $("msg").className = "msg" + (bad ? " bad" : ""); };
const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

async function refresh() {
  const [{ jobs = {}, lastRun, runState }, s] = await Promise.all([chrome.storage.local.get(["jobs", "lastRun", "runState"]), JR.getSettings()]);
  const all = Object.values(jobs).filter(j => j.fit >= s.minScore).sort((a, b) => b.foundAt - a.foundAt);
  $("n-found").textContent = all.length;
  $("n-wait").textContent = all.filter(j => !j.synced).length;
  $("run").textContent = runState && runState.running ? "Searching: " + (runState.now || "…") : `Search all ${(s.searches || []).length + (s.feedsOn !== false ? JR.FEEDS.length : 0) + (s.himalayasOn !== false ? 1 : 0)} sources now`;
  $("run").disabled = !!(runState && runState.running) || !((s.searches || []).length + (s.feedsOn !== false ? JR.FEEDS.length : 0) + (s.himalayasOn !== false ? 1 : 0));
  $("list").innerHTML = all.slice(0, 8).map(j => `<a class="row" href="${JR.esc(j.url)}" target="_blank" rel="noopener"><span class="sc ${j.fit >= 70 ? "hi" : ""}">${j.fit}</span><span class="tx"><b>${JR.esc(j.title)}</b><i>${JR.esc([j.company, j.location].filter(Boolean).join(" · "))}${j.synced ? " · on your board" : ""}</i></span></a>`).join("")
    || `<p class="empty">Nothing yet. Open a careers page and press "Scan this page".</p>`;
  $("sub").textContent = s.autoRun ? "Searches by itself once a day" : "Daily search is off";
  if (lastRun && lastRun.finishedAt && !$("msg").textContent) {
    const mins = Math.round((Date.now() - lastRun.finishedAt) / 60000);
    $("sub").textContent = `Last search run ${mins < 60 ? mins + " min" : Math.round(mins / 60) + " h"} ago: ${lastRun.added} new`;
  }
}

$("scan").onclick = async () => {
  const tab = await activeTab();
  if (!tab || !/^https?:/.test(tab.url || "")) return say("Open a careers page first.", true);
  say("Reading the page…");
  chrome.tabs.sendMessage(tab.id, { type: "SCAN_NOW" }, r => {
    if (chrome.runtime.lastError || !r) return say("Reload this page once, then press Scan again.", true);
    say(`${r.scanned} job${r.scanned === 1 ? "" : "s"} read, ${r.matches} match${r.matches === 1 ? "es" : ""} you.`);
    refresh();
  });
};

$("run").onclick = async () => { await chrome.runtime.sendMessage({ type: "RUN_SEARCHES" }); say("Searching quietly in the background. No tabs will open."); setTimeout(refresh, 600); };

$("save").onclick = async () => {
  const tab = await activeTab();
  if (!tab || !/^https?:/.test(tab.url || "")) return say("Open the search page you want to save first.", true);
  const s = await JR.getSettings(); const host = new URL(tab.url).hostname.replace(/^www\./, "");
  if ((s.searches || []).some(q => q.url === tab.url)) return say("This page is already saved.");
  s.searches = [...(s.searches || []), { name: (tab.title || host).slice(0, 60), url: tab.url }];
  if (!s.sites.includes(host)) s.sites = [...s.sites, host];
  await JR.saveSettings(s);
  say(host.endsWith("linkedin.com") ? "Added. LinkedIn is only read when you open it yourself." : "Added. It will be checked on every run.");
  refresh();
};

$("board").onclick = () => chrome.runtime.sendMessage({ type: "OPEN_BOARD" });
$("settings").onclick = () => chrome.runtime.openOptionsPage();
$("copy").onclick = async () => {
  const [{ jobs = {} }, s] = await Promise.all([chrome.storage.local.get("jobs"), JR.getSettings()]);
  const rows = Object.values(jobs).filter(j => j.fit >= s.minScore && !j.synced).sort((a, b) => b.fit - a.fit).map(j => `${j.fit} | ${j.title} | ${j.company} | ${j.location || "location not shown"} | ${j.url}`);
  if (!rows.length) return say("Nothing waiting to copy.");
  await navigator.clipboard.writeText("Jobs found by my Job Radar extension:\n" + rows.join("\n"));
  say(`Copied ${rows.length} job${rows.length === 1 ? "" : "s"}. Paste them to Claude.`);
};

chrome.storage.onChanged.addListener(refresh);
refresh();

// LinkedIn searches: plain links he clicks himself.
(() => { const el = document.getElementById("li"); if (!el) return;
  el.innerHTML = JR.LINKEDIN_SEARCHES.map(q => `<a href="${JR.esc(q.url)}" target="_blank" rel="noopener">${JR.esc(q.name)}</a>`).join(""); })();
