import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./client";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Runs `fn` in a transaction scoped to one restaurant.
 *
 * set_config(..., true) makes the setting local to the transaction: it disappears on
 * COMMIT/ROLLBACK, so a connection returned to the pool never keeps the previous
 * tenant. Any query outside withTenant sees no business rows.
 */
export async function withTenant<T>(restaurantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const id = z.uuid().parse(restaurantId); // never an unvalidated value in the SQL context
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.restaurant_id', ${id}, true)`);
    return fn(tx);
  });
}
