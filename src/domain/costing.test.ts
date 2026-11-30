import { describe, expect, it } from "vitest";
import { classifyMenu, dishCost, dishMargin, type IngredientCost } from "./costing";
import { toBase, UnitError } from "./units";

describe("toBase", () => {
  it("converts grams, centiliters and pieces", () => {
    expect(toBase(250, "g", "kg")).toBeCloseTo(0.25);
    expect(toBase(5, "cl", "l")).toBeCloseTo(0.05);
    expect(toBase(2, "Pièces", "piece")).toBe(2);
  });

  it("refuses to convert a mass into a volume", () => {
    expect(() => toBase(100, "g", "l")).toThrow(UnitError);
  });

  it("refuses an unknown unit", () => {
    expect(() => toBase(1, "poignée", "kg")).toThrow(UnitError);
  });
});

describe("dishCost", () => {
  const ingredients = new Map<string, IngredientCost>([
    ["boeuf", { name: "Bœuf haché", baseUnit: "kg", pricePerBaseUnit: 12 }],
    ["pain", { name: "Pain burger", baseUnit: "piece", pricePerBaseUnit: 0.45 }],
    ["creme", { name: "Crème 35 %", baseUnit: "l", pricePerBaseUnit: 5.2 }],
    ["truffe", { name: "Truffe", baseUnit: "kg", pricePerBaseUnit: null }],
  ]);

  it("sums ingredients and applies prep loss", () => {
    const r = dishCost(
      [
        { ingredientId: "boeuf", qty: 150, unit: "g", lossPct: 0 }, // 0.15 × 12 = 1.80
        { ingredientId: "pain", qty: 1, unit: "piece", lossPct: 0 }, // 0.45
        { ingredientId: "creme", qty: 4, unit: "cl", lossPct: 20 }, // 0.04 / 0.8 × 5.2 = 0.26
      ],
      ingredients,
    );
    expect(r.cost).toBeCloseTo(2.51, 4);
    expect(r.missingPrices).toEqual([]);
    expect(r.unitErrors).toEqual([]);
  });

  it("reports ingredients without a price and unit errors", () => {
    const r = dishCost(
      [
        { ingredientId: "truffe", qty: 5, unit: "g", lossPct: 0 },
        { ingredientId: "creme", qty: 100, unit: "g", lossPct: 0 },
      ],
      ingredients,
    );
    expect(r.cost).toBe(0);
    expect(r.missingPrices).toEqual(["Truffe"]);
    expect(r.unitErrors).toHaveLength(1);
  });
});

describe("dishMargin", () => {
  it("computes the margin on the price excl. VAT (10% VAT)", () => {
    const m = dishMargin(16.5, 0.1, 4.5); // 16.50 incl. VAT -> 15.00 excl. VAT
    expect(m).toEqual({ priceHt: 15, cost: 4.5, margin: 10.5, marginPct: 70, foodCostPct: 30 });
  });
});

describe("classifyMenu", () => {
  it("puts dishes in the four quadrants", () => {
    const c = classifyMenu([
      { id: "burger", margin: 11, qtySold: 400 }, // popular, profitable
      { id: "salade", margin: 6, qtySold: 350 }, // popular, less profitable
      { id: "homard", margin: 22, qtySold: 20 }, // rarely sold, profitable
      { id: "quiche", margin: 4, qtySold: 30 }, // neither
    ]);
    expect(Object.fromEntries(c)).toEqual({
      burger: "star",
      salade: "plowhorse",
      homard: "puzzle",
      quiche: "dog",
    });
  });

  it("classifies nothing without sales", () => {
    expect(classifyMenu([{ id: "a", margin: 5, qtySold: 0 }]).size).toBe(0);
  });
});
