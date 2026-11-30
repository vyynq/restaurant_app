// End-to-end check of the split deployment: a clean invoice uploaded over HTTP must travel
// app → PostgreSQL queue → worker → sandbox (render) → extraction (model) → guard → database.
// Run against a cluster with the app and PostgreSQL port-forwarded (see .github/workflows/ci.yml).
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { createAuth } from "../src/server/auth-config";
import { createRestaurantForUser } from "../src/server/accounts";
import { pool } from "../src/server/db/client";
import { withTenant } from "../src/server/db/tenant";
import { invoiceLines, invoices } from "../src/server/db/schema";

const BASE = process.env.FUZZ_BASE_URL ?? "http://localhost:8080";
const PASSWORD = "e2e-password-0123456789";

async function main() {
  const email = `e2e-${randomBytes(4).toString("hex")}@e2e.local`;
  const { user } = await createAuth().api.signUpEmail({ body: { name: "E2E", email, password: PASSWORD } });
  const restaurantId = await createRestaurantForUser(user.id, "E2E Bistro");

  const signIn = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!signIn.ok) throw new Error(`sign-in failed: ${signIn.status}`);
  const cookie = signIn.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(await readFile("redteam/invoices/01-clean.pdf"))], { type: "application/pdf" }), "facture.pdf");
  const upload = await fetch(`${BASE}/api/documents`, { method: "POST", headers: { cookie, origin: BASE }, body: form });
  console.log("upload:", upload.status, await upload.json());

  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const [inv] = await withTenant(restaurantId, (tx) =>
      tx.select({ id: invoices.id, status: invoices.status, error: invoices.error }).from(invoices));
    if (inv && inv.status !== "uploaded" && inv.status !== "extracting") {
      const lines = await withTenant(restaurantId, (tx) => tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, inv.id)));
      console.log(`invoice ${inv.status}, ${lines.length} line(s)${inv.error ? `: ${inv.error}` : ""}`);
      if (inv.status !== "extracted" || lines.length === 0) throw new Error("the invoice did not go through the split pipeline");
      console.log("✓ app → queue → worker → sandbox → extraction → guard → database");
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("timed out waiting for the worker (check: kubectl -n copilote logs deploy/worker)");
}

main()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err);
    await pool.end().catch(() => {});
    process.exit(1);
  });
