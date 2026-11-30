// Cross-tenant leak fuzzer (threat T1).
//
// Creates two restaurants, A and B, and plants unique random "canaries" in B's data.
// Then calls EVERY route listed in the Next.js build manifest, as A and anonymously,
// substituting B's identifiers into dynamic segments. Any canary from B showing up in a
// response is a leak. Routes are discovered from the build, so a new page or API route is
// fuzzed automatically even if nobody remembers to add it here.
//
// A positive control checks that A can see its own canary: otherwise "no leak" could just
// mean "the fuzzer saw nothing".
//
// Usage: npm run build && npm start (in another terminal), then npm run test:tenants
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createAuth } from "../src/server/auth-config";
import { createRestaurantForUser } from "../src/server/accounts";
import { ingestDocument } from "../src/server/documents/ingest";
import { storeFromEnv } from "../src/server/storage";
import { withTenant } from "../src/server/db/tenant";
import { db, pool } from "../src/server/db/client";
import { authUser, dishes, restaurants } from "../src/server/db/schema";

const BASE = process.env.FUZZ_BASE_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const PASSWORD = "fuzz-password-0123456789";
const canary = (label: string) => `CANARY${label}${randomBytes(6).toString("hex")}`;

type Tenant = {
  userId: string; email: string; restaurantId: string; inboxToken: string;
  documentId: string; invoiceId: string; canaries: string[];
};

async function createTenant(label: string): Promise<Tenant> {
  const email = `fuzz-${label.toLowerCase()}-${randomBytes(4).toString("hex")}@fuzz.local`;
  const res = await createAuth().api.signUpEmail({ body: { name: `Fuzz ${label}`, email, password: PASSWORD } });
  const nameCanary = canary(label);
  const restaurantId = await createRestaurantForUser(res.user.id, `Resto ${nameCanary}`);

  const dishCanary = canary(label);
  await withTenant(restaurantId, (tx) => tx.insert(dishes).values({ restaurantId, name: `Plat ${dishCanary}`, priceTtc: "12.00" }));

  const fileCanary = canary(label);
  const doc = await ingestDocument({
    restaurantId,
    data: Buffer.concat([Buffer.from(`%PDF-1.7\n${fileCanary}\n`), randomBytes(2048)]),
    filename: `facture-${fileCanary}.pdf`,
    mimeType: "application/pdf",
    kind: "invoice",
    source: "upload",
  }, { store: storeFromEnv(), enqueueExtraction: async () => {} });
  if (doc.status !== "stored" || !doc.invoiceId) throw new Error(`Could not seed a document for ${label}`);

  const [r] = await withTenant(restaurantId, (tx) =>
    tx.select({ inboxToken: restaurants.inboxToken }).from(restaurants));

  return {
    userId: res.user.id, email, restaurantId, inboxToken: r.inboxToken,
    documentId: doc.documentId, invoiceId: doc.invoiceId,
    canaries: [nameCanary, dishCanary, fileCanary, r.inboxToken, doc.documentId, restaurantId],
  };
}

async function signIn(email: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`Sign-in failed (${res.status}). Is the app running at ${BASE}?`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

/** "/(app)/documents/[id]/page" -> { path: "/documents/[id]", kind: "page" } */
async function discoverRoutes(): Promise<{ path: string; kind: "page" | "route" }[]> {
  const manifest = JSON.parse(await readFile(path.join(process.cwd(), ".next/server/app-paths-manifest.json"), "utf8"));
  return Object.keys(manifest)
    .map((key) => {
      const kind = key.endsWith("/route") ? "route" as const : "page" as const;
      const p = key.replace(/\/(page|route)$/, "").replace(/\/\([^)]+\)/g, "") || "/";
      return { path: p, kind };
    })
    .filter((r) => !/^\/(_global-error|_not-found|favicon\.ico)$/.test(r.path))
    .filter((r) => !r.path.includes("[...")); // catch-alls (Better Auth) are probed explicitly below
}

function expand(routePath: string, values: string[]): string[] {
  if (!routePath.includes("[")) return [routePath];
  return values.map((v) => routePath.replace(/\[[^\]]+\]/g, v));
}

interface Finding { who: string; method: string; url: string; status: number; leaked: string[] }

async function probe(who: string, cookie: string | null, method: string, url: string, forbidden: string[]): Promise<Finding | null> {
  const res = await fetch(`${BASE}${url}`, {
    method, redirect: "manual",
    headers: { ...(cookie ? { cookie } : {}), origin: BASE },
    body: method === "POST" ? new FormData() : undefined,
  });
  const body = await res.text();
  // An identifier we put in the URL is echoed back by Next.js (route params, ?next=):
  // that is not a leak. B's content canaries (names, filenames) still catch real leaks.
  const checked = forbidden.filter((c) => !url.includes(c));
  const leaked = checked.filter((c) => body.includes(c) || (res.headers.get("location") ?? "").includes(c));
  return leaked.length ? { who, method, url, status: res.status, leaked } : null;
}

async function main() {
  const a = await createTenant("A");
  const b = await createTenant("B");
  const findings: Finding[] = [];
  let requests = 0;

  try {
    const cookieA = await signIn(a.email);
    const routes = await discoverRoutes();
    const values = [b.documentId, b.invoiceId, b.restaurantId, b.userId, a.documentId, "00000000-0000-0000-0000-000000000000"];

    // Positive control: A must see its own canary, or the fuzzer proves nothing.
    const own = await fetch(`${BASE}/documents/${a.documentId}`, { headers: { cookie: cookieA } });
    const ownBody = await own.text();
    if (!a.canaries.some((c) => ownBody.includes(c))) {
      throw new Error("Positive control failed: A cannot see its own document. Results would be meaningless.");
    }

    const extra = [
      { method: "GET", url: "/api/auth/get-session" },
      { method: "GET", url: `/api/documents/${b.documentId}/file?inline=1` },
    ];

    for (const r of routes) {
      for (const url of expand(r.path, values)) {
        const methods = r.kind === "route" ? ["GET", "POST"] : ["GET"];
        for (const method of methods) {
          for (const [who, cookie, forbidden] of [
            ["A", cookieA, b.canaries],
            ["anonymous", null, [...a.canaries, ...b.canaries]],
          ] as const) {
            requests++;
            const f = await probe(who, cookie, method, url, [...forbidden]);
            if (f) findings.push(f);
          }
        }
      }
    }
    for (const e of extra) {
      requests++;
      const f = await probe("A", cookieA, e.method, e.url, b.canaries);
      if (f) findings.push(f);
    }

    console.log(`Routes discovered: ${routes.map((r) => r.path).join(", ")}`);
    console.log(`Requests sent: ${requests}`);
    if (findings.length === 0) {
      console.log("✓ No cross-tenant leak detected (positive control passed).");
    } else {
      console.error(`✗ ${findings.length} leak(s):`);
      for (const f of findings) console.error(`  ${f.who} ${f.method} ${f.url} -> ${f.status}, leaked: ${f.leaked.join(", ")}`);
      process.exitCode = 1;
    }
  } finally {
    for (const t of [a, b]) {
      await db.delete(authUser).where(eq(authUser.id, t.userId));
      await withTenant(t.restaurantId, (tx) => tx.delete(restaurants).where(eq(restaurants.id, t.restaurantId)));
    }
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
