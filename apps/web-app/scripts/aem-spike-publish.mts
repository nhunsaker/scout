// AEM spike helper: publish a scan file into a local Scout database with the dashboard's own projection.
//   cd apps/web-app && ../../node_modules/.bin/tsx --tsconfig tsconfig.json scripts/aem-spike-publish.mts <scan.json> <DATABASE_URL>
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { publishScan } from "../src/lib/scan-projection.ts";

const [file, url] = process.argv.slice(2);
const pool = new Pool({ connectionString: url });
const artifact = JSON.parse(readFileSync(file, "utf8"));
const result = await publishScan(pool, artifact, { uploadedByUserId: null });
console.log("published", JSON.stringify(result).slice(0, 300));
const r = await pool.query("select repo_id, count(*) from scans group by 1");
console.log(r.rows);
await pool.end();
