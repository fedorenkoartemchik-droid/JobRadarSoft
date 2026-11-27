// Small shared helpers. No dependencies; runs on Node 20+ and Cloudflare Workers.

export const clean = (s, n = 200) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// A model sometimes returns {name: "..."} (or something nested) where a plain string was asked for: dig out the name.
function asText(x, depth = 0) {
  if (x == null || typeof x === "string" || typeof x === "number") return x;
  if (typeof x !== "object" || depth > 2) return "";
  for (const k of ["name", "company", "title", "label", "value"]) { const v = asText(x[k], depth + 1); if (v) return v; }
  for (const v of Object.values(x)) { const t = asText(v, depth + 1); if (t) return t; }
  return "";
}
export const list = (a, max, len = 80) =>
  (Array.isArray(a) ? a : []).map(x => clean(asText(x), len)).filter(Boolean).slice(0, max);

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', bull: "*", hellip: "..." };
export function decodeEntities(s) {
  return String(s || "")
    .replace(/&#(\d+);/g, (_, d) => safeChar(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? " ");
}
const safeChar = code => (code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : " ");

// Turn an HTML job description into plain text. Output is always treated as text, never as HTML.
export function htmlToText(html, max = 1500) {
  let s = String(html || "");
  if (/&lt;\w/.test(s)) s = decodeEntities(s); // some feeds send escaped HTML
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr)>|<br\s*\/?>/gi, ". ")
    .replace(/<[^>]*>/g, " ");
  return clean(decodeEntities(s).replace(/(\s*\.){2,}/g, ".").replace(/\s+\./g, "."), max);
}

export function safeUrl(u) {
  try { const x = new URL(String(u)); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; }
  catch { return ""; }
}

// One key per job link: tracking parameters dropped, real identifiers kept.
export function urlKey(u) {
  try {
    const x = new URL(String(u));
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|trk|ref|refid|source|src|gh_src|fbclid|gclid)/i.test(k)) x.searchParams.delete(k);
    x.searchParams.sort();
    return (x.host.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search).toLowerCase();
  } catch { return ""; }
}

// The same role listed on two sites has two links, so also compare company + title.
export function jobSig(company, title) {
  const n = v => String(v || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");
  const a = n(company), b = n(title);
  return a && b ? a + "|" + b : "";
}

const STOP = new Set(["and", "or", "the", "of", "for", "to", "in", "a", "an", "with", "at", "m", "f", "d", "w", "x", "mfd", "mwd", "all", "genders"]);
export function tokens(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9+#]+/g, " ").split(" ")
    .map(t => (t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t))
    .filter(t => t.length > 1 && !STOP.has(t));
}

export const hasWord = (text, word) =>
  new RegExp("(^|[^a-z0-9])" + word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9])", "i").test(text);

export function randomId(bytes = 16) {
  const b = new Uint8Array(bytes); crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, "0")).join("");
}

// fetch with a hard timeout and a size cap, so one slow or huge source cannot stall a search.
export async function fetchJson(fetchImpl, url, { timeoutMs = 9000, maxBytes = 1_500_000, headers = {}, method = "GET", body, raw = false } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method, body, headers: { accept: raw ? "application/xml, text/xml, */*" : "application/json", ...headers }, signal: ctl.signal, redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > maxBytes) throw new Error("response too large");
    const text = await res.text();
    if (text.length > maxBytes) throw new Error("response too large");
    return raw ? text : JSON.parse(text); // raw: the caller parses it (XML feeds)
  } finally { clearTimeout(timer); }
}

export const daysAgo = iso => { const t = Date.parse(iso); return isNaN(t) ? null : Math.floor((Date.now() - t) / 864e5); };

// Tiny XML helpers for the job feeds that are XML/RSS. Good enough for flat, well-formed feeds.
const xmlTag = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const xmlBlocks = (xml, tag) => [...String(xml || "").matchAll(new RegExp("<" + xmlTag(tag) + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + xmlTag(tag) + ">", "g"))].map(m => m[1]);
export function xmlText(xml, tag) {
  const b = xmlBlocks(xml, tag)[0];
  if (b == null) return "";
  const cdata = b.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return (cdata ? cdata[1] : decodeEntities(b)).trim();
}
