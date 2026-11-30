// Lien entre comptes et restaurants. Sans dépendance à Next.js (utilisé par le seed et les tests).
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { withTenant } from "@/server/db/tenant";
import { memberships, restaurants } from "@/server/db/schema";

export type Role = (typeof memberships.$inferSelect)["role"];

/**
 * Restaurant auquel un utilisateur a accès. memberships n'est pas soumise au RLS
 * (il faut la lire avant de connaître le tenant) : le filtre par user_id est donc
 * la seule barrière, et il est fait ici et nulle part ailleurs.
 */
export async function membershipForUser(userId: string): Promise<{ restaurantId: string; role: Role } | null> {
  const [m] = await db
    .select({ restaurantId: memberships.restaurantId, role: memberships.role })
    .from(memberships)
    .where(eq(memberships.userId, userId))
    .limit(1);
  return m ?? null;
}

/** Crée un restaurant et en fait de l'utilisateur le patron. */
export async function createRestaurantForUser(userId: string, name: string): Promise<string> {
  const restaurantId = randomUUID();
  await withTenant(restaurantId, async (tx) => {
    await tx.insert(restaurants).values({ id: restaurantId, name: name.trim().slice(0, 120) });
  });
  await db.insert(memberships).values({ userId, restaurantId, role: "owner" });
  return restaurantId;
}
