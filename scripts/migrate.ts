// Applies migrations/*.sql in order, then installs the pg-boss schema.
// Runs with DATABASE_URL (owner role), never with app_user.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { PgBoss } from "pg-boss";
import { QUEUES } from "../src/server/queue";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL manquant");

async function applySqlMigrations(client: Client) {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));

  const dir = path.join(process.cwd(), "migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(path.join(dir, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`✓ ${file}`);
    } catch (e) {
      await client.query("ROLLBACK");
      throw new Error(`${file} failed: ${(e as Error).message}`);
    }
  }
}

async function installQueue(client: Client) {
  const boss = new PgBoss({ connectionString: url, supervise: false, schedule: false });
  await boss.start();
  for (const name of Object.values(QUEUES)) {
    if (!(await boss.getQueue(name))) {
      await boss.createQueue(name, { retryLimit: 3, retryDelay: 30, retryBackoff: true });
    }
  }
  await boss.stop({ graceful: false });

  // app_user uses the queue without being able to change its structure.
  await client.query(`
    GRANT USAGE ON SCHEMA pgboss TO app_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pgboss TO app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pgboss TO app_user;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pgboss TO app_user;`);
  console.log("✓ pg-boss");
}

async function main() {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await applySqlMigrations(client);
    // app_user password comes from the environment, never from the repo.
    const pwd = process.env.APP_DB_PASSWORD;
    if (pwd) {
      const quoted = (await client.query("SELECT quote_literal($1) AS q", [pwd])).rows[0].q;
      await client.query(`ALTER ROLE app_user PASSWORD ${quoted}`);
    }
    // Same for the detection role (security_events reader, security_alerts writer).
    const detectorPwd = process.env.DETECTOR_DB_PASSWORD;
    if (detectorPwd) {
      const quoted = (await client.query("SELECT quote_literal($1) AS q", [detectorPwd])).rows[0].q;
      await client.query(`ALTER ROLE security_detector PASSWORD ${quoted}`);
    }
    await installQueue(client);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  // A refused connection yields an AggregateError without a message: print the cause.
  const msg = e?.message || e?.errors?.map((x: Error) => x.message).join(" ; ") || String(e);
  console.error(`Migration failed: ${msg}`);
  if (e?.code === "ECONNREFUSED") console.error("PostgreSQL is not answering: is Docker running? (npm run db:up)");
  process.exit(1);
});
