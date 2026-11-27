import { readFileSync } from "node:fs"; import vm from "node:vm"; import assert from "node:assert";
const c = { chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } }, Date, console }; c.self = c; vm.createContext(c); vm.runInContext(readFileSync("/home/claude/job-radar-ext/shared.js", "utf8"), c);
const JR = c.JR, s = JR.DEFAULTS, today = new Date().toISOString();
const sc = (title, location, desc = "", extra = {}) => JR.score({ title, location, desc, posted: today, ...extra }, s);
const show = (n, r) => console.log(String(r.fit).padStart(3), n, "|", (r.pros.concat(r.flags.map(f => "! " + f))).join(" · ").slice(0, 150));
const PLATVIX = "Platvix is an AI fundraising platform for founders. WHAT YOU WILL DO Research early-stage startups and write concise investment insights. Design AI workflows for research, sourcing, and tracking. Map accelerators, programmes, and seed investors across regions. Write memos and research notes on startups, markets, and investors. Support partnerships through research. WHAT YOU WILL GAIN Hands-on venture analyst experience with real startups and investors. Weekly one-to-one mentoring with the founding team. Flexible hours, up to 20 hours per week. Please note: This is an unpaid internship. REQUIREMENTS Final-year student or recent graduate in business. Daily user of Claude or a comparable AI model.";
const want = [
  ["Platvix: Venture Analyst Intern", sc("Venture Analyst Intern", "Remote", PLATVIX)],
  ["Founder's Associate (Intern), tiny startup", sc("Founder's Associate (Intern)", "Remote only", "Founder's associate internship for current business students at an early-stage startup: research, cross-functional projects, data analysis with the founders.")],
  ["AI & Automation Intern, Axo", sc("AI & Automation Intern", "Remote (hires remotely in Europe)", "Show us a project you built yourself: an app, an AI agent, an automation. Six months, paid. Early-stage startup, small team, work with the founders on growth, ops and research.")],
  ["Strategy & Operations Intern, remote Europe", sc("Strategy & Operations Intern", "Remote, Europe", "")],
  ["Founders Associate, ad says students", sc("Founders Associate", "Remote · Berlin / London", "We are a seed-stage startup. This internship is for final-year students or recent graduates who have built a side project. You will work with the founders on fundraising, strategy and operations.")],
  ["Barcelona summer 2027", sc("Prácticas de Verano 2027, Barcelona", "Barcelona", "Arcano Partners: asset management, private equity and venture capital. Summer internship, June and July 2027, in the Barcelona office. You will support the investment team with financial analysis, valuation, reporting and market research on portfolio companies.")],
];
const never = [
  ["Hybrid in the US", sc("Investment Analyst Intern", "Menlo Park, California, US (Hybrid)", "Internship. Research startups and investors.")],
  ["Remote but US-only", sc("Venture Capital Intern", "United States (Remote)", "Remote internship, part-time, unpaid, startups, founders.")],
  ["Remote, needs US work authorisation", sc("Strategy Intern", "Remote", "Remote internship at a startup. Applicants must be authorized to work in the United States. We work with founders.")],
  ["Remote, no sponsorship + UK", sc("Operations Intern", "Remote · London", "Internship. Startup. We are unable to offer visa sponsorship for this role.")],
  ["US university students only", sc("AI & Investment Operations Intern", "Remote", "12-week internship. You must be currently enrolled at a US university. Startups, investors.")],
  ["Himalayas, US only", sc("Founders Associate Intern", "Remote: United States", "Internship at an early-stage startup.", { remote: true })],
  ["Ad says hybrid though listed remote", sc("Venture Intern", "Remote · Germany", "Internship in our investment team. Remote work is possible, but we expect you to work regularly from our offices in Heilbronn.")],
  ["On-site Munich", sc("Visiting Analyst - Venture Capital", "München, Bavaria, DE (On-site)", "Internship for students. Startups.")],
  ["On-site Barcelona in January", sc("Data Analyst Intern", "Barcelona (Spain), hybrid with 2 remote days a week", "You are looking for a 5-6 month full-time internship from January 2027 based in Barcelona.")],
  ["5+ years", sc("Product Manager - Spark", "Remote, Global", "projects grow and graduate to larger instances. Have 5+ years of product management.")],
  ["Not an internship", sc("Business Operations Manager", "Remote, Europe", "Own our operations across the startup.")],
  ["Strategy role, nothing says entry level", sc("Strategy Associate", "Remote, Europe", "Work with founders at our startup on strategy.")],
  ["Sales", sc("Business Development Intern", "Remote", "Internship. Cold calling and outbound prospecting at a startup.")],
  ["Engineering intern", sc("Software Engineering Intern", "Remote", "Internship at a startup.")],
  ["Off-area intern at a corporate", sc("Data Analyst Intern", "Remote, Europe", "Internship in our analytics team. SQL and dashboards.")],
  ["Old", JR.score({ title: "Venture Analyst Intern", location: "Remote", desc: PLATVIX, posted: new Date(Date.now() - 40 * 864e5).toISOString() }, s)],
];
console.log("WANTED"); for (const [n, r] of want) show(n, r); console.log("NEVER SHOWN"); for (const [n, r] of never) show(n, r);
for (const [n, r] of want) assert(r.fit >= 55, n + " should pass: " + JSON.stringify(r));
for (const [n, r] of never) assert(r.fit < 55, n + " should be dropped: " + JSON.stringify(r));
assert(want[0][1].fit >= 85 && want[0][1].fit > want[3][1].fit, "Platvix-type job ranks at the top");
assert(sc("Strategy Intern", "Remote", "Right to work in the EU required.").fit >= 55, "EU wording is not a block");
assert(sc("Strategy Intern", "Remote").fit >= 55, "a target title with no ad text still gets through to be read");
assert(sc("Growth Intern", "Remote").fit >= 35 && sc("Growth Intern", "Remote").fit < 55, "a vague title needs the ad to earn its place");
for (const [t, n] of [["Have 5+ years of product management on developer tools", 5], ["2 to 7 years of hands-on paid buying", 2], ["founded 10 years ago", 0], ["a 6 month internship", 0]]) assert.equal(JR.yearsAsked(t), n, t);
console.log("rules OK");
assert(sc("Intern (Growth & Creative)", "Onsite or remote · Barcelona · +1 more", "Location: Remote (anywhere). Internship at an early-stage startup, work with the founding team on growth, ops and AI tools.").fit >= 55, "onsite-or-remote counts as remote");
assert(sc("Founders Associate Intern, Summer 2027", "Remote · Berlin / New York / London", "Right hand to our CEO at a venture-backed startup. Strategy, fundraising, operations. Internship for students.").fit >= 80);
assert(sc("Business Development Representative", "Remote · San Francisco / New York City", "").fit < 20);
// from his real run on 24 Nov
assert(sc("Go-to-Market Strategy Intern", "Remote: France", "Internship. Strategy, market research, startups.", { remote: true, only: ["France"] }).fit < 20, "single other country = cannot take");
assert(sc("Founders Associate Intern", "Remote: Germany", "Startup internship with the founders.", { remote: true, only: ["Germany"] }).fit < 20);
{ const r = sc("Financial Analyst Intern", "Remote: Albania, Andorra +30", "Internship. Financial analysis, forecasting and reporting at a startup.", { remote: true, only: ["Albania", "Andorra", "Austria", "Spain", "Sweden"] }); assert(r.fit >= 55 && !r.blocked, "list that includes Spain is fine " + JSON.stringify(r)); }
assert(sc("Strategy Intern", "Remote: Europe", "", { remote: true, only: ["Europe"] }).fit >= 55);
assert(sc("Digital PR Linkbuilder Intern", "Remote: worldwide", "Internship at a startup. AI tools, automation, founders, investors, strategy, projects, market research, startups.", { remote: true, only: [] }).fit < 55, "title outside his roles never passes");
assert(sc("Hotel Development Intern Greece", "Remote: worldwide", "Internship. Strategy and operations, founders, startup, projects, investors.", { remote: true }).fit < 55);
// 25 Nov: two that reached his board
const EURAZEO = "Eurazeo is looking for a full-time Venture Intern for the period of January 2027 - June 2027, working within a growth-stage investment team focused on Series B/C opportunities in fintech. Assist in the sourcing of new investment opportunities and screening of startups. Due diligence, market sizing, investment memorandums. The intern must already be based in Singapore.";
{ const r = sc("INTERNSHIP – VENTURE – RETAIL & MANDATES - SINGAPORE – S1 2027", "", EURAZEO); assert(r.fit < 20 && r.blocked, "Eurazeo Singapore " + JSON.stringify(r)); }
{ const r = sc("Venture Intern", "", EURAZEO); assert(r.fit < 20, "based-in-Singapore wording " + JSON.stringify(r)); }
{ const r = sc("Finance & Operations Intern (m/f/d) - Start January 2027 or earlier", "", ""); assert(r.fit < 55, "Ananda, title only " + JSON.stringify(r)); }
{ const r = sc("Finance & Operations Intern (m/f/d) - Start January 2027 or earlier", "", "Your role at Ananda: finance, venture capital and AI in business operations. Internship for students in our Munich team. Startups, founders, investors, portfolio reporting."); assert(r.fit < 20, "Ananda, ad never says remote " + JSON.stringify(r)); }
assert(sc("Founder's Associate (Intern)", "", "Remote internship at an early-stage startup, working with the founders on strategy and fundraising. For students.").fit >= 55, "no location but the ad says remote: kept");
assert(sc("Strategy Intern - Barcelona", "", "Summer internship June 2027 in our Barcelona office. Strategy and market research.").fit >= 55, "Barcelona in the title, mid-2027");
console.log("real-ad checks OK");
