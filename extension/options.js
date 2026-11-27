const $ = id => document.getElementById(id);
const list = v => v.split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
let s = null;

function fill() {
  ["include", "level", "exclude"].forEach(k => { $(k).value = (s[k] || []).join(", "); });
  $("remoteOnly").checked = !!s.remoteOnly; $("autoRun").checked = !!s.autoRun; $("minScore").value = s.minScore;
  $("feedsOn").checked = s.feedsOn !== false; $("himalayasOn").checked = s.himalayasOn !== false; $("maxAgeDays").value = s.maxAgeDays || 30;
  $("searches").innerHTML = (s.searches || []).map((q, i) => {
    let host = ""; try { host = new URL(q.url).hostname; } catch (e) {}
    return `<div class="search"><div><b>${JR.esc(q.name)}</b><i>${JR.esc(q.url)}</i></div>${host.endsWith("linkedin.com") ? `<span class="tag">Read only when you open it</span>` : ""}<button class="ghost" data-del="${i}">Remove</button></div>`;
  }).join("") || `<p class="empty">No sources yet.</p>`;
}

async function save(note) {
  s.include = list($("include").value); s.level = list($("level").value); s.exclude = list($("exclude").value);
  s.remoteOnly = $("remoteOnly").checked; s.autoRun = $("autoRun").checked;
  s.feedsOn = $("feedsOn").checked; s.himalayasOn = $("himalayasOn").checked; s.maxAgeDays = Math.max(1, Math.min(365, parseInt($("maxAgeDays").value, 10) || 30));
  s.minScore = Math.max(0, Math.min(100, parseInt($("minScore").value, 10) || JR.DEFAULTS.minScore));
  await JR.saveSettings(s); await chrome.runtime.sendMessage({ type: "SETTINGS_CHANGED" });
  $("msg").textContent = note || "Saved."; setTimeout(() => { $("msg").textContent = ""; }, 2500); fill();
}

$("save").onclick = () => save();
$("reset").onclick = async () => { s = { ...JR.DEFAULTS, searches: s.searches, sites: s.sites, seeded: s.seeded }; fill(); await save("Back to defaults."); };
$("add").onclick = async () => {
  let u; try { u = new URL($("newUrl").value.trim()); } catch (e) { $("msg").textContent = "That address doesn't look right."; return; }
  if (!/^https?:$/.test(u.protocol)) { $("msg").textContent = "That address doesn't look right."; return; }
  if (!(s.searches || []).some(q => q.url === u.href)) s.searches = [...(s.searches || []), { name: u.hostname.replace(/^www\./, ""), url: u.href }];
  $("newUrl").value = ""; await save("Source added.");
};
$("searches").onclick = async e => { const i = e.target.dataset.del; if (i == null) return; s.searches.splice(+i, 1); await save("Search removed."); };

async function showRun() {
  const { lastRun } = await chrome.storage.local.get("lastRun");
  if (!lastRun || !lastRun.finishedAt) return;
  $("runWhen").textContent = "Finished " + new Date(lastRun.finishedAt).toLocaleString() + ". " + lastRun.added + " new match" + (lastRun.added === 1 ? "" : "es") + " in total.";
  $("runList").innerHTML = (lastRun.sites || []).map(x => `<div class="search"><div><b>${JR.esc(x.name)}</b><i>${x.read ? x.scanned + " job" + (x.scanned === 1 ? "" : "s") + " read, " + x.added + " new match" + (x.added === 1 ? "" : "es") : "Could not be read"}</i></div>${!x.read ? `<span class="tag">Not readable</span>` : x.scanned === 0 ? `<span class="tag">Nothing found</span>` : ""}</div>`).join("")
    + (lastRun.skipped || []).map(n => `<div class="search"><div><b>${JR.esc(n)}</b><i>Skipped: LinkedIn is only read when you open it</i></div></div>`).join("");
}
chrome.storage.onChanged.addListener(ch => { if (ch.lastRun) showRun(); });
(async () => { s = await JR.getSettings(); fill(); showRun(); })();
