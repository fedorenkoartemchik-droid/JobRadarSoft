// Shared by the page scanner, the popup, the settings page and the background worker.
const JR = (() => {
  const BOARD_URL = "https://claude.ai/artifact/3V1XAuJ5F3rLjCPpqkd4Cy";
  // The board only accepts a hand-off when it is shown inside one of these sites.
  const BOARD_PARENTS = ["https://claude.ai"];

  const DEFAULTS = {
    minScore: 55,
    remoteOnly: true,
    include: ["venture capital", "vc", "venture", "investment", "investor", "analyst", "strategy", "operations", "chief of staff", "founder", "founders", "business", "product", "ai", "research", "partnerships", "portfolio", "growth", "accelerator", "fund"],
    level: ["intern", "internship", "trainee", "graduate", "working student", "stagiaire", "junior", "entry level", "fellow", "fellowship", "visiting analyst", "off-cycle", "apprentice"],
    exclude: ["senior", "sr", "head of", "director", "principal", "staff engineer", "lead", "vp", "vice president", "engineer", "developer", "sales", "sdr", "bdr", "account executive", "commission", "phd", "counsel", "lawyer", "designer", "nurse", "driver"],
    sites: [],
    searches: [],
    autoRun: true,
    feedsOn: true,   // also read the built-in company careers feeds on every run
    himalayasOn: true, // also search Himalayas, a remote-jobs board with many startups
    maxAgeDays: 30   // jobs posted longer ago than this are dropped
  };

  // Sources checked on every run. Each address was opened and confirmed on 18 Nov 2026.
  const SEED = [
    { name: "VC Careers · Intern roles", url: "https://venturecapitalcareers.com/jobs/intern" },
    { name: "VC Careers · Internships", url: "https://venturecapitalcareers.com/jobs/internships" },
    { name: "VC Careers · Investment internships", url: "https://venturecapitalcareers.com/jobs/investment-internship" },
    { name: "VC Careers · Early-stage investing internships", url: "https://venturecapitalcareers.com/jobs/early-stage-investing-internship" },
    { name: "VC Beast · Europe", url: "https://vcbeast.com/jobs/in/europe" },
    { name: "Melotech", url: "https://jobs.ashbyhq.com/melotech" },
    { name: "Dash0", url: "https://jobs.ashbyhq.com/dash0" },
    { name: "Bending Spoons", url: "https://jobs.bendingspoons.com/" },
    { name: "Arcano Partners", url: "https://talento.arcanopartners.com/jobs" },
    { name: "Innovamat", url: "https://careers.innovamat.com/jobs" }
  ];

  // Company careers feeds, read as plain data straight from each company's hiring system (no page is opened).
  // These are the 138 feeds confirmed live by the web app's check on 19 Nov 2026.
  const FEEDS = [
    "ashby:1password", "ashby:airbyte", "ashby:airwallex", "ashby:alan", "ashby:attio", "ashby:backmarket",
    "ashby:baseten", "ashby:cohere", "ashby:cursor", "ashby:dash0", "ashby:decagon", "ashby:deepl",
    "ashby:docker", "ashby:doctolib", "ashby:dust", "ashby:elevenlabs", "ashby:granola", "ashby:griffin",
    "ashby:harvey", "ashby:hex", "ashby:juro", "ashby:langchain", "ashby:ledger", "ashby:legora",
    "ashby:lemonade", "ashby:linear", "ashby:lovable", "ashby:melotech", "ashby:miro", "ashby:modal",
    "ashby:moss", "ashby:multiverse", "ashby:n8n", "ashby:nabla", "ashby:neon", "ashby:notion",
    "ashby:paddle", "ashby:perplexity", "ashby:photoroom", "ashby:pinecone", "ashby:plaid", "ashby:pleo",
    "ashby:poolside", "ashby:posthog", "ashby:primer", "ashby:qonto", "ashby:quora", "ashby:railway",
    "ashby:ramp", "ashby:render", "ashby:replit", "ashby:runway", "ashby:sentry", "ashby:sequence",
    "ashby:sierra", "ashby:snyk", "ashby:supabase", "ashby:synthesia", "ashby:tldraw", "ashby:tractable",
    "ashby:vanta", "ashby:wayve", "ashby:weaviate", "ashby:writer", "ashby:zapier", "greenhouse:adyen",
    "greenhouse:affirm", "greenhouse:airbnb", "greenhouse:airtable", "greenhouse:asana", "greenhouse:attentive", "greenhouse:betterment",
    "greenhouse:braze", "greenhouse:brex", "greenhouse:calendly", "greenhouse:calm", "greenhouse:canonical", "greenhouse:carta",
    "greenhouse:celonis", "greenhouse:chime", "greenhouse:coinbase", "greenhouse:contentful", "greenhouse:cultureamp", "greenhouse:datadog",
    "greenhouse:discord", "greenhouse:dropbox", "greenhouse:duolingo", "greenhouse:elastic", "greenhouse:epicgames", "greenhouse:figma",
    "greenhouse:flexport", "greenhouse:gitlab", "greenhouse:gocardless", "greenhouse:gusto", "greenhouse:hellofresh", "greenhouse:instacart",
    "greenhouse:intercom", "greenhouse:justworks", "greenhouse:klaviyo", "greenhouse:lattice", "greenhouse:lyft", "greenhouse:mixpanel",
    "greenhouse:mongodb", "greenhouse:monzo", "greenhouse:n26", "greenhouse:newrelic", "greenhouse:nuro", "greenhouse:okta",
    "greenhouse:oura", "greenhouse:pagerduty", "greenhouse:peloton", "greenhouse:pinterest", "greenhouse:reddit", "greenhouse:remote",
    "greenhouse:riotgames", "greenhouse:robinhood", "greenhouse:roblox", "greenhouse:scaleai", "greenhouse:sofi", "greenhouse:squarespace",
    "greenhouse:sumup", "greenhouse:tripadvisor", "greenhouse:twilio", "greenhouse:twitch", "greenhouse:typeform", "greenhouse:wise",
    "greenhouse:wolt", "lever:binance", "lever:blablacar", "lever:contentsquare", "lever:malt", "lever:matchgroup",
    "lever:nium", "lever:palantir", "lever:ro", "lever:spotify", "lever:swile", "lever:veepee"
  ];

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clean = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 300);
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hasTerm = (text, term) => new RegExp("(^|[^a-z0-9])" + reEsc(term.toLowerCase()) + "($|[^a-z0-9])", "i").test(text);
  const hits = (text, terms) => { const h = (terms || []).filter(t => t && hasTerm(text, t)); return h.filter(t => !h.some(o => o !== t && o.includes(t))); };

  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }

  // One address per job: drop tracking noise so the same job is not saved twice.
  function canonUrl(raw, base) {
    let u; try { u = new URL(raw, base); } catch (e) { return ""; }
    if (!/^https?:$/.test(u.protocol)) return "";
    const li = u.hostname.endsWith("linkedin.com") && (u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/) || [])[1];
    if (li) return "https://www.linkedin.com/jobs/view/" + li + "/";
    u.hash = "";
    [...u.searchParams.keys()].forEach(k => { if (/^(utm_|trk|ref|refid|trackingid|ebp|position|pagenum|source|src|gh_src|lever-source|fbclid|gclid)/i.test(k)) u.searchParams.delete(k); });
    return u.toString();
  }

  const REMOTE = /(^|[^a-z])(remote|work from home|wfh|anywhere|t[ée]l[ée]travail|teletrabajo|remoto|distributed|home[- ]based)($|[^a-z])/i;
  const SPAIN = /(barcelona|spain|espa[ñn]a|madrid|valencia)/i;

  // Whole days since a job was posted, or null when the page gives no usable date.
  function ageDays(posted) {
    if (posted == null || posted === "") return null;
    const t = typeof posted === "number" ? posted : Date.parse(String(posted));
    if (isNaN(t)) return null;
    return Math.max(0, Math.floor((Date.now() - t) / 864e5));
  }
  // "3 days ago", "Reposted 2 weeks ago", "1 month ago" -> a date. Empty when the text holds no such phrase.
  function relDate(text) {
    const t = String(text || "").toLowerCase();
    if (/\b(just now|today|moments? ago)\b/.test(t)) return new Date().toISOString().slice(0, 10);
    if (/\byesterday\b/.test(t)) return new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    const m = t.match(/(\d{1,3})\+?\s*(minute|min|hour|hr|day|week|wk|month|mo|year|yr)s?\.?\s+ago/);
    if (!m) return "";
    const per = { minute: 0, min: 0, hour: 0, hr: 0, day: 1, week: 7, wk: 7, month: 30, mo: 30, year: 365, yr: 365 }[m[2]];
    return new Date(Date.now() - (+m[1]) * per * 864e5).toISOString().slice(0, 10);
  }
  // LinkedIn searches Artem opens himself; the extension reads the results while he scrolls.
  const LI = (kw, geo, name) => ({ name, url: "https://www.linkedin.com/jobs/search/?f_E=1&f_WT=2&f_TPR=r2592000&sortBy=DD&keywords=" + encodeURIComponent(kw) + "&geoId=" + geo });
  const GEO_WORLD = "92000000", GEO_EU = "91000000", GEO_SPAIN = "105646813";
  const LINKEDIN_SEARCHES = [
    LI("founders associate", GEO_WORLD, "Founders associate · worldwide"), LI("startup intern strategy operations", GEO_EU, "Strategy & ops at startups · EU"),
    LI("venture analyst intern", GEO_WORLD, "Venture analyst · worldwide"), LI("chief of staff intern", GEO_WORLD, "Chief of staff · worldwide"),
    LI("AI startup business intern", GEO_WORLD, "AI startups · worldwide"), LI("fundraising investor research intern", GEO_WORLD, "Fundraising & investor research"),
    LI("business analyst intern startup", GEO_EU, "Business analyst · EU"), LI("intern startup", GEO_SPAIN, "Startup internships · Spain")
  ];
  // Plain text out of a feed's HTML (some feeds send it with the tags escaped).
  function textOf(html, n) {
    const un = x => x.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
    return clean(un(un(String(html || "")).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")), n || 6000);
  }
  // "Remote" jobs that are tied to a part of the world Artem cannot work from.
  const NEAR = /(europe|emea|\beu\b|eea|dach|nordics|benelux|iberia|spain|espa[ñn]a|barcelona|madrid|portugal|france|germany|netherlands|belgium|ireland|italy|austria|switzerland|sweden|denmark|norway|finland|poland|estonia|czech|united kingdom|\buk\b|london|paris|berlin|amsterdam|dublin|lisbon|worldwide|global|anywhere)/i;
  const FAR = /(united states|\busa\b|u\.s\.|north america|americas|\bamer\b|canada|latam|latin america|brazil|mexico|argentina|colombia|india|apac|asia|australia|new zealand|singapore|japan|korea|china|philippines|israel|uae|dubai|africa|new york|san francisco|los angeles|seattle|austin|boston|chicago|denver|toronto|vancouver|sydney|bangalore|bengaluru|tokyo)/i;
  const farRemote = where => { const m = where.match(FAR) || where.match(/(^|[^A-Za-z])(US)($|[^A-Za-z])/) || where.match(/,\s*(?:AL|AZ|CA|CO|CT|DC|FL|GA|IL|MA|MD|MI|MN|NC|NJ|NV|NY|OH|OR|PA|TN|TX|UT|VA|WA)\b/); return m && !NEAR.test(where) ? clean(m[2] || m[0], 30).replace(/^,\s*/, "") : ""; };

  // Functions Artem is not looking for. Always applied, on top of the "Roles you skip" list in Settings.
  const OFF_TARGET = ["engineering", "software", "machine learning", "data scientist", "data engineer", "research scientist", "design", "ux", "legal", "paralegal", "people", "hr", "human resources", "recruiting", "recruiter", "talent", "payroll", "compensation", "accounting", "accountant", "it", "security", "support", "customer success", "account manager", "account executive", "business development", "sales", "sdr", "bdr", "technical staff", "solutions", "tax", "content", "copywriter", "social media", "workplace", "office manager", "executive assistant", "mba"];
  // Titles that mean real seniority unless the title also says intern/graduate/junior.
  const SENIOR_TITLE = ["manager", "partner", "specialist", "expert", "architect", "officer", "controller", "senior", "lead", "head", "director", "principal", "vp"];
  // Highest "N+ years of experience" the ad asks for, or 0 when it asks for none.
  function yearsAsked(desc) {
    const text = String(desc || ""); let most = 0;
    const re = /(\d{1,2})\s*(\+|plus)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*)?(?:years?|yrs?)\b([^.;\n]{0,70})/gi; let m;
    while ((m = re.exec(text))) {
      const n = +m[1], after = m[4] || "";
      if (n < 1 || n > 12 || /^\s*(old|ago)\b/i.test(after)) continue;
      // Only count it when it reads like a requirement, not the company's history ("founded 10 years ago")
      if (/experience|exp\b|hands-on|track record|background|working|managing|leading/i.test(after) || ((m[2] || m[3]) && /^\s*(of|in|as|at|within|working|managing|building|running)\b/i.test(after))) most = Math.max(most, n);
    }
    return most;
  }

  /* ---------- 1. WORD MATCH: the job title against the roles Artem is after ---------- */
  const STRONG = ["founders associate", "founder's associate", "founder associate", "founders office", "founder's office", "chief of staff", "entrepreneur in residence", "venture", "vc", "investment", "investor", "strategy", "strategic", "operations", "bizops", "fundraising", "private equity", "m&a", "corporate development", "partnerships", "special projects", "business analyst", "strategy analyst", "ai", "automation", "accelerator", "portfolio", "startup"];
  const GENERIC = ["analyst", "business", "product", "growth", "finance", "financial", "associate", "research", "market", "program", "programme", "consulting", "project", "fellow", "fellowship", "summer", "verano", "finanzas", "estrategia", "analista", "negocio", "inversiones", "transacciones", "graduate"];

  /* ---------- 2. AREA MATCH: what the ad talks about, compared with the jobs he picked (Platvix, Melotech, LvlUp, Axo) ---------- */
  const AREAS = {
    "startups and fundraising": ["startup", "startups", "founder", "founders", "fundraising", "investors", "investor", "venture capital", "venture", "pitch", "accelerator", "accelerators", "seed", "due diligence", "portfolio", "deal flow", "dealflow", "investment memo", "memos"],
    "strategy and operations": ["strategy", "strategic", "operations", "processes", "kpis", "kpi", "market research", "competitor", "competitive analysis", "business model", "go-to-market", "cross-functional", "special projects", "projects"],
    "analysis and finance": ["financial model", "financial modelling", "financial modeling", "valuation", "forecast", "forecasting", "excel", "spreadsheets", "market sizing", "unit economics", "reporting", "analysis", "analytical", "benchmark", "benchmarks"],
    "AI and automation": ["ai tools", "ai workflows", "claude", "chatgpt", "automation", "automations", "workflows", "no-code", "prompt", "prompts", "llm", "agents", "ai-native", "ai-first", "n8n", "zapier"],
    "building products": ["mvp", "prototype", "user research", "roadmap", "launch", "ship", "build", "product"]
  };
  /* ---------- 3. STARTUP: is this a young company where one person's work shows? ---------- */
  const STARTUP = ["startup", "start-up", "early-stage", "early stage", "pre-seed", "seed", "series a", "series b", "founding team", "founder", "founders", "co-founder", "venture-backed", "backed by", "y combinator", "small team", "scale-up", "scaleup", "first employees", "1-10 employees", "11-50 employees", "stealth"];
  /* ---------- 4. BUILDER: would they value things the applicant has built? ---------- */
  const BUILDER = ["side project", "side projects", "something you built", "something you've built", "what you've built", "what you have built", "built yourself", "your own project", "own startup", "own business", "started your own", "ex-founder", "former founder", "former founders", "founder experience", "entrepreneurial", "builder", "builders", "ai tools", "claude", "chatgpt", "n8n", "zapier", "no-code", "vibe coding", "github"];

  const count = (text, terms) => terms.filter(t => hasTerm(text, t));

  // Is this an internship or first job? "title" = the title says so, "ad" = the ad text says so plainly, "" = no.
  const ENTRY_AD = /\b(internship|intern|interns|working student|werkstudent|praktikum|praktikant|stagiaire|stage de fin|pr[aá]cticas|becari[oa]|traineeship|trainee|graduate (programme|program|scheme|role|intake)|(current|final[- ]year|penultimate[- ]year|university|bachelor'?s?|master'?s?) students?|students? or recent grad|recent graduates?|recent grads?|no (prior |previous )?experience (is )?(needed|required|necessary)|first job|entry[- ]level)\b/i;
  function entryKind(title, desc, s) {
    if (hits(title, (s.level || []).concat(["prácticas", "practicas", "becario", "becaria", "praktikum", "praktikant", "werkstudent", "stage", "summer analyst", "summer associate"])).length) return "title";
    return ENTRY_AD.test(String(desc || "").slice(0, 2500)) ? "ad" : "";
  }

  /* ---------- 5. CAN HE ACTUALLY TAKE IT? Right to work: Spain only. Remote only until June 2027, Barcelona after. ---------- */
  const COUNTRY = /(united states|\busa\b|u\.s\.a?\.?|america|canada|united kingdom|\buk\b|england|scotland|ireland|germany|deutschland|france|netherlands|belgium|switzerland|austria|italy|portugal|sweden|denmark|norway|finland|poland|india|singapore|australia|japan|china|brazil|mexico|israel|uae|dubai|london|berlin|munich|münchen|hamburg|paris|amsterdam|dublin|zurich|vienna|stockholm|copenhagen|milan|lisbon|warsaw|new york|san francisco|boston|toronto)/i;
  // Each entry: [pattern, number of the group holding the place (0 = the pattern itself names a foreign country)]
  const AUTH = [
    [/(?:authori[sz]ed|authori[sz]ation|eligible|eligibility|legally (?:able|permitted|entitled|authori[sz]ed)|(?:existing |legal |valid )?right|permission|permit) to work in (?:the )?([A-Za-z.\s]{2,30}?)(?=[.,;)\n]|\s+(?:without|is|are|and|at|for|on|with)\b|$)/i, 1],
    [/(?:must|needs? to|should|required to|has to|have to) (?:already |currently |also )?(?:reside|be located|be based|live|be resident|be living|be physically (?:present|located|based)) in (?:the )?([A-Za-z.\s]{2,30}?)(?=[.,;)\n]|\s+(?:and|or|for|during|at|to)\b|$)/i, 1],
    [/\b(u\.?s\.?|us-based|american|uk|british|canadian|australian|german|swiss) (?:work (?:authori[sz]ation|permit|visa)|citizen(?:ship|s)?|residents? only|permanent residen)/i, 0],
    [/(?:enrolled|studying|student) (?:at|in) an? (u\.?s\.?|american|uk|british|canadian|german)[- ]?(?:based )?(?:university|college|school|mba|programme|program)/i, 0],
    [/\b(security clearance|e-verify|w-?2 employee)\b/i, 0]
  ];
  const NO_SPONSOR = /((?:not|unable to|cannot|can't|do not|don't|doesn't|does not|won't|will not|no)\s+(?:\w+\s+){0,5}?(?:visa\s+)?sponsor(?:ship)?|without (?:the need for |requiring |needing )?(?:visa |work )?sponsorship|sponsorship is not (?:available|offered|provided)|existing right to work)/i;
  const OFFICE = /(hybrid|on-?site|in[- ]office|in[- ]person|office[- ]based|in office)/i;
  const OFFICE_AD = /((?:this (?:role|position|internship) is|role is|position is|internship is)\s+(?:a\s+)?(?:full-time,?\s+)?(?:hybrid|on-?site|in[- ]person|office[- ]based)|in-person attendance|(?:\d|one|two|three|four|five) days (?:per|a|each) week (?:in|from|at) (?:the|our)\s+\w*\s*office|work(?:ing)? (?:regularly )?from our (?:\w+\s+){0,3}offices?|being in the \w+ office|based in our \w+ office|relocat(?:e|ion) to)/i;
  const BCN_LATER = /(2027[^.]{0,60}(june|july|august|september|october|summer|verano|junio|julio|septiembre|graduate)|(june|july|august|september|october|summer|verano|junio|julio|septiembre|graduate programme|graduate program)[^.]{0,40}2027)/i;
  const spainLike = t => /(spain|espa[ñn]a|barcelona|\bspanish\b)/i.test(t);

  // Returns { ok, remote, add, pro, flag, block }.
  function placeCheck(job, title, desc) {
    // Some boards put the place only in the title ("Internship - Venture - Singapore - S1 2027")
    const inTitle = !clean(job.location) && !REMOTE.test(title) ? ((title.match(COUNTRY) || title.match(FAR) || [])[0] || "") : "";
    if (inTitle && !spainLike(inTitle)) job = { ...job, location: inTitle };
    const loc = clean((job.location || "") + " " + (job.context || ""), 300), top = desc.slice(0, 3500);
    const either = /((on-?site|hybrid|office) or remote|remote or (on-?site|hybrid|office)|optional)/i.test(loc); // "Onsite or remote" means remote is allowed
    const office = !either && (OFFICE.test(loc) || OFFICE_AD.test(top));
    const saysRemote = job.remote === true || REMOTE.test(title) || REMOTE.test(loc) || (!clean(job.location) && /(fully remote|100% remote|remote[- ]first|remote internship|remote \(anywhere\)|work remotely|location:\s*remote)/i.test(top));
    const remote = saysRemote && !office;
    // Work permission written into the ad, wherever the job says it is
    for (const [re, g] of AUTH) {
      const m = top.match(re); if (!m) continue;
      if (!g) return { block: "Needs " + clean(m[0], 40) + " (your right to work is Spain only)" };
      const where = clean(m[g], 40);
      if (spainLike(where) || !COUNTRY.test(where)) continue; // "in the EU", "in your country of residence": not a blocker by itself
      return { block: "Needs the right to work in " + where.match(COUNTRY)[0] + " (yours is Spain only)" };
    }
    // Job boards say who may apply ("United States only", "Germany"). Unless that covers Spain, he cannot take it.
    if (Array.isArray(job.only) && job.only.length) {
      const open = job.only.some(x => /(spain|espa[ñn]a|europe|emea|\beu\b|eea|european|worldwide|anywhere|global|international|all countries|any country)/i.test(x));
      if (!open) return { block: "Open only to people in " + clean(job.only.slice(0, 3).join(", "), 60) };
    }
    const far = farRemote(loc), named = (loc.match(COUNTRY) || [])[0] || "", noSponsor = NO_SPONSOR.test(top);
    if (noSponsor && (far || (named && !spainLike(loc)))) return { block: "No visa sponsorship, and the job is tied to " + (far || named) };
    if (remote) {
      const label = /linkedin\.com$/.test(job.site || ""); // on LinkedIn the country is a label; Platvix was listed under one too
      if (far && label) return { ok: true, remote, add: 6, flag: "Remote, listed under " + far + ": open the ad to see who can apply" };
      if (far) return { block: "Remote, but only for people in " + far };
      if (label && named && !spainLike(loc) && !NEAR.test(loc.replace(COUNTRY, ""))) return { ok: true, remote, add: 12, flag: "Remote, listed under " + named + ": open the ad to see who can apply" };
      if (named && !spainLike(loc) && !NEAR.test(loc.replace(COUNTRY, ""))) return { ok: true, remote, add: 8, flag: "Remote, tied to " + named + ": check they can take someone with Spain-only work rights" + (noSponsor ? "" : "") };
      return { ok: true, remote, add: 18, pro: "Remote", flag: noSponsor ? "Says no visa sponsorship: check Spain-only work rights are enough" : "" };
    }
    if (/barcelona/i.test(loc) || (!clean(job.location) && /barcelona/i.test(top))) {
      if (BCN_LATER.test(title + ". " + top)) return { ok: true, remote: false, add: 24, pro: "Barcelona, starting mid-2027" };
      return { block: "In the office in Barcelona before June 2027" };
    }
    if (office || clean(job.location)) return { block: (office ? "Hybrid or on-site" : "Not remote") + (clean(job.location) ? " in " + clean(job.location, 50) : "") };
    // No place given anywhere. Until June 2027 he can only take remote work, so the ad itself has to say it is remote.
    if (!desc) return { ok: true, remote: false, add: 0, flag: "Location not shown: the ad has to be read first" };
    if (/\b(remote|remotely|work from home|working from home|home office|homeoffice|work from anywhere|distributed team|fully distributed)\b/i.test(top)) return { ok: true, remote: true, add: 12, pro: "The ad mentions remote work", flag: "Location not listed: confirm it is fully remote" };
    return { block: "Nothing in the ad says it is remote" };
  }

  // Fit score, 0 to 95. Hard rules first (anything he cannot take scores near zero), then the four matches.
  function score(job, s) {
    const title = (job.title || "").toLowerCase(), desc = String(job.desc || ""), low = (title + ". " + desc).toLowerCase();
    const maxAge = s.maxAgeDays > 0 ? s.maxAgeDays : 30, age = ageDays(job.posted);
    const out = (fit, flag, extra) => ({ fit, pros: [], flags: [flag], remote: false, ...extra });
    if (age != null && age > maxAge) return out(0, "Posted " + age + " days ago: older than your " + maxAge + "-day limit", { old: true });
    const yrs = yearsAsked(desc);
    if (yrs >= 3) return out(10, "Asks for " + yrs + "+ years of experience", { tooSenior: true });
    const place = placeCheck(job, title, desc);
    if (place.block) return out(8, place.block, { blocked: true });
    const exc = hits(title, (s.exclude || []).concat(OFF_TARGET));
    if (exc.length) return out(15, "A role you skip: " + exc[0]);
    const entry = entryKind(title, desc, s);
    if (!entry) return out(20, "Not an internship or entry-level role");
    if (entry !== "title" && hits(title, SENIOR_TITLE).length) return out(20, "Not an entry-level title: " + hits(title, SENIOR_TITLE)[0]);

    let sc = 0; const pros = [], flags = [];
    const strong = count(title, STRONG), generic = [...new Set(count(title, GENERIC.concat(s.include || [])))].filter(t => !strong.some(x => x.includes(t)));
    const word = Math.min(38, strong.length * 26 + Math.min(2, generic.length) * 9);
    sc += word;
    if (word) pros.push("Title match: " + strong.concat(generic).slice(0, 3).join(", ")); else flags.push("Title is outside your target roles");

    let area = 0; const areaHits = [];
    for (const k in AREAS) { const n = count(low, AREAS[k]).length; if (n >= 2) areaHits.push([k, n]); area += Math.min(n, 4) * 2; }
    area = Math.min(22, area); sc += area;
    if (areaHits.length) pros.push("Same kind of work as the jobs you picked: " + areaHits.sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]).join(", "));

    const st = count(low, STARTUP).length;
    const buHits = count(low, BUILDER);
    sc += Math.min(12, st * 4) + Math.min(12, buHits.length * 6);
    if (st >= 2) pros.push("Startup");
    if (buHits.length) pros.push("Your projects count here (the ad mentions: " + buHits.slice(0, 2).join(", ") + ")");

    sc += place.add; if (place.pro) pros.push(place.pro); if (place.flag) flags.push(place.flag);
    sc += entry === "title" ? 12 : 6; pros.push(entry === "title" ? "Internship or entry-level in the title" : "The ad says it is for students or graduates");
    if (yrs === 2) { sc -= 15; flags.push("Asks for 2 years of experience"); } else if (yrs === 1) flags.push("Asks for 1 year of experience");
    if (/\b(cold call|cold calling|outbound|quota|commission[- ]only|door[- ]to[- ]door)\b/i.test(desc)) { sc -= 15; flags.push("Mentions cold outreach or quotas"); }
    if (/\bunpaid\b/i.test(desc)) flags.push("Unpaid");
    if (age != null) pros.push(age === 0 ? "Posted today" : "Posted " + age + " day" + (age === 1 ? "" : "s") + " ago"); else flags.push("Posting date not shown");
    if (!word) sc = Math.min(sc, area >= 16 && st >= 2 ? 50 : 40); // a title outside his roles never passes on ad keywords alone
    return { fit: Math.max(0, Math.min(95, Math.round(sc))), pros, flags, remote: !!place.remote };
  }

  async function getSettings() {
    const got = await chrome.storage.local.get("settings");
    return { ...DEFAULTS, ...(got.settings || {}) };
  }
  const saveSettings = settings => chrome.storage.local.set({ settings });

  return { BOARD_URL, BOARD_PARENTS, DEFAULTS, SEED, FEEDS, LINKEDIN_SEARCHES, relDate, ageDays, textOf, yearsAsked, placeCheck, entryKind, esc, clean, hits, hasTerm, hash, canonUrl, score, getSettings, saveSettings, REMOTE };
})();
if (typeof self !== "undefined") self.JR = JR;
