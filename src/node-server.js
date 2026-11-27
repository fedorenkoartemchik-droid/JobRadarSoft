// Node HTTP wrapper around the app: static files from ./public plus the /api routes.
// server.js starts it for real use; the tests start it with fake job feeds.
import http from "node:http";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp, handleApi } from "./app.js";
import { createMemoryStore } from "./store-memory.js";
import { SECURITY_HEADERS } from "./security.js";
import { randomId } from "./util.js";
import { warmBoards, rememberBoards } from "./sources/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public");

export function startServer({ env = {}, fetchImpl = fetch, port, quiet = false } = {}) {
  env = { ...env };
  if (!env.SESSION_SECRET || env.SESSION_SECRET.startsWith("change-me")) {
    env.SESSION_SECRET = randomId(32);
    if (!quiet) console.warn("SESSION_SECRET is not set: using a temporary one. Sessions reset when the server restarts.");
  }

  const dataFile = env.DATA_FILE === "" ? "" : path.resolve(root, env.DATA_FILE || "data/db.json");
  let initial = null;
  if (dataFile && existsSync(dataFile)) { try { initial = JSON.parse(readFileSync(dataFile, "utf8")); } catch { console.warn("Could not read", dataFile, "- starting empty."); } }
  const store = createMemoryStore(initial);
  if (dataFile) {
    let timer = null, writing = false;
    store._onChange(db => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (writing) return; writing = true;
        try { await mkdir(path.dirname(dataFile), { recursive: true }); await writeFile(dataFile + ".tmp", JSON.stringify({ ...db, rate: {} })); await rename(dataFile + ".tmp", dataFile); }
        catch (e) { console.error("save failed:", e.message); } finally { writing = false; }
      }, 400);
    });
  }

  const app = createApp({ store, env, fetchImpl });
  const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon" };

  async function serveStatic(urlPath, res) {
    let rel = decodeURIComponent(urlPath.split("?")[0]);
    if (rel === "/") rel = "/index.html";
    if (!path.extname(rel)) rel += ".html";
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub + path.sep)) { res.writeHead(403, SECURITY_HEADERS).end("Forbidden"); return; } // no path traversal
    try {
      const body = await readFile(file);
      const ext = path.extname(file);
      res.writeHead(200, { ...SECURITY_HEADERS, "content-type": TYPES[ext] || "application/octet-stream", "cache-control": /\.(woff2|js|css|svg)$/.test(ext) ? "public, max-age=86400" : "no-cache" }).end(body);
    } catch { res.writeHead(404, { ...SECURITY_HEADERS, "content-type": "text/plain" }).end("Not found"); }
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!req.url.startsWith("/api/")) return await serveStatic(req.url, res);
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > (req.url.split("?")[0] === "/api/profile" ? 6.2 * 1024 * 1024 : 70 * 1024)) { res.writeHead(413).end(); return; } chunks.push(c); }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      // Only trust proxy headers when told to; otherwise use the socket address for rate limits.
      if (env.TRUST_PROXY !== "1") { headers.delete("cf-connecting-ip"); headers.delete("x-forwarded-for"); headers.set("x-real-ip", req.socket.remoteAddress || "local"); }
      const proto = env.TRUST_PROXY === "1" && req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
      const request = new Request(`${proto}://${req.headers.host || "localhost"}${req.url}`, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const out = await handleApi(app, request);
      const h = {}; out.headers.forEach((v, k) => { h[k] = v; });
      res.writeHead(out.status, h).end(Buffer.from(await out.arrayBuffer()));
    } catch (e) { console.error("server error", e.message); if (!res.headersSent) res.writeHead(500); res.end(); }
  });

  const p = port ?? (Number(env.PORT) || 8787);
  // Company pages found while searching are kept in data/found-boards.json, so the list grows with use.
  if (env.DATA_FILE !== "") {
    const foundFile = path.join(root, "data", "found-boards.json");
    let known = []; try { known = JSON.parse(readFileSync(foundFile, "utf8")); } catch {}
    let t = null;
    rememberBoards(Array.isArray(known) ? known : [], list => { clearTimeout(t); t = setTimeout(() => mkdir(path.dirname(foundFile), { recursive: true }).then(() => writeFile(foundFile, JSON.stringify(list))).catch(() => {}), 500); });
  }
  // Read all company pages now and again every 2.5 hours, so searches don't wait for them.
  if (String(env.WARM || "on") !== "off") {
    const warm = () => warmBoards(fetchImpl, env).then(r => { if (!quiet) console.log(`Company pages in memory: ${r.ok} of ${r.total}`); }).catch(() => {});
    warm(); setInterval(warm, 2.5 * 36e5).unref();
  }
  return new Promise(resolve => server.listen(p, () => {
    if (!quiet) console.log(`Job Radar is running at http://localhost:${server.address().port}  (Claude scoring: ${env.ANTHROPIC_API_KEY ? "on" : "off, keyword fallback"})`);
    resolve({ server, store, port: server.address().port, close: () => new Promise(r => server.close(r)) });
  }));
}
