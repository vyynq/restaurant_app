import { sql } from "drizzle-orm";
import { db } from "@/server/db/client";

/** Health probe for the reverse proxy and monitoring. */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "error", db: "unreachable" }, { status: 503 });
  }
}
