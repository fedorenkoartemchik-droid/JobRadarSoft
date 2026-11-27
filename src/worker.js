// Cloudflare Workers entry point. Static files come from ./public (see wrangler.toml).
import { createApp, handleApi } from "./app.js";
import { createD1Store } from "./store-d1.js";
import { withSecurityHeaders } from "./security.js";

let app = null;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (!app) app = createApp({ store: createD1Store(env.DB), env });
      return handleApi(app, request);
    }
    const res = await env.ASSETS.fetch(request);
    const cache = /\.(woff2|js|css|svg)$/.test(url.pathname) ? { "cache-control": "public, max-age=86400" } : { "cache-control": "no-cache" };
    return withSecurityHeaders(res, cache, url.protocol === "https:");
  }
};
