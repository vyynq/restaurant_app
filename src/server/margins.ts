import { sql } from "drizzle-orm";
import { classifyMenu, dishCost, dishMargin, type IngredientCost, type MenuClass } from "@/domain/costing";
import type { BaseUnit } from "@/domain/units";
import { withTenant } from "@/server/db/tenant";

export interface DishMarginRow {
  id: string;
  name: string;
  priceTtc: number;
  priceHt: number;
  cost: number;
  margin: number;
  marginPct: number;
  foodCostPct: number;
  qtySold: number;
  menuClass: MenuClass | null;
  belowThreshold: boolean;
  warnings: string[];
}

/** Margin of each dish of a restaurant, at the last known price of each ingredient.
 * Warnings are user-facing, hence in French. */
export async function getDishMargins(restaurantId: string): Promise<{ threshold: number; rows: DishMarginRow[] }> {
  return withTenant(restaurantId, async (tx) => {
    const [restaurant] = (await tx.execute(sql`select margin_threshold_pct from restaurants`)).rows as {
      margin_threshold_pct: string;
    }[];

    // Last price per ingredient: LATERAL + LIMIT 1, served by the (ingredient_id, effective_at DESC) index.
    const ings = (await tx.execute(sql`
      select i.id, i.name, i.base_unit, p.price_per_base_unit
      from ingredients i
      left join lateral (
        select price_per_base_unit from ingredient_prices
        where ingredient_id = i.id order by effective_at desc limit 1
      ) p on true`)).rows as { id: string; name: string; base_unit: BaseUnit; price_per_base_unit: string | null }[];

    const dishRows = (await tx.execute(sql`
      select d.id, d.name, d.price_ttc, d.vat_rate, coalesce(sum(s.qty), 0)::int as qty_sold
      from dishes d left join sales s on s.dish_id = d.id
      group by d.id order by d.name`)).rows as {
      id: string; name: string; price_ttc: string; vat_rate: string; qty_sold: number;
    }[];

    const items = (await tx.execute(sql`select dish_id, ingredient_id, qty, unit, loss_pct from recipe_items`))
      .rows as { dish_id: string; ingredient_id: string; qty: string; unit: string; loss_pct: string }[];

    const catalog = new Map<string, IngredientCost>(
      ings.map((i) => [i.id, {
        name: i.name,
        baseUnit: i.base_unit,
        pricePerBaseUnit: i.price_per_base_unit === null ? null : Number(i.price_per_base_unit),
      }]),
    );

    const threshold = Number(restaurant?.margin_threshold_pct ?? 65);
    const rows: DishMarginRow[] = dishRows.map((d) => {
      const c = dishCost(
        items.filter((it) => it.dish_id === d.id).map((it) => ({
          ingredientId: it.ingredient_id, qty: Number(it.qty), unit: it.unit, lossPct: Number(it.loss_pct),
        })),
        catalog,
      );
      const m = dishMargin(Number(d.price_ttc), Number(d.vat_rate), c.cost);
      return {
        id: d.id,
        name: d.name,
        priceTtc: Number(d.price_ttc),
        ...m,
        qtySold: d.qty_sold,
        menuClass: null,
        belowThreshold: m.marginPct < threshold,
        warnings: [
          ...c.missingPrices.map((n) => `Prix manquant : ${n}`),
          ...c.unitErrors,
        ],
      };
    });

    const classes = classifyMenu(rows.map((r) => ({ id: r.id, margin: r.margin, qtySold: r.qtySold })));
    for (const r of rows) r.menuClass = classes.get(r.id) ?? null;
    return { threshold, rows };
  });
}
