import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./client";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Exécute `fn` dans une transaction limitée à un restaurant.
 *
 * set_config(..., true) rend le réglage local à la transaction : il disparaît au
 * COMMIT/ROLLBACK, donc une connexion rendue au pool ne garde jamais le tenant
 * précédent. Toute requête faite hors de withTenant ne voit aucune ligne métier.
 */
export async function withTenant<T>(restaurantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const id = z.uuid().parse(restaurantId); // jamais de valeur non validée dans le contexte SQL
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.restaurant_id', ${id}, true)`);
    return fn(tx);
  });
}
