// Calcul du coût matière, de la marge et du classement de la carte.
// Fonctions pures : aucune dépendance à la base, testables isolément.
import { toBase, UnitError, type BaseUnit } from "./units";

export interface RecipeItem {
  ingredientId: string;
  qty: number; // quantité NETTE dans l'assiette
  unit: string;
  lossPct: number; // perte à la préparation (épluchage, parage, cuisson), en %
}

export interface IngredientCost {
  name: string;
  baseUnit: BaseUnit;
  pricePerBaseUnit: number | null; // null tant qu'aucune facture n'a donné de prix
}

export interface DishCost {
  cost: number; // coût matière d'une portion, HT
  lines: { ingredientId: string; grossBaseQty: number; cost: number }[];
  missingPrices: string[]; // ingrédients sans prix : le coût est sous-estimé
  unitErrors: string[];
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

/**
 * Coût d'une portion. La quantité achetée est la quantité nette divisée par le
 * rendement : 100 g net avec 20 % de perte demandent 100 / 0,8 = 125 g achetés.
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
  margin: number; // marge brute par portion, HT
  marginPct: number; // marge / prix HT
  foodCostPct: number; // coût / prix HT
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
 * Menu engineering (méthode Kasavana & Smith) :
 * - populaire si sa part des ventes ≥ 70 % de la part moyenne (0,7 / nombre de plats) ;
 * - rentable si sa marge unitaire ≥ la marge moyenne pondérée par les ventes.
 * star = populaire et rentable, plowhorse = populaire peu rentable,
 * puzzle = rentable peu vendu, dog = ni l'un ni l'autre.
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
