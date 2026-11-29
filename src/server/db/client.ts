import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

// L'application se connecte TOUJOURS avec app_user (APP_DATABASE_URL), soumis au RLS.
// DATABASE_URL (propriétaire des tables) n'est utilisé que par les migrations.
const connectionString = process.env.APP_DATABASE_URL;
// Au build (`next build`), les modules sont importés sans base disponible : on ne bloque pas.
if (!connectionString && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error("APP_DATABASE_URL manquant (voir .env.example)");
}

// Un seul pool par process, même avec le rechargement à chaud de Next.js en dev.
const globalForDb = globalThis as unknown as { pool?: Pool };
export const pool = globalForDb.pool ?? new Pool({ connectionString, max: 10 });
if (process.env.NODE_ENV !== "production") globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
