// Node entry point: `npm start`. Runs the same app as the Cloudflare Worker, with an
// in-memory store saved to data/db.json. Good for local use and small single-server hosting.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./src/node-server.js";

const root = path.dirname(fileURLToPath(import.meta.url));
// Tiny .env loader (KEY=value lines). Real environment variables win.
if (existsSync(path.join(root, ".env"))) {
  for (const line of readFileSync(path.join(root, ".env"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
startServer({ env: process.env });
