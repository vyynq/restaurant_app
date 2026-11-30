// Reading and sealing document contents (threat T8).
// Objects are encrypted with the restaurant's data key; the associated data binds each
// ciphertext to its restaurant and its fingerprint, so a blob moved elsewhere fails to decrypt.
import { decrypt, encrypt } from "@/server/crypto/envelope";
import { getTenantKey } from "@/server/crypto/keys";
import type { ObjectStore } from "@/server/storage";

export const ENCRYPTION_SCHEME = "aes-256-gcm/v1" as const;

const aad = (restaurantId: string, sha256: string) => `document/v1:${restaurantId}:${sha256}`;

export async function sealDocument(restaurantId: string, sha256: string, data: Buffer): Promise<Buffer> {
  const key = await getTenantKey(restaurantId);
  return encrypt(key!, data, aad(restaurantId, sha256));
}

export class DocumentShreddedError extends Error {}

/** Returns the original bytes of a document, decrypting them when needed. */
export async function readDocumentContent(
  restaurantId: string,
  doc: { storageKey: string; sha256: string; encryption: string },
  store: ObjectStore,
): Promise<Buffer> {
  const stored = await store.get(doc.storageKey);
  if (doc.encryption === "none") return stored;
  const key = await getTenantKey(restaurantId, { create: false });
  if (!key) throw new DocumentShreddedError("The restaurant's data key no longer exists");
  return decrypt(key, stored, aad(restaurantId, doc.sha256));
}
