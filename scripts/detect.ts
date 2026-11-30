// Runs every detection rule once and prints new alerts. The worker does the same every minute.
//   npm run detect            → new alerts only
//   npm run detect -- --all   → also list the latest 20 alerts already recorded
import { Pool } from "pg";
import { detectorConnectionString, notify, runDetection } from "@/server/security/detection";

async function main() {
  const connectionString = detectorConnectionString();
  if (!connectionString) throw new Error("DETECTOR_DATABASE_URL (or DATABASE_URL) is missing");
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const created = await runDetection(pool);
    await notify(created);
    console.log(`${created.length} new alert(s)`);
    if (process.argv.includes("--all")) {
      const { rows } = await pool.query(
        "select at, severity, rule, summary from security_alerts order by at desc limit 20");
      console.table(rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() })));
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
