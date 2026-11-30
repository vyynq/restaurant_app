// Deletes a restaurant with crypto-shredding (threat T8, principle 1).
// Usage: npm run tenant:delete -- <restaurant-id>
import { deleteRestaurant } from "../src/server/accounts";
import { pool } from "../src/server/db/client";
import { storeFromEnv } from "../src/server/storage";

async function main() {
  const id = process.argv[2];
  if (!id) throw new Error("Usage: npm run tenant:delete -- <restaurant-id>");
  const res = await deleteRestaurant(id, storeFromEnv());
  console.log(`Restaurant ${id} deleted. Data key destroyed; ${res.objects - res.failed}/${res.objects} stored objects removed.`);
  if (res.failed > 0) console.log("Objects that could not be removed are ciphertext only: unreadable without the destroyed key.");
  await pool.end();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
