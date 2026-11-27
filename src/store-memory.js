// In-memory store for local runs and tests. Optionally saved to a JSON file by server.js.
export function createMemoryStore(initial) {
  const db = { users: {}, searches: {}, rate: {}, waitlist: {}, ...(initial || {}) };
  let onChange = null;
  const changed = () => { if (onChange) onChange(db); };
  const copy = v => (v == null ? null : JSON.parse(JSON.stringify(v)));

  return {
    _db: db,
    _onChange(fn) { onChange = fn; },

    async getUser(id) { return copy(db.users[id]); },
    async putUser(user) { db.users[user.id] = copy(user); changed(); },
    async deleteUser(id) {
      delete db.users[id];
      for (const [sid, s] of Object.entries(db.searches)) if (s.userId === id) delete db.searches[sid];
      for (const [email, w] of Object.entries(db.waitlist)) if (w.userId === id) delete db.waitlist[email];
      changed();
    },

    async getSearch(id) { return copy(db.searches[id]); },
    async putSearch(search) { db.searches[search.id] = copy(search); changed(); },
    async latestSearchForUser(userId) {
      const mine = Object.values(db.searches).filter(s => s.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
      return copy(mine[0]);
    },
    async countSearchesSince(ts) { return Object.values(db.searches).filter(s => s.createdAt >= ts).length; },

    async purge(before) { for (const [id, s] of Object.entries(db.searches)) if (s.createdAt < before) delete db.searches[id]; changed(); },

    // Fixed-window counter. Returns the count including this hit.
    async hit(key, windowSec) {
      const now = Date.now(), r = db.rate[key];
      if (!r || r.expiresAt < now) db.rate[key] = { count: 1, expiresAt: now + windowSec * 1000 };
      else r.count++;
      if (Object.keys(db.rate).length > 5000) for (const [k, v] of Object.entries(db.rate)) if (v.expiresAt < now) delete db.rate[k];
      return db.rate[key].count;
    },

    // Short lock so one search never runs two steps at once. True if we got it.
    async acquire(key, ttlSec) {
      const now = Date.now(), r = db.rate[key];
      if (r && r.expiresAt >= now) return false;
      db.rate[key] = { count: 1, expiresAt: now + ttlSec * 1000 }; return true;
    },
    async release(key) { delete db.rate[key]; },

    async addWaitlist(email, userId) { db.waitlist[email] = { email, userId, createdAt: Date.now() }; changed(); },
    async onWaitlist(userId) { const w = Object.values(db.waitlist).find(x => x.userId === userId); return w ? w.email : ""; }
  };
}
