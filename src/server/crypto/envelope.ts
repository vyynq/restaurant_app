// Authenticated encryption primitives (threat T8). No I/O: pure functions over buffers.
//
// Format of an encrypted blob (version 1):
//   "CPE1" (4 bytes) | IV (12 bytes) | GCM tag (16 bytes) | ciphertext
// The associated data (AAD) binds a ciphertext to its context (restaurant, document):
// a blob copied into another tenant or swapped with another document fails to decrypt.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const MAGIC = Buffer.from("CPE1");
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const KEY_BYTES = 32; // AES-256

export class DecryptionError extends Error {}

export function newKey(): Buffer {
  return randomBytes(KEY_BYTES);
}

export function encrypt(key: Buffer, plaintext: Buffer, aad: string): Buffer {
  if (key.length !== KEY_BYTES) throw new Error("AES-256 requires a 32-byte key");
  const iv = randomBytes(IV_BYTES); // never reused: random 96-bit IV per message
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);
}

export function decrypt(key: Buffer, blob: Buffer, aad: string): Buffer {
  if (blob.length < MAGIC.length + IV_BYTES + TAG_BYTES || !blob.subarray(0, 4).equals(MAGIC)) {
    throw new DecryptionError("Not an encrypted blob (bad header)");
  }
  const iv = blob.subarray(4, 4 + IV_BYTES);
  const tag = blob.subarray(4 + IV_BYTES, 4 + IV_BYTES + TAG_BYTES);
  const ciphertext = blob.subarray(4 + IV_BYTES + TAG_BYTES);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    // Wrong key, wrong context or tampered data: GCM refuses all three the same way.
    throw new DecryptionError("Decryption failed (wrong key, wrong context or tampered data)");
  }
}

export const isEncryptedBlob = (blob: Buffer) => blob.length >= 4 && blob.subarray(0, 4).equals(MAGIC);
