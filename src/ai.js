// Minimal Claude API client. The model gets no tools: it can only return text, which we
// parse as JSON and validate field by field before anything is stored or shown.
import { clean } from "./util.js";

export function createAi(env, fetchImpl) {
  const key = env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const model = env.ANTHROPIC_MODEL || "claude-haiku-5-5";
  const version = env.ANTHROPIC_VERSION || "2023-06-01";
  const base = (env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/+$/, "");

  return {
    model,
    // Asks Claude for JSON. If the reply is cut off for length, asks once more with double the room.
    async json(system, user, { maxTokens = 1500, timeoutMs = 30000 } = {}) {
      const ask = async max => {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), timeoutMs);
        try {
          const res = await fetchImpl(base + "/v1/messages", {
            method: "POST", signal: ctl.signal,
            headers: { "x-api-key": key, "anthropic-version": version, "content-type": "application/json" },
            body: JSON.stringify({ model, max_tokens: max, system: system + "\nReply with the JSON only: no introduction, no explanation, no code fence.", messages: [{ role: "user", content: user }] })
          });
          if (!res.ok) {
            let why = ""; try { const j = await res.json(); why = clean(j && j.error && j.error.message, 160); } catch {}
            const e = new Error("Claude API HTTP " + res.status + (why ? ": " + why : "")); e.status = res.status; throw e;
          }
          return await res.json();
        } finally { clearTimeout(timer); }
      };
      let data = await ask(maxTokens);
      if (data.stop_reason === "max_tokens") data = await ask(maxTokens * 2);
      if (data.stop_reason === "max_tokens") throw new Error("reply was cut off (max_tokens)");
      return extractJson((data.content || []).filter(b => b && b.type === "text").map(b => b.text).join(""));
    }
  };
}

// Pull the first JSON object or array out of a model reply.
export function extractJson(text) {
  const s = String(text || "");
  const starts = [s.indexOf("{"), s.indexOf("[")].filter(i => i >= 0);
  if (!starts.length) throw new Error("no JSON in reply");
  const start = Math.min(...starts), open = s[start], close = open === "{" ? "}" : "]";
  const end = s.lastIndexOf(close);
  if (end <= start) throw new Error("no JSON in reply");
  return JSON.parse(s.slice(start, end + 1));
}

// Wrap untrusted text so the model can tell data from instructions.
export const asData = (label, text, max) =>
  `<${label}>\n${clean(String(text || "").replace(/[<>]/g, " "), max)}\n</${label}>`;
