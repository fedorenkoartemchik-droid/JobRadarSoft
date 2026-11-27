# Job Radar

Upload a CV, name five roles you'd love, and get open jobs scored against your background.
Free for two days, then a waitlist.

## How it works

1. **CV to profile.** A PDF is turned into text inside the visitor's browser. The text is sent once to the server, Claude turns it into a short profile (level, skills, languages, strengths, gaps), and the text is dropped. It is never stored.
2. **Search.** Results come only from companies' own careers feeds, so every link goes straight to the company's application page. Ten careers systems are read: Ashby, Greenhouse, Lever, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor, Breezy and BambooHR. Job boards (Himalayas, Jobicy) are used only as a tip-off for which companies are hiring; Claude also names employers in the person's industries. Each company found this way is looked up on the ten systems and remembered (`data/found-boards.json`). Set `DIRECT_ONLY=off` to also show job-board listings.
3. **Shortlist.** Every job found gets a quick keyword score (title vs. the five roles, level, location, skills). Duplicates, stale ads (90+ days) and unrelated jobs are dropped. The best 36 go forward.
4. **Score.** Claude reads each shortlisted ad against the profile and returns a fit score out of 100, reasons for and against, and a one-line verdict. If Claude is unavailable, the keyword score is used and labelled as such.
5. **Results.** Up to 25 matches, best first, each linking to the original ad.

The search runs in small steps driven by the page, so progress is live and no request runs long.

## Run it locally

Needs Node 20 or newer. Nothing to install.

```
cp .env.example .env      # then fill in SESSION_SECRET and ANTHROPIC_API_KEY
npm start                 # http://localhost:8787
npm run check:sources     # checks every job feed and the Claude key against the real internet
npm run check:boards      # tries ~380 employers across industries on all ten careers systems, keeps the ones that answer (5-10 min)
npm run selftest          # real end-to-end run for every CV in test-cvs/ ; selftest:read only reads the CVs
```

Without `ANTHROPIC_API_KEY` the site still works, using keyword matching only.

## Tests

```
npm test                      # 30 unit + API tests (no internet needed, feeds are faked)
python3 test/e2e/run.py       # browser test; needs: pip install playwright && playwright install chromium
```

## Deploy (Cloudflare Workers + D1)

```
npm install
npx wrangler d1 create job-radar                 # copy the database_id into wrangler.toml
npx wrangler d1 execute job-radar --remote --file=schema.sql
npx wrangler secret put SESSION_SECRET           # long random string
npx wrangler secret put ANTHROPIC_API_KEY
npm run cf:deploy
```

It also runs on any Node host with `npm start` (data is saved to `data/db.json`). Behind a reverse proxy set `TRUST_PROXY=1`.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `SESSION_SECRET` | none | Signs the session cookie. Required. |
| `ANTHROPIC_API_KEY` | none | Turns on CV reading and scoring by Claude. |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Model used. |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | none | Adds city-based jobs from Adzuna. |
| `COMPANY_BOARDS` | `src/sources/boards-list.js` | Override with a comma list such as `ashby:attio,greenhouse:typeform,lever:spotify`. |
| `TRIAL_HOURS` | 48 | Length of the free trial, from the first search. |
| `MAX_SEARCHES_PER_TRIAL` | 10 | Searches per visitor. |
| `MAX_SEARCHES_PER_DAY` | 300 | Site-wide daily cap. |

## Safety built in

- Strict Content-Security-Policy: no inline scripts or styles, nothing loaded from other sites, fonts self-hosted.
- Session cookie is random, signed (HMAC-SHA256), HttpOnly, SameSite=Lax, Secure on https. Cross-site POSTs are refused.
- A visitor can only read their own searches. After the trial the API itself withholds companies and links.
- Limits per visitor, per network (hashed, never the raw IP) and site-wide.
- All text from job ads and from the model is escaped; links are http(s) only.
- CV and ad text go to Claude as fenced data with angle brackets stripped, the model has no tools, and every field it returns is validated.
- "Delete my data" removes profile, searches and waitlist email. Searches expire after 30 days.


## Layout

```
public/            the site (index.html, app.js, styles.css, privacy.html, fonts, pdf.js)
src/app.js         the API
src/pipeline.js    the search steps
src/sources/       job feeds
src/rank.js        keyword score + Claude scoring
src/profile.js     CV to profile
src/security.js    sessions and headers
src/store-*.js     storage (memory/file for Node, D1 for Cloudflare)
src/worker.js      Cloudflare entry
server.js          Node entry
```
