import { describe, expect, it } from "vitest";
import { describePriceIncrease, detectPriceIncrease } from "./price-alerts";

const history = [
  { pricePerBaseUnit: 4.2, date: "2026-09-02", supplier: "Metro" },
  { pricePerBaseUnit: 4.4, date: "2026-10-05", supplier: "Metro" },
];

describe("detectPriceIncrease", () => {
  it("détecte une hausse au-dessus du seuil par rapport au DERNIER prix", () => {
    const c = detectPriceIncrease(history, { pricePerBaseUnit: 5.2, date: "2026-11-12", supplier: "Metro" }, 5, 30);
    expect(c?.changePct).toBe(18.2); // 4,40 -> 5,20
    expect(c?.previous.date).toBe("2026-10-05");
    expect(c?.monthlyImpact).toBe(24); // 0,80 € × 30 l
  });

  it("ignore une hausse sous le seuil et les baisses", () => {
    expect(detectPriceIncrease(history, { pricePerBaseUnit: 4.5, date: "2026-11-12" }, 5)).toBeNull();
    expect(detectPriceIncrease(history, { pricePerBaseUnit: 3.9, date: "2026-11-12" }, 5)).toBeNull();
  });

  it("ignore l'historique postérieur (facture ancienne importée en retard)", () => {
    expect(detectPriceIncrease(history, { pricePerBaseUnit: 4.9, date: "2026-09-10" }, 5)?.previous.date)
      .toBe("2026-09-02");
  });

  it("n'alerte pas sans prix antérieur", () => {
    expect(detectPriceIncrease([], { pricePerBaseUnit: 5, date: "2026-11-12" }, 5)).toBeNull();
  });
});

describe("describePriceIncrease", () => {
  it("rédige un message clair", () => {
    const c = detectPriceIncrease(history, { pricePerBaseUnit: 5.2, date: "2026-11-12", supplier: "Metro" }, 5, 30)!;
    // Intl insère des espaces insécables (fines) en français : on les normalise pour comparer.
    expect(describePriceIncrease("Crème 35 %", c).replace(/[\u202f\u00a0]/g, " ")).toBe(
      "Crème 35 % chez Metro : 4,40 € → 5,20 € (+18,2 %), soit environ 24,00 € de plus par mois.",
    );
  });
});
