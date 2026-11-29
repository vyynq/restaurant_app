import { describe, expect, it } from "vitest";
import { classifyMenu, dishCost, dishMargin, type IngredientCost } from "./costing";
import { toBase, UnitError } from "./units";

describe("toBase", () => {
  it("convertit grammes, centilitres et pièces", () => {
    expect(toBase(250, "g", "kg")).toBeCloseTo(0.25);
    expect(toBase(5, "cl", "l")).toBeCloseTo(0.05);
    expect(toBase(2, "Pièces", "piece")).toBe(2);
  });

  it("refuse de convertir une masse en volume", () => {
    expect(() => toBase(100, "g", "l")).toThrow(UnitError);
  });

  it("refuse une unité inconnue", () => {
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

  it("additionne les ingrédients et applique la perte", () => {
    const r = dishCost(
      [
        { ingredientId: "boeuf", qty: 150, unit: "g", lossPct: 0 }, // 0,15 × 12 = 1,80
        { ingredientId: "pain", qty: 1, unit: "piece", lossPct: 0 }, // 0,45
        { ingredientId: "creme", qty: 4, unit: "cl", lossPct: 20 }, // 0,04 / 0,8 × 5,2 = 0,26
      ],
      ingredients,
    );
    expect(r.cost).toBeCloseTo(2.51, 4);
    expect(r.missingPrices).toEqual([]);
    expect(r.unitErrors).toEqual([]);
  });

  it("signale les ingrédients sans prix et les erreurs d'unité", () => {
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
  it("calcule la marge sur le prix HT (TVA 10 %)", () => {
    const m = dishMargin(16.5, 0.1, 4.5); // 16,50 TTC -> 15,00 HT
    expect(m).toEqual({ priceHt: 15, cost: 4.5, margin: 10.5, marginPct: 70, foodCostPct: 30 });
  });
});

describe("classifyMenu", () => {
  it("range les plats dans les quatre cases", () => {
    const c = classifyMenu([
      { id: "burger", margin: 11, qtySold: 400 }, // populaire, rentable
      { id: "salade", margin: 6, qtySold: 350 }, // populaire, peu rentable
      { id: "homard", margin: 22, qtySold: 20 }, // peu vendu, rentable
      { id: "quiche", margin: 4, qtySold: 30 }, // ni l'un ni l'autre
    ]);
    expect(Object.fromEntries(c)).toEqual({
      burger: "star",
      salade: "plowhorse",
      homard: "puzzle",
      quiche: "dog",
    });
  });

  it("ne classe rien sans ventes", () => {
    expect(classifyMenu([{ id: "a", margin: 5, qtySold: 0 }]).size).toBe(0);
  });
});
