import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

// The app ALWAYS connects as app_user (APP_DATABASE_URL), which is subject to RLS.
// DATABASE_URL (table owner) is only used by migrations.
const connectionString = process.env.APP_DATABASE_URL;
// During `next build`, modules are imported without a database: do not fail.
if (!connectionString && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error("APP_DATABASE_URL is missing (see .env.example)");
}

// One pool per process, even with Next.js hot reload in development.
const globalForDb = globalThis as unknown as { pool?: Pool };
export const pool = globalForDb.pool ?? new Pool({ connectionString, max: 10 });
if (process.env.NODE_ENV !== "production") globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
