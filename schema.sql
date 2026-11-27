-- Job Radar database (Cloudflare D1 / SQLite).
-- Apply with: npx wrangler d1 execute job-radar --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  trial_started_at INTEGER NOT NULL DEFAULT 0,
  search_count INTEGER NOT NULL DEFAULT 0,
  profile TEXT            -- JSON search profile. No name, no contact details, no CV text.
);

CREATE TABLE IF NOT EXISTS searches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  data TEXT NOT NULL      -- JSON: parameters, progress and scored results
);
CREATE INDEX IF NOT EXISTS searches_user ON searches (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS searches_created ON searches (created_at);

CREATE TABLE IF NOT EXISTS rate (
  key TEXT PRIMARY KEY,   -- hashed; never a raw IP address
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS waitlist (
  email TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
