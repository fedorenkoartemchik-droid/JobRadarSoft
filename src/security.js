// Sessions, request checks and response headers.
import { randomId } from "./util.js";

const enc = new TextEncoder();
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}

function sameString(a, b) { // constant-time compare
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const COOKIE = "jr_session";

export async function makeSession(secret) {
  const id = "u_" + randomId(16);
  return { id, cookieValue: id + "." + (await hmac(secret, id)) };
}

export async function readSession(secret, cookieHeader) {
  const m = String(cookieHeader || "").split(/;\s*/).map(p => p.split("=")).find(p => p[0] === COOKIE);
  if (!m || !m[1]) return null;
  const [id, sig] = m[1].split(".");
  if (!id || !sig || !/^u_[0-9a-f]{32}$/.test(id)) return null;
  return sameString(sig, await hmac(secret, id)) ? id : null;
}

export function sessionCookie(value, secure) {
  // HttpOnly: page scripts cannot read it. SameSite=Lax: not sent on cross-site POSTs.
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 90}${secure ? "; Secure" : ""}`;
}
export const clearCookie = secure => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;

// State-changing requests must come from our own pages.
export function sameOrigin(req) {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
  try { return new URL(origin).host === new URL(req.url).host; } catch { return false; }
}

export const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "cross-origin-opener-policy": "same-origin"
};

export function withSecurityHeaders(res, extra = {}, https = false) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...extra })) h.set(k, v);

  if (https) h.set("strict-transport-security", "max-age=31536000");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
