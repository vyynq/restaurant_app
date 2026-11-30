import { describe, expect, it } from "vitest";
import { describePriceIncrease, detectPriceIncrease } from "./price-alerts";

const history = [
  { pricePerBaseUnit: 4.2, date: "2026-09-02", supplier: "Metro" },
  { pricePerBaseUnit: 4.4, date: "2026-10-05", supplier: "Metro" },
];

describe("detectPriceIncrease", () => {
  it("detects an increase above the threshold against the LAST price", () => {
    const c = detectPriceIncrease(history, { pricePerBaseUnit: 5.2, date: "2026-11-12", supplier: "Metro" }, 5, 30);
    expect(c?.changePct).toBe(18.2); // 4.40 -> 5.20
    expect(c?.previous.date).toBe("2026-10-05");
    expect(c?.monthlyImpact).toBe(24); // €0.80 × 30 l
  });

  it("ignores increases below the threshold and decreases", () => {
    expect(detectPriceIncrease(history, { pricePerBaseUnit: 4.5, date: "2026-11-12" }, 5)).toBeNull();
    expect(detectPriceIncrease(history, { pricePerBaseUnit: 3.9, date: "2026-11-12" }, 5)).toBeNull();
  });

  it("ignores later history (old invoice imported late)", () => {
    expect(detectPriceIncrease(history, { pricePerBaseUnit: 4.9, date: "2026-09-10" }, 5)?.previous.date)
      .toBe("2026-09-02");
  });

  it("does not alert without an earlier price", () => {
    expect(detectPriceIncrease([], { pricePerBaseUnit: 5, date: "2026-11-12" }, 5)).toBeNull();
  });
});

describe("describePriceIncrease", () => {
  it("writes a clear message (French, user-facing)", () => {
    const c = detectPriceIncrease(history, { pricePerBaseUnit: 5.2, date: "2026-11-12", supplier: "Metro" }, 5, 30)!;
    // Intl inserts (narrow) no-break spaces in French: normalize them before comparing.
    expect(describePriceIncrease("Crème 35 %", c).replace(/[\u202f\u00a0]/g, " ")).toBe(
      "Crème 35 % chez Metro : 4,40 € → 5,20 € (+18,2 %), soit environ 24,00 € de plus par mois.",
    );
  });
});
