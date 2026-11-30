// Food cost, margin and menu classification.
// Pure functions: no database dependency, testable in isolation.
import { toBase, UnitError, type BaseUnit } from "./units";

export interface RecipeItem {
  ingredientId: string;
  qty: number; // NET quantity on the plate
  unit: string;
  lossPct: number; // prep loss (peeling, trimming, cooking), in %
}

export interface IngredientCost {
  name: string;
  baseUnit: BaseUnit;
  pricePerBaseUnit: number | null; // null until an invoice provides a price
}

export interface DishCost {
  cost: number; // food cost of one portion, excl. VAT
  lines: { ingredientId: string; grossBaseQty: number; cost: number }[];
  missingPrices: string[]; // ingredients without a price: the cost is underestimated
  unitErrors: string[];
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

/**
 * Cost of one portion. The purchased quantity is the net quantity divided by the
 * yield: 100 g net with 20% loss requires 100 / 0.8 = 125 g purchased.
 */
export function dishCost(items: RecipeItem[], ingredients: Map<string, IngredientCost>): DishCost {
  const out: DishCost = { cost: 0, lines: [], missingPrices: [], unitErrors: [] };

  for (const item of items) {
    const ing = ingredients.get(item.ingredientId);
    if (!ing) {
      out.unitErrors.push(`Ingrédient inconnu : ${item.ingredientId}`);
      continue;
    }
    let netBaseQty: number;
    try {
      netBaseQty = toBase(item.qty, item.unit, ing.baseUnit);
    } catch (e) {
      if (e instanceof UnitError) {
        out.unitErrors.push(`${ing.name} : ${e.message}`);
        continue;
      }
      throw e;
    }
    const grossBaseQty = netBaseQty / (1 - item.lossPct / 100);
    if (ing.pricePerBaseUnit === null) {
      out.missingPrices.push(ing.name);
      continue;
    }
    const cost = grossBaseQty * ing.pricePerBaseUnit;
    out.lines.push({ ingredientId: item.ingredientId, grossBaseQty, cost });
    out.cost += cost;
  }

  out.cost = round(out.cost, 4);
  return out;
}

export interface DishMargin {
  priceHt: number;
  cost: number;
  margin: number; // gross margin per portion, excl. VAT
  marginPct: number; // margin / price excl. VAT
  foodCostPct: number; // cost / price excl. VAT
}

export function dishMargin(priceTtc: number, vatRate: number, cost: number): DishMargin {
  const priceHt = priceTtc / (1 + vatRate);
  const margin = priceHt - cost;
  return {
    priceHt: round(priceHt),
    cost: round(cost),
    margin: round(margin),
    marginPct: priceHt > 0 ? round((margin / priceHt) * 100, 1) : 0,
    foodCostPct: priceHt > 0 ? round((cost / priceHt) * 100, 1) : 0,
  };
}

export type MenuClass = "star" | "plowhorse" | "puzzle" | "dog";

/**
 * Menu engineering (Kasavana & Smith method):
 * - popular when its share of sales ≥ 70% of the average share (0.7 / number of dishes);
 * - profitable when its unit margin ≥ the sales-weighted average margin.
 * star = popular and profitable, plowhorse = popular but less profitable,
 * puzzle = profitable but rarely sold, dog = neither.
 */
export function classifyMenu(dishes: { id: string; margin: number; qtySold: number }[]): Map<string, MenuClass> {
  const result = new Map<string, MenuClass>();
  const totalQty = dishes.reduce((s, d) => s + d.qtySold, 0);
  if (dishes.length === 0 || totalQty === 0) return result;

  const popularityThreshold = 0.7 / dishes.length;
  const avgMargin = dishes.reduce((s, d) => s + d.margin * d.qtySold, 0) / totalQty;

  for (const d of dishes) {
    const popular = d.qtySold / totalQty >= popularityThreshold;
    const profitable = d.margin >= avgMargin;
    result.set(d.id, popular ? (profitable ? "star" : "plowhorse") : profitable ? "puzzle" : "dog");
  }
  return result;
}
