// Sorts job titles into broad categories, so a search only opens the jobs in the categories
// its roles belong to (a chef search never looks at engineering jobs). One title can sit in two.
// A title nothing matches gets no category and is always kept: sorting must never hide a job by mistake.
const RULES = [
  ["engineering", /\b(engineer|engineering|developer|software|backend|back-end|frontend|front-end|full[- ]?stack|devops|sre|programmer|architect|qa|android|ios|firmware|embedded|infrastructure|platform|machine learning|ml|cybersecurity|security|sysadmin|it support|data engineer)\b/],
  ["data", /\b(data|analytics|analyst|scientist|statistician|business intelligence|bi|insights|research analyst)\b/],
  ["product", /\b(product manager|product owner|product lead|product management|product operations|product analyst|product associate|product intern|product marketing|program manager|project manager|project coordinator|scrum master|delivery manager|product)\b/],
  ["design", /\b(design|designer|ux|ui|creative|art director|illustrator|animator|motion|visual|graphic|packaging)\b/],
  ["marketing", /\b(marketing|brand|content|seo|sem|social media|communications|public relations|pr|growth|campaign|crm|community|copywriter|editor|events?|experiential|media|influencer)\b/],
  ["sales", /\b(sales|account executive|business development|business developer|bdr|sdr|partnerships?|account manager|revenue|solutions consultant|pre-?sales|deal desk|commercial|market manager)\b/],
  ["customer", /\b(customer success|customer support|customer service|customer experience|support specialist|support engineer|help ?desk|technical support|implementation|onboarding|client services?)\b/],
  ["finance", /\b(finance|financial|accountant|accounting|controller|controlling|tax|treasury|audit|auditor|fp&a|payroll|bookkeeper|investment|investor|venture|private equity|banking|banker|credit|risk|actuary|underwriter|contable|contabilidad)\b/],
  ["legal", /\b(legal|counsel|lawyer|attorney|paralegal|compliance|privacy|regulatory|kyc|aml|kycb)\b/],
  ["people", /\b(recruiter|recruiting|recruitment|talent|people|human resources|hr|learning and development|workplace|office manager)\b/],
  ["operations", /\b(operations|ops|logistics|logistiek|supply chain|warehouse|procurement|purchasing|fulfil?lment|driver|dispatch|inventory|planner|transport|fleet|shift|production|manufacturing|plant|maintenance|technician|quality|site manager|facilities|teamleider|supervisor)\b/],
  ["hospitality", /\b(chef|cook|culinary|kitchen|sous|pastry|restaurant|hotel|front desk|housekeeping|barista|bartender|waiter|waitress|sommelier|concierge|guest|food and beverage|f&b|banquet|catering|spa|cuisine|commis|hospitality)\b/],
  ["healthcare", /\b(nurse|nursing|clinical|clinician|physician|doctor|medical|therapist|pharmacist|pharmacy|care assistant|caregiver|carer|paramedic|dental|midwife|patient|radiographer|surgeon|healthcare|icu|ward)\b/],
  ["education", /\b(teacher|tutor|lecturer|professor|instructor|curriculum|teaching|educator|trainer)\b/],
  ["business", /\b(strategy|strategic|business analyst|chief of staff|founders?|consultant|consulting|general manager|bizops|business operations|entrepreneur|management trainee)\b/]
];
export const CATEGORIES = RULES.map(r => r[0]);

// Categories for one job title or role name: [] when nothing matches.
export function categoriesOf(title) {
  const t = String(title || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const out = [];
  for (const [name, re] of RULES) if (re.test(t)) out.push(name);
  return out.slice(0, 4);
}

// The categories a search should open, from its roles. null = open everything (a role we could not place).
// Neighbouring categories are opened too, because real titles blur these lines ("Strategy & Operations", "Founders Associate").
const NEAR = { operations: ["business"], product: ["business"], data: ["business"], business: ["operations", "product", "data"], marketing: ["design"], design: ["marketing"], sales: ["customer"], customer: ["sales"] };
export function categoriesFor(roles) {
  const set = new Set();
  for (const r of roles || []) { const c = categoriesOf(r); if (!c.length) return null; c.forEach(x => set.add(x)); }
  for (const c of [...set]) for (const n of NEAR[c] || []) set.add(n);
  return set.size ? [...set] : null;
}
export const inCategories = (job, cats) => !cats || !job.cats || !job.cats.length || job.cats.some(c => cats.includes(c));
