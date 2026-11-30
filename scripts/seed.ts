// Demo account and restaurant.
// Goes through Better Auth and withTenant like the app: the seed is subject to RLS too.
// The restaurant data (dishes, ingredients) is French on purpose: it is shown in the UI.
import { createAuth } from "../src/server/auth-config";
import { createRestaurantForUser } from "../src/server/accounts";
import { withTenant } from "../src/server/db/tenant";
import { pool } from "../src/server/db/client";
import { dishes, ingredientPrices, ingredients, recipeItems, sales } from "../src/server/db/schema";

export const DEMO_EMAIL = process.env.DEMO_EMAIL ?? "demo@copilote.local";
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "demo-copilote-2026";

async function main() {
  let userId: string;
  try {
    const res = await createAuth().api.signUpEmail({
      body: { name: "Camille Démo", email: DEMO_EMAIL, password: DEMO_PASSWORD },
    });
    userId = res.user.id;
  } catch {
    console.log(`Account ${DEMO_EMAIL} already exists: nothing to do.`);
    await pool.end();
    return;
  }
  const restaurantId = await createRestaurantForUser(userId, "Le Bistrot de démo");

  await withTenant(restaurantId, async (tx) => {

    const ing = await tx.insert(ingredients).values([
      { restaurantId, name: "Bœuf haché 15 %", baseUnit: "kg" },
      { restaurantId, name: "Pain burger", baseUnit: "piece" },
      { restaurantId, name: "Cheddar", baseUnit: "kg" },
      { restaurantId, name: "Pommes de terre", baseUnit: "kg" },
      { restaurantId, name: "Huile de friture", baseUnit: "l" },
      { restaurantId, name: "Saumon frais", baseUnit: "kg" },
      { restaurantId, name: "Riz", baseUnit: "kg" },
      { restaurantId, name: "Crème 35 %", baseUnit: "l" },
      { restaurantId, name: "Œufs", baseUnit: "piece" },
    ]).returning();
    const id = Object.fromEntries(ing.map((i) => [i.name, i.id]));

    const prices: [string, number][] = [
      ["Bœuf haché 15 %", 11.9], ["Pain burger", 0.42], ["Cheddar", 14.5],
      ["Pommes de terre", 1.1], ["Huile de friture", 2.8], ["Saumon frais", 24.0],
      ["Riz", 2.2], ["Crème 35 %", 5.2], ["Œufs", 0.32],
    ];
    await tx.insert(ingredientPrices).values(
      prices.map(([name, p]) => ({
        restaurantId, ingredientId: id[name], pricePerBaseUnit: String(p), effectiveAt: "2026-11-01",
      })),
    );

    const ds = await tx.insert(dishes).values([
      { restaurantId, name: "Burger maison et frites", priceTtc: "17.50" },
      { restaurantId, name: "Pavé de saumon, riz crémeux", priceTtc: "21.00" },
      { restaurantId, name: "Crème brûlée", priceTtc: "7.50" },
    ]).returning();
    const dish = Object.fromEntries(ds.map((d) => [d.name, d.id]));

    const r = (d: string, i: string, qty: number, unit: string, lossPct = 0) => ({
      restaurantId, dishId: dish[d], ingredientId: id[i], qty: String(qty), unit, lossPct: String(lossPct),
    });
    await tx.insert(recipeItems).values([
      r("Burger maison et frites", "Bœuf haché 15 %", 180, "g"),
      r("Burger maison et frites", "Pain burger", 1, "piece"),
      r("Burger maison et frites", "Cheddar", 30, "g"),
      r("Burger maison et frites", "Pommes de terre", 200, "g", 20),
      r("Burger maison et frites", "Huile de friture", 3, "cl"),
      r("Pavé de saumon, riz crémeux", "Saumon frais", 160, "g", 10),
      r("Pavé de saumon, riz crémeux", "Riz", 80, "g"),
      r("Pavé de saumon, riz crémeux", "Crème 35 %", 5, "cl"),
      r("Crème brûlée", "Crème 35 %", 12, "cl"),
      r("Crème brûlée", "Œufs", 2, "piece"),
    ]);

    await tx.insert(sales).values([
      { restaurantId, dishId: dish["Burger maison et frites"], periodStart: "2026-11-01", periodEnd: "2026-11-28", qty: 412 },
      { restaurantId, dishId: dish["Pavé de saumon, riz crémeux"], periodStart: "2026-11-01", periodEnd: "2026-11-28", qty: 138 },
      { restaurantId, dishId: dish["Crème brûlée"], periodStart: "2026-11-01", periodEnd: "2026-11-28", qty: 265 },
    ]);
  });
  console.log(`Demo account created.\n  Email:    ${DEMO_EMAIL}\n  Password: ${DEMO_PASSWORD}`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
