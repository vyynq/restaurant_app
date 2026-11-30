import { describe, expect, it } from "vitest";
import { ExtractedInvoice, fileSha256, linesToReview } from "./invoice";

const base = {
  supplierName: "Metro",
  issuedAt: "2026-11-20",
  totalHt: 37.5,
  lines: [
    { label: "Crème 35% 1L", qty: 6, unit: "l", unitPriceHt: 5.0, confidence: 0.95 },
    { label: "Beurre doux 1kg", qty: 1, unit: "kg", unitPriceHt: 7.5, confidence: 0.6 },
  ],
};

describe("ExtractedInvoice", () => {
  it("accepts a valid model output", () => {
    expect(ExtractedInvoice.parse(base).lines).toHaveLength(2);
  });

  it("rejects a negative quantity", () => {
    const bad = { ...base, lines: [{ ...base.lines[0], qty: -1 }] };
    expect(() => ExtractedInvoice.parse(bad)).toThrow();
  });
});

describe("linesToReview", () => {
  it("flags only low-confidence lines when the total matches", () => {
    expect(linesToReview(base)).toEqual([1]);
  });

  it("flags every line when the total does not match", () => {
    expect(linesToReview({ ...base, totalHt: 50 })).toEqual([0, 1]);
  });
});

describe("fileSha256", () => {
  it("gives the same fingerprint for the same file", () => {
    expect(fileSha256(Buffer.from("abc"))).toBe(fileSha256(Buffer.from("abc")));
    expect(fileSha256(Buffer.from("abc"))).not.toBe(fileSha256(Buffer.from("abd")));
  });
});
