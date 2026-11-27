JOB RADAR - browser extension v1.4.2

UPDATING FROM AN EARLIER VERSION
1. Unzip and replace the files in your existing extension folder
   (or delete the old folder and use this one).
2. Open chrome://extensions and press the reload arrow on the Job Radar card.
   If you used a new folder: remove the old card, then "Load unpacked" again.

FIRST INSTALL
1. Unzip this folder somewhere it can stay, for example Documents.
2. Open chrome://extensions, turn on "Developer mode" (top right).
3. Click "Load unpacked" and pick the unzipped folder. Pin Job Radar.

NEW IN 1.4.2
- A job with no location is only kept if its ad says it is remote.
- A place named only in the title ("... - Singapore - S1 2027") now counts.
- "Must already be based in X" is read as a location requirement.

NEW IN 1.4.1: LinkedIn
- The popup has eight ready-made LinkedIn searches (remote internships, last
  month). Open one and scroll: matches are collected as you go.
- Click a job on LinkedIn and its full ad is checked. If the ad rules it out
  (US work permit, 3+ years, not remote), it is removed again.
- LinkedIn is only ever read from the page you have open. The extension makes
  no requests to LinkedIn of its own.
- Job boards added: Remotive, Jobicy, Arbeitnow, Remote OK. Listings open only
  to people in another country are dropped.

NEW IN 1.4.0: a new way of screening
- Jobs you cannot take are dropped before anything else: hybrid or on-site
  outside Barcelona, "remote" limited to the US or another country, ads that
  need a work permit you do not have, 3+ years of experience, and anything
  that is not an internship or entry-level role.
- What is left is scored on four things: title match, the same kind of work
  as the jobs you picked (Platvix, Melotech, Axo), whether it is a startup,
  and whether they value things you have built.
- New source: Himalayas, a remote-jobs board with many small startups.
- The full ad is read before a job is accepted, not after.

NEW IN 1.3.1
- Any ad asking for 3 or more years of experience is dropped.
- From the company feeds, only jobs whose TITLE says intern, graduate,
  junior, trainee, fellow and so on are kept.
- Manager-level titles and off-target functions (engineering, design, HR,
  payroll, legal, IT, support) are dropped.

NEW IN 1.3.0
- Reads 138 company careers feeds (tech, AI and fintech companies) as plain
  data, on top of your own sources. Every link goes to the company's own page.
- Only recent jobs: anything posted more than 30 days ago is dropped. You can
  change the number of days in Settings. Pages that show no date are kept and
  marked "Posting date not shown".
- "Remote" jobs tied to the US, Asia or another far region are dropped.
- From the company feeds: entry-level roles only, three per company at most.

WHAT IT DOES ON ITS OWN
- It comes with 10 sources already loaded (VC job board internship lists and
  company careers pages). Two minutes after install, and then once a day while
  Chrome is open, it reads each source silently in the background and then
  reads the full text of the matching ads. No tabs open, nothing shows on screen.
- Open your board on claude.ai ("Open my board"). The finds move onto it, get a
  proper score from Claude one by one, and weak ones are filed under Closed.
  What stays under "Jobs for you" is your ranked list, each with a link to apply.

YOUR CONTROLS
- "Search all sources now" runs a sweep immediately.
- Settings: add or remove sources, change your criteria, switch the daily run off.
- "Add this page to my sources" adds the page you are on.

GOOD TO KNOW
- LinkedIn is never opened automatically. It is only read when you browse it.
- It only works while Chrome is open on this Mac.
