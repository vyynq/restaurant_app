import { describe, expect, it } from "vitest";
import { DecryptionError, decrypt, encrypt, isEncryptedBlob, newKey } from "./envelope";

describe("envelope encryption", () => {
  const key = newKey();
  const data = Buffer.from("Facture Metro : crème 35 %, 6 × 4,92 €");

  it("round-trips and does not leak the plaintext", () => {
    const blob = encrypt(key, data, "restaurant:A/document:1");
    expect(isEncryptedBlob(blob)).toBe(true);
    expect(blob.includes(Buffer.from("Metro"))).toBe(false);
    expect(decrypt(key, blob, "restaurant:A/document:1")).toEqual(data);
  });

  it("uses a fresh IV: the same data never encrypts to the same bytes", () => {
    expect(encrypt(key, data, "x").equals(encrypt(key, data, "x"))).toBe(false);
  });

  it("refuses a wrong key, a wrong context and tampered data", () => {
    const blob = encrypt(key, data, "restaurant:A/document:1");
    expect(() => decrypt(newKey(), blob, "restaurant:A/document:1")).toThrow(DecryptionError);
    expect(() => decrypt(key, blob, "restaurant:B/document:1")).toThrow(DecryptionError);
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] ^= 0x01;
    expect(() => decrypt(key, tampered, "restaurant:A/document:1")).toThrow(DecryptionError);
  });

  it("refuses data that is not an encrypted blob", () => {
    expect(() => decrypt(key, Buffer.from("%PDF-1.7"), "x")).toThrow(DecryptionError);
  });
});
