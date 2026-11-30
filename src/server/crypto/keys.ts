// Per-restaurant data keys, wrapped by a master key (envelope encryption, threat T8).
//
//   master key (KEK)  — 32 bytes from MASTER_KEY, never stored in the database.
//                       Later: HashiCorp Vault Transit or a cloud KMS behind the same interface.
//   data key (DEK)    — one per restaurant, random, stored only wrapped (tenant_keys).
//
// Destroying a restaurant's DEK makes all its encrypted documents unreadable everywhere:
// that is crypto-shredding.
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { decrypt, encrypt, newKey } from "@/server/crypto/envelope";
import { withTenant } from "@/server/db/tenant";
import { tenantKeys } from "@/server/db/schema";

export interface KeyEncryptionKey {
  readonly id: string;
  wrap(dek: Buffer, restaurantId: string): Buffer;
  unwrap(wrapped: Buffer, restaurantId: string): Buffer;
}

/** Master key read from the environment. The id is a fingerprint, never the key itself. */
export function kekFromEnv(env: Record<string, string | undefined> = process.env): KeyEncryptionKey {
  const raw = env.MASTER_KEY;
  if (!raw) throw new Error("MASTER_KEY is missing (generate one with: openssl rand -base64 32)");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("MASTER_KEY must be 32 bytes, base64-encoded");
  const id = `env:${createHash("sha256").update(key).digest("hex").slice(0, 12)}`;
  const aad = (restaurantId: string) => `dek-wrap/v1:${restaurantId}`;
  return {
    id,
    wrap: (dek, restaurantId) => encrypt(key, dek, aad(restaurantId)),
    unwrap: (wrapped, restaurantId) => decrypt(key, wrapped, aad(restaurantId)),
  };
}

// Unwrapped keys are cached briefly to avoid a database round trip per document.
// After crypto-shredding, another process may keep a cached key for at most this long,
// but the restaurant's rows are gone, so nothing can be fetched to decrypt.
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { key: Buffer; expires: number }>();

export function forgetCachedKey(restaurantId: string) {
  cache.delete(restaurantId);
}

/**
 * Returns the restaurant's data key, creating it on first use.
 * With `create: false`, returns null when no key exists (e.g. after crypto-shredding).
 */
export async function getTenantKey(
  restaurantId: string,
  opts: { create?: boolean; kek?: KeyEncryptionKey } = {},
): Promise<Buffer | null> {
  const hit = cache.get(restaurantId);
  if (hit && hit.expires > Date.now()) return hit.key;

  const kek = opts.kek ?? kekFromEnv();
  const create = opts.create ?? true;
  const key = await withTenant(restaurantId, async (tx) => {
    const [row] = await tx.select().from(tenantKeys).where(eq(tenantKeys.restaurantId, restaurantId));
    if (row) return kek.unwrap(Buffer.from(row.wrappedDek), restaurantId);
    if (!create) return null;
    const dek = newKey();
    await tx.insert(tenantKeys)
      .values({ restaurantId, kekId: kek.id, wrappedDek: kek.wrap(dek, restaurantId) })
      .onConflictDoNothing();
    // Another request may have created it concurrently: always use the stored one.
    const [stored] = await tx.select().from(tenantKeys).where(eq(tenantKeys.restaurantId, restaurantId));
    return kek.unwrap(Buffer.from(stored.wrappedDek), restaurantId);
  });

  if (key) cache.set(restaurantId, { key, expires: Date.now() + CACHE_TTL_MS });
  return key;
}
