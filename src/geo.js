// Small geography helper: works out whether a job's location suits where a person is based.
// Not a full gazetteer: about 60 countries and 150 big cities, which covers most job ads.
import { clean } from "./util.js";

// key -> [ISO code, display name, region, other spellings...]
const C = {
  "united kingdom": ["gb", "United Kingdom", "europe", "uk", "u.k.", "great britain", "england", "scotland", "wales", "northern ireland"],
  "united states": ["us", "United States", "namerica", "usa", "u.s.", "u.s.a.", "united states of america"],
  canada: ["ca", "Canada", "namerica"], mexico: ["mx", "Mexico", "latam", "méxico"], brazil: ["br", "Brazil", "latam", "brasil"],
  argentina: ["ar", "Argentina", "latam"], colombia: ["co", "Colombia", "latam"], chile: ["cl", "Chile", "latam"], peru: ["pe", "Peru", "latam"],
  germany: ["de", "Germany", "europe", "deutschland"], france: ["fr", "France", "europe"], spain: ["es", "Spain", "europe", "españa", "espana"],
  italy: ["it", "Italy", "europe", "italia"], netherlands: ["nl", "Netherlands", "europe", "nederland", "the netherlands", "holland"],
  belgium: ["be", "Belgium", "europe"], austria: ["at", "Austria", "europe", "österreich"], switzerland: ["ch", "Switzerland", "europe", "schweiz", "suisse"],
  poland: ["pl", "Poland", "europe", "polska"], portugal: ["pt", "Portugal", "europe"], ireland: ["ie", "Ireland", "europe"],
  sweden: ["se", "Sweden", "europe", "sverige"], denmark: ["dk", "Denmark", "europe", "danmark"], norway: ["no", "Norway", "europe", "norge"],
  finland: ["fi", "Finland", "europe"], greece: ["gr", "Greece", "europe"], "czech republic": ["cz", "Czech Republic", "europe", "czechia"],
  hungary: ["hu", "Hungary", "europe"], romania: ["ro", "Romania", "europe"], bulgaria: ["bg", "Bulgaria", "europe"], croatia: ["hr", "Croatia", "europe"],
  serbia: ["rs", "Serbia", "europe"], slovakia: ["sk", "Slovakia", "europe"], slovenia: ["si", "Slovenia", "europe"], lithuania: ["lt", "Lithuania", "europe"],
  latvia: ["lv", "Latvia", "europe"], estonia: ["ee", "Estonia", "europe"], ukraine: ["ua", "Ukraine", "europe"], luxembourg: ["lu", "Luxembourg", "europe"],
  cyprus: ["cy", "Cyprus", "europe"], malta: ["mt", "Malta", "europe"], iceland: ["is", "Iceland", "europe"], turkey: ["tr", "Turkey", "mea", "türkiye", "turkiye"],
  israel: ["il", "Israel", "mea"], "united arab emirates": ["ae", "United Arab Emirates", "mea", "uae", "u.a.e."], "saudi arabia": ["sa", "Saudi Arabia", "mea"],
  qatar: ["qa", "Qatar", "mea"], egypt: ["eg", "Egypt", "mea"], "south africa": ["za", "South Africa", "mea"], nigeria: ["ng", "Nigeria", "mea"], kenya: ["ke", "Kenya", "mea"],
  india: ["in", "India", "apac"], china: ["cn", "China", "apac"], japan: ["jp", "Japan", "apac"], "south korea": ["kr", "South Korea", "apac", "korea"],
  singapore: ["sg", "Singapore", "apac"], "hong kong": ["hk", "Hong Kong", "apac"], taiwan: ["tw", "Taiwan", "apac"], malaysia: ["my", "Malaysia", "apac"],
  philippines: ["ph", "Philippines", "apac"], indonesia: ["id", "Indonesia", "apac"], thailand: ["th", "Thailand", "apac"], vietnam: ["vn", "Vietnam", "apac"],
  australia: ["au", "Australia", "apac"], "new zealand": ["nz", "New Zealand", "apac"]
};
const CITY = {
  "united kingdom": "london manchester edinburgh birmingham leeds bristol glasgow cambridge oxford belfast liverpool sheffield newcastle nottingham cardiff reading brighton",
  "united states": "new york|san francisco|boston|chicago|los angeles|seattle|austin|denver|miami|atlanta|washington|dallas|houston|philadelphia|san diego|san jose|portland|phoenix|nashville|palo alto|menlo park|mountain view|brooklyn|salt lake city|minneapolis|detroit|pittsburgh|raleigh|new york city|nyc",
  canada: "toronto vancouver montreal ottawa calgary|mississauga|waterloo|edmonton", mexico: "mexico city|guadalajara|monterrey", brazil: "sao paulo|são paulo|rio de janeiro|belo horizonte",
  argentina: "buenos aires", colombia: "bogota|bogotá|medellin|medellín", chile: "santiago",
  germany: "berlin munich hamburg frankfurt cologne stuttgart|düsseldorf|dusseldorf|leipzig|münchen|köln|dresden|nuremberg|hannover|bremen|karlsruhe",
  france: "paris lyon marseille toulouse bordeaux nice lille nantes strasbourg|saint-denis|montpellier|rennes", spain: "barcelona madrid valencia seville sevilla malaga|málaga|bilbao|zaragoza|alicante|palma",
  italy: "milan rome turin florence naples bologna|milano|roma|torino", netherlands: "amsterdam rotterdam utrecht eindhoven|the hague|den haag|almere|groningen|haarlem",
  belgium: "brussels antwerp ghent|bruxelles|leuven", austria: "vienna graz linz salzburg|wien|innsbruck", switzerland: "zurich geneva basel lausanne bern|zürich|genève|zug|lugano|verbier",
  poland: "warsaw krakow wroclaw gdansk poznan|kraków|wrocław|gdańsk|łódź|katowice", portugal: "lisbon porto|lisboa|braga", ireland: "dublin cork galway",
  sweden: "stockholm gothenburg|malmö|malmo|göteborg", denmark: "copenhagen aarhus|københavn", norway: "oslo bergen", finland: "helsinki espoo tampere",
  greece: "athens thessaloniki", "czech republic": "prague brno|praha", hungary: "budapest", romania: "bucharest|cluj", bulgaria: "sofia", serbia: "belgrade",
  lithuania: "vilnius kaunas", latvia: "riga", estonia: "tallinn", ukraine: "kyiv lviv kharkiv odesa|kiev", luxembourg: "luxembourg", turkey: "istanbul ankara",
  israel: "tel aviv|jerusalem|haifa", "united arab emirates": "dubai|abu dhabi", "saudi arabia": "riyadh jeddah", qatar: "doha", egypt: "cairo",
  "south africa": "cape town|johannesburg", nigeria: "lagos", kenya: "nairobi",
  india: "bangalore bengaluru mumbai delhi hyderabad pune chennai gurugram gurgaon noida|new delhi|kolkata", china: "shanghai beijing shenzhen nanjing guangzhou hangzhou",
  japan: "tokyo osaka", "south korea": "seoul", singapore: "singapore", "hong kong": "hong kong", taiwan: "taipei", malaysia: "kuala lumpur|kuching|penang",
  philippines: "manila|makati|cebu|makati city", indonesia: "jakarta", thailand: "bangkok", vietnam: "hanoi|ho chi minh city", australia: "sydney melbourne brisbane perth", "new zealand": "auckland wellington"
};
const US_STATES = "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ");
const CA_PROV = "ON BC QC AB MB SK NS NB".split(" ");

const NAME2KEY = new Map(), CITY2KEY = new Map(), ISO2KEY = new Map();
for (const [key, v] of Object.entries(C)) { ISO2KEY.set(v[0], key); for (const n of [key, ...v.slice(3)]) NAME2KEY.set(n, key); }
// City lists mix "a b c" and "two words|three more words": names in MULTI stay whole, everything else splits on spaces.
const MULTI = new Set(["new york", "san francisco", "los angeles", "san diego", "san jose", "palo alto", "menlo park", "mountain view", "salt lake city", "new york city", "mexico city", "sao paulo", "são paulo", "rio de janeiro", "belo horizonte", "buenos aires", "the hague", "den haag", "tel aviv", "abu dhabi", "cape town", "new delhi", "hong kong", "kuala lumpur", "makati city", "ho chi minh city"]);
for (const [key, s] of Object.entries(CITY)) for (const part of s.split("|")) for (const c of (MULTI.has(part) ? [part] : part.split(" "))) if (c && !CITY2KEY.has(c)) CITY2KEY.set(c, key);

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const has = (text, word) => new RegExp("(^|[^a-z0-9à-ÿ])" + esc(word) + "($|[^a-z0-9à-ÿ])", "i").test(text);
const NAMES = [...NAME2KEY.keys()].sort((a, b) => b.length - a.length), CITIES = [...CITY2KEY.keys()].sort((a, b) => b.length - a.length);

export const countryName = iso => { const k = ISO2KEY.get(String(iso || "").toLowerCase()); return k ? C[k][1] : ""; };

// "Barcelona, Spain" -> { city, key, country, code, region }. Unknown places still keep the typed city.
export function parsePlace(text) {
  const t = clean(text, 80), parts = t.toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  if (!parts.length) return { city: "", key: "", country: "", code: "", region: "" };
  let key = "";
  for (let i = parts.length - 1; i >= 0 && !key; i--) key = NAME2KEY.get(parts[i]) || "";
  if (!key) key = CITY2KEY.get(parts[0]) || "";
  const city = NAME2KEY.has(parts[0]) ? "" : parts[0];
  const c = key ? C[key] : null;
  return { city: city.replace(/(^|[\s-])\S/g, m => m.toUpperCase()), key, country: c ? c[1] : "", code: c ? c[0] : "", region: c ? c[2] : "" };
}

// Which countries and regions a job's location text points to.
export function placesIn(location) {
  const raw = String(location || ""), text = raw.toLowerCase();
  const countries = new Set(), regions = new Set();
  for (const n of NAMES) if ((n.length > 3 || /[.]/.test(n) || n === "uk" || n === "usa" || n === "uae") && has(text, n)) countries.add(NAME2KEY.get(n));
  if (/(^|[^A-Za-z])(US|U\.S\.)($|[^A-Za-z])/.test(raw)) countries.add("united states");
  for (const c of CITIES) if (has(text, c)) countries.add(CITY2KEY.get(c));
  if (!countries.size) { // "Austin, TX" / "Toronto, ON" style
    const m = raw.match(/,\s*([A-Z]{2})\b/g) || [];
    for (const x of m) { const code = x.replace(/[^A-Z]/g, ""); if (US_STATES.includes(code)) countries.add("united states"); else if (CA_PROV.includes(code)) countries.add("canada"); }
  }
  for (const k of countries) regions.add(C[k][2]);
  if (/\b(europe|european|emea|eu|eea|dach|nordics|benelux)\b/.test(text)) regions.add("europe*");
  if (/\b(north america|americas|amer|namer)\b/.test(text)) regions.add("namerica*");
  if (/\b(latam|latin america)\b/.test(text)) regions.add("latam*");
  if (/\b(apac|asia|asia pacific|sea)\b/.test(text)) regions.add("apac*");
  if (/\b(middle east|mena|africa)\b/.test(text)) regions.add("mea*");
  if (/\b(worldwide|global|globally)\b/.test(text) || (!countries.size && /\banywhere\b/.test(text))) regions.add("global");
  return { countries, regions };
}

// How a job's location sits with where the person is based.
// city | country | remote-ok | remote-unknown | remote-region | remote-other | nearby | elsewhere | unknown
export function locationVerdict(job, place) {
  const loc = String(job.location || ""), low = loc.toLowerCase();
  const isRemote = job.remote === true || /\bremote\b/.test(low);
  const { countries, regions } = placesIn(loc);
  const inCity = !!(place.city && has(low, place.city.toLowerCase()));
  const inCountry = !!(place.key && countries.has(place.key));
  if (isRemote) {
    if (inCity || inCountry || regions.has("global")) return "remote-ok";
    if (!place.key) return "remote-unknown";
    if (regions.has(place.region + "*")) return "remote-ok";           // "Remote, EMEA" for someone in Spain
    if (!countries.size && ![...regions].some(r => r.endsWith("*"))) return "remote-unknown";
    if (regions.has(place.region)) return "remote-region";             // remote, but tied to a neighbouring country
    return "remote-other";
  }
  if (inCity) return "city";
  if (inCountry) return "country";
  if (!place.key && !place.city) return "unknown";
  if (!countries.size) return "unknown";
  if (!place.key) return "unknown"; // we could not place the person, so we cannot rule the job out
  return regions.has(place.region) ? "nearby" : "elsewhere"; // nearby = another country in the same part of the world
}

// "city", "country" or "": is the job physically in the person's city or country (whatever it says about remote)?
export function localMatch(job, place) {
  const low = String(job.location || "").toLowerCase();
  if (place.city && has(low, place.city.toLowerCase())) return "city";
  if (place.key && placesIn(job.location).countries.has(place.key)) return "country";
  return "";
}
