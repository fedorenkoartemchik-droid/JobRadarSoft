// Cloudflare D1 store. Same interface as store-memory.js. See schema.sql.
export function createD1Store(d1) {
  const one = (sql, ...args) => d1.prepare(sql).bind(...args).first();
  const run = (sql, ...args) => d1.prepare(sql).bind(...args).run();
  const parse = (s, fallback = null) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
  const toUser = r => r && ({ id: r.id, createdAt: r.created_at, trialStartedAt: r.trial_started_at || 0, searchCount: r.search_count || 0, profile: parse(r.profile) });

  return {
    async getUser(id) { return toUser(await one("SELECT * FROM users WHERE id = ?", id)); },
    async putUser(u) {
      await run(`INSERT INTO users (id, created_at, trial_started_at, search_count, profile) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET trial_started_at = excluded.trial_started_at, search_count = excluded.search_count, profile = excluded.profile`,
        u.id, u.createdAt, u.trialStartedAt || 0, u.searchCount || 0, u.profile ? JSON.stringify(u.profile) : null);
    },
    async deleteUser(id) {
      await d1.batch([
        d1.prepare("DELETE FROM searches WHERE user_id = ?").bind(id),
        d1.prepare("DELETE FROM waitlist WHERE user_id = ?").bind(id),
        d1.prepare("DELETE FROM users WHERE id = ?").bind(id)
      ]);
    },

    async getSearch(id) { const r = await one("SELECT data FROM searches WHERE id = ?", id); return r ? parse(r.data) : null; },
    async putSearch(s) {
      await run(`INSERT INTO searches (id, user_id, created_at, updated_at, status, data) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, status = excluded.status, data = excluded.data`,
        s.id, s.userId, s.createdAt, Date.now(), s.status, JSON.stringify(s));
    },
    async latestSearchForUser(userId) {
      const r = await one("SELECT data FROM searches WHERE user_id = ? ORDER BY created_at DESC LIMIT 1", userId);
      return r ? parse(r.data) : null;
    },
    async countSearchesSince(ts) { const r = await one("SELECT COUNT(*) AS n FROM searches WHERE created_at >= ?", ts); return r ? r.n : 0; },

    async purge(before) { await run("DELETE FROM searches WHERE created_at < ?", before); },

    async hit(key, windowSec) {
      const now = Date.now(), exp = now + windowSec * 1000;
      const r = await one(`INSERT INTO rate (key, count, expires_at) VALUES (?, 1, ?)
        ON CONFLICT(key) DO UPDATE SET
          count = CASE WHEN rate.expires_at < ? THEN 1 ELSE rate.count + 1 END,
          expires_at = CASE WHEN rate.expires_at < ? THEN ? ELSE rate.expires_at END
        RETURNING count`, key, exp, now, now, exp);
      if (Math.random() < 0.02) await run("DELETE FROM rate WHERE expires_at < ?", now); // light cleanup
      return r ? r.count : 1;
    },

    // Short lock so one search never runs two steps at once. One atomic statement: true if we got it.
    async acquire(key, ttlSec) {
      const now = Date.now();
      const r = await one(`INSERT INTO rate (key, count, expires_at) VALUES (?, 1, ?)
        ON CONFLICT(key) DO UPDATE SET expires_at = excluded.expires_at WHERE rate.expires_at < ?
        RETURNING key`, key, now + ttlSec * 1000, now);
      return !!r;
    },
    async release(key) { await run("DELETE FROM rate WHERE key = ?", key); },

    async addWaitlist(email, userId) {
      await run("INSERT INTO waitlist (email, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET user_id = excluded.user_id", email, userId, Date.now());
    },
    async onWaitlist(userId) { const r = await one("SELECT email FROM waitlist WHERE user_id = ? LIMIT 1", userId); return r ? r.email : ""; }
  };
}
