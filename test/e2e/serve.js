// Starts Job Radar with fake job feeds and a fake Claude, for the browser test.
import { startServer } from "../../src/node-server.js";
import { fakeFetch } from "../helpers/fake-upstream.js";
const s = await startServer({ env: { SESSION_SECRET: "e2e-secret-0123456789abcdef", ANTHROPIC_API_KEY: process.env.NO_AI ? "" : "sk-e2e", DATA_FILE: "", COMPANY_BOARDS: "ashby:attio,greenhouse:typeform,lever:spotify", TRIAL_HOURS: process.env.TRIAL_HOURS || "48" }, fetchImpl: fakeFetch({ delay: 120, aiDelay: 250, known: ["ashby:attio", "greenhouse:typeform", "lever:spotify", "recruitee:northwind", "ashby:lumen", "ashby:queryecholtd"] }), port: Number(process.env.PORT) || 8799, quiet: true });
console.log("ready " + s.port);
