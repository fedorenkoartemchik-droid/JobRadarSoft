# Extension tests

- `rules.test.mjs`: the scoring rules against real ads that slipped through (run: `node rules.test.mjs`).
- `feeds.test.mjs`: a full background run with fake company feeds and job boards.
- `linkedin.py`: loads the extension in Chrome and shows it a fake LinkedIn results page (needs Playwright).
- `test4.py`: full browser run against the local test site in `site/`.

Paths inside these files point at the folders used when they were written (`/home/claude/job-radar-ext`).
Change them to this repo's `extension/` folder before running.
