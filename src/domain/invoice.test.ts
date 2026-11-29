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
  it("valide une sortie de modèle correcte", () => {
    expect(ExtractedInvoice.parse(base).lines).toHaveLength(2);
  });

  it("rejette une quantité négative", () => {
    const bad = { ...base, lines: [{ ...base.lines[0], qty: -1 }] };
    expect(() => ExtractedInvoice.parse(bad)).toThrow();
  });
});

describe("linesToReview", () => {
  it("ne remonte que les lignes à faible confiance quand le total colle", () => {
    expect(linesToReview(base)).toEqual([1]);
  });

  it("remonte toutes les lignes quand le total ne colle pas", () => {
    expect(linesToReview({ ...base, totalHt: 50 })).toEqual([0, 1]);
  });
});

describe("fileSha256", () => {
  it("donne la même empreinte pour le même fichier", () => {
    expect(fileSha256(Buffer.from("abc"))).toBe(fileSha256(Buffer.from("abc")));
    expect(fileSha256(Buffer.from("abc"))).not.toBe(fileSha256(Buffer.from("abd")));
  });
});
