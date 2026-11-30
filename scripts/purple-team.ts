// Purple-team exercise (threat T10): attack the running app, then prove each attack was seen.
//
// Red side: real HTTP attacks against FUZZ_BASE_URL / BETTER_AUTH_URL (default http://localhost:3000).
// Blue side: run the detection rules and assert that every expected rule raised an alert.
// Each run uses fresh attacker addresses and a fresh victim, so alerts never dedupe across runs.
//
//   npm start            (in another terminal)
//   npm run purple-team
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createAuth } from "../src/server/auth-config";
import { createRestaurantForUser } from "../src/server/accounts";
import { pool as appPool } from "../src/server/db/client";
import { detectorConnectionString, notify, RULES, runDetection } from "../src/server/security/detection";
import { DECOY_DOCUMENT_ID } from "../src/server/security/honeytokens";

const BASE = process.env.FUZZ_BASE_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const PASSWORD = "purple-password-0123456789";

/** A fresh documentation address (TEST-NET-2/3) per attacker. Behind the production reverse
 * proxy X-Forwarded-For is overwritten, so this only works against a local instance. */
const attackerIp = () => `198.51.${100 + (randomBytes(1)[0] % 14)}.${1 + (randomBytes(1)[0] % 254)}`;

async function post(path: string, body: unknown, ip: string, extra: Record<string, string> = {}) {
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": ip, "user-agent": "purple-team/1.0", ...extra },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function signInCookie(email: string, ip: string): Promise<string> {
  const res = await post("/api/auth/sign-in/email", { email, password: PASSWORD }, ip);
  if (!res.ok) throw new Error(`Sign-in failed (${res.status}). Is the app running at ${BASE}?`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

type Attack = { name: string; expects: string; run: () => Promise<void> };

async function main() {
  const detectorUrl = detectorConnectionString();
  if (!detectorUrl) throw new Error("DETECTOR_DATABASE_URL (or DATABASE_URL) is missing");

  // The victim: a fresh restaurant owner.
  const victimEmail = `purple-${randomBytes(4).toString("hex")}@purple.local`;
  const signUp = await createAuth().api.signUpEmail({ body: { name: "Purple victim", email: victimEmail, password: PASSWORD } });
  await createRestaurantForUser(signUp.user.id, "Purple Bistro");

  let stuffingIp = "";
  let victimCookie = "";

  const attacks: Attack[] = [
    {
      name: "Distributed brute force on one account (one request per address, under every rate limit)",
      expects: "R1-brute-force",
      run: async () => {
        for (let i = 0; i < 12; i++) await post("/api/auth/sign-in/email", { email: victimEmail, password: `guess-${i}-xxxxxxxx` }, attackerIp());
      },
    },
    {
      name: "Credential stuffing from one address (5 leaked accounts, then throttled)",
      expects: "R2-credential-stuffing",
      run: async () => {
        const ip = attackerIp();
        for (let i = 0; i < 5; i++) await post("/api/auth/sign-in/email", { email: `leaked-${i}-${randomBytes(3).toString("hex")}@example.com`, password: "Summer2026!!" }, ip);
        stuffingIp = ip;
      },
    },
    {
      name: "Keep hammering after being throttled",
      expects: "R8-throttled",
      run: async () => {
        let throttled = 0;
        for (let i = 0; i < 6; i++) {
          const res = await post("/api/auth/sign-in/email", { email: `leaked-x${i}@example.com`, password: "Summer2026!!" }, stuffingIp);
          if (res.status === 429) throttled++;
        }
        if (throttled < 3) throw new Error(`expected the rate limiter to answer 429, got ${throttled}× 429`);
      },
    },
    {
      name: "Sign in with a harvested admin address (decoy account)",
      expects: "R3-honeytoken",
      run: async () => {
        const res = await post("/api/auth/sign-in/email", { email: "admin@copilote.local", password: "admin-admin-admin" }, attackerIp());
        if (res.ok) throw new Error("the decoy account must never sign in");
      },
    },
    {
      name: "Vulnerability scanner probing /admin, /.env, /wp-login.php, /.git/config",
      expects: "R5-scanner",
      run: async () => {
        const ip = attackerIp();
        for (const path of ["/admin", "/.env", "/wp-login.php", "/.git/config"]) {
          const res = await fetch(`${BASE}${path}`, { headers: { "x-forwarded-for": ip, "user-agent": "Nuclei - Open-source project" }, redirect: "manual" });
          if (res.status !== 404) throw new Error(`${path} answered ${res.status}, expected the honeypot 404`);
        }
      },
    },
    {
      name: "Logged-in tenant enumerates other tenants' document ids (IDOR)",
      expects: "R4-idor-enumeration",
      run: async () => {
        const cookie = await signInCookie(victimEmail, attackerIp());
        for (let i = 0; i < 6; i++) {
          const res = await fetch(`${BASE}/api/documents/${randomUUID()}/file`, { headers: { cookie } });
          if (res.status !== 404) throw new Error(`random document id answered ${res.status}`);
        }
        victimCookie = cookie;
      },
    },
    {
      name: "Open the decoy document listed in robots.txt",
      expects: "R3-honeytoken",
      run: async () => {
        const robots = await (await fetch(`${BASE}/robots.txt`)).text();
        if (!robots.includes(DECOY_DOCUMENT_ID)) throw new Error("robots.txt does not advertise the decoy");
        await fetch(`${BASE}/api/documents/${DECOY_DOCUMENT_ID}/file`, { headers: { cookie: victimCookie } });
      },
    },
    {
      name: "Forge intake webhooks without the HMAC secret",
      expects: "R6-intake-abuse",
      run: async () => {
        const ip = attackerIp();
        for (let i = 0; i < 6; i++) {
          const res = await post("/api/inbound/email", { to: "x@factures.localhost" }, ip, {
            "x-inbound-timestamp": String(Math.floor(Date.now() / 1000)),
            "x-inbound-signature": randomBytes(32).toString("hex"),
          });
          if (res.status !== 401 && res.status !== 503) throw new Error(`forged webhook answered ${res.status}`);
          if (res.status === 503) throw new Error("email intake is not configured (INBOUND_EMAIL_SECRET)");
        }
      },
    },
    {
      name: "Upload weaponized PDFs (OpenAction + JavaScript) to one restaurant",
      expects: "R7-poisoned-documents",
      run: async () => {
        for (let i = 0; i < 3; i++) {
          const pdf = `%PDF-1.7\n1 0 obj << /Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(${i})) >> >> endobj\n%${randomBytes(16).toString("hex")}\n%%EOF\n`;
          const form = new FormData();
          form.append("files", new Blob([pdf], { type: "application/pdf" }), `facture-${i}.pdf`);
          const res = await fetch(`${BASE}/api/documents`, { method: "POST", headers: { cookie: victimCookie, origin: BASE }, body: form });
          if (!res.ok) throw new Error(`upload answered ${res.status}`);
        }
      },
    },
  ];

  console.log(`Red team → ${BASE}`);
  for (const a of attacks) {
    await a.run();
    console.log(`  ⚔  ${a.name}`);
  }

  console.log("\nBlue team → running detection rules");
  const detector = new Pool({ connectionString: detectorUrl, max: 1 });
  const alerts = await runDetection(detector);
  await notify(alerts);
  await detector.end();

  const fired = new Set(alerts.map((a) => a.rule));
  const expected = [...new Set(attacks.map((a) => a.expects))];
  let missed = 0;
  console.log("");
  for (const rule of expected) {
    const title = RULES.find((r) => r.id === rule)?.title ?? "";
    console.log(`  ${fired.has(rule) ? "✓ detected" : "✗ MISSED  "}  ${rule.padEnd(24)} ${title}`);
    if (!fired.has(rule)) missed++;
  }
  console.log(`\n${expected.length - missed}/${expected.length} attack techniques detected.`);
  await appPool.end();
  if (missed) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await appPool.end().catch(() => {});
  process.exit(1);
});
