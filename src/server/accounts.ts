// Link between accounts and restaurants. No Next.js dependency (used by the seed and the tests).
import { logSecurityEvent } from "@/server/security/events";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { withTenant } from "@/server/db/tenant";
import { documents, memberships, restaurants } from "@/server/db/schema";
import { forgetCachedKey } from "@/server/crypto/keys";
import type { ObjectStore } from "@/server/storage";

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

/**
 * Deletes a restaurant and everything it owns (principle 1), with crypto-shredding:
 * the restaurant's data key goes with it (tenant_keys cascades), so any copy of its
 * encrypted documents left in storage or in backups becomes permanently unreadable.
 * Stored objects are then deleted best-effort; a failure there leaves only ciphertext.
 */
export async function deleteRestaurant(restaurantId: string, store: ObjectStore): Promise<{ objects: number; failed: number }> {
  const keys = await withTenant(restaurantId, async (tx) => {
    const docs = await tx.select({ storageKey: documents.storageKey }).from(documents);
    await tx.delete(restaurants).where(eq(restaurants.id, restaurantId)); // cascades to every table, key included
    return docs.map((d) => d.storageKey);
  });
  forgetCachedKey(restaurantId);
  await logSecurityEvent({
    type: "tenant.deleted",
    severity: "info",
    restaurantId,
    details: { objects: keys.length, crypto_shredded: true },
  });

  let failed = 0;
  for (const key of keys) {
    try {
      await store.delete(key);
    } catch {
      failed++;
    }
  }
  return { objects: keys.length, failed };
}
