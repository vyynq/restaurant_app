// Link between accounts and restaurants. No Next.js dependency (used by the seed and the tests).
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { withTenant } from "@/server/db/tenant";
import { memberships, restaurants } from "@/server/db/schema";

export type Role = (typeof memberships.$inferSelect)["role"];

/**
 * Restaurant a user has access to. memberships is not subject to RLS (it must be read
 * before the tenant is known): the user_id filter is therefore the only barrier,
 * and it is applied here and nowhere else.
 */
export async function membershipForUser(userId: string): Promise<{ restaurantId: string; role: Role } | null> {
  const [m] = await db
    .select({ restaurantId: memberships.restaurantId, role: memberships.role })
    .from(memberships)
    .where(eq(memberships.userId, userId))
    .limit(1);
  return m ?? null;
}

/** Creates a restaurant and makes the user its owner. */
export async function createRestaurantForUser(userId: string, name: string): Promise<string> {
  const restaurantId = randomUUID();
  await withTenant(restaurantId, async (tx) => {
    await tx.insert(restaurants).values({ id: restaurantId, name: name.trim().slice(0, 120) });
  });
  await db.insert(memberships).values({ userId, restaurantId, role: "owner" });
  return restaurantId;
}
