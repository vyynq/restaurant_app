// Simule le relais e-mail : envoie une facture signée à l'app qui tourne en local.
// Usage : npm run test:email [chemin/vers/facture.pdf]
// Sans fichier, un faux PDF unique est généré (donc jamais considéré comme doublon).
// La facture est envoyée au restaurant du compte de démo (DEMO_EMAIL).
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { signInbound } from "../src/server/inbound/email";

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} manquant dans .env`);
  return v;
};

async function main() {
  const demoEmail = process.env.DEMO_EMAIL ?? "demo@copilote.local";
  const secret = need("INBOUND_EMAIL_SECRET");
  const domain = need("INBOUND_EMAIL_DOMAIN");
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";

  // Lecture du jeton avec le rôle propriétaire (outil de développement uniquement).
  const db = new Client({ connectionString: need("DATABASE_URL") });
  await db.connect();
  const { rows } = await db.query(
    `SELECT r.inbox_token FROM restaurants r
       JOIN memberships m ON m.restaurant_id = r.id
       JOIN auth_user u ON u.id = m.user_id
      WHERE u.email = $1 LIMIT 1`,
    [demoEmail],
  );
  await db.end();
  if (!rows[0]) throw new Error(`Aucun restaurant pour ${demoEmail} : lancez npm run db:seed`);
  const to = `${rows[0].inbox_token}@${domain}`;

  const file = process.argv[2];
  const data = file ? await readFile(file) : Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(4096)]);
  const filename = file ? path.basename(file) : `facture-test-${Date.now()}.pdf`;
  const ext = path.extname(filename).toLowerCase();
  const contentType = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".xml": "application/xml" }[ext]
    ?? "application/octet-stream";

  const body = JSON.stringify({
    to, from: "factures@fournisseur-test.fr", subject: "Facture de test",
    attachments: [{ filename, contentType, contentBase64: data.toString("base64") }],
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const res = await fetch(`${appUrl}/api/inbound/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-inbound-timestamp": ts,
      "x-inbound-signature": signInbound(secret, ts, body),
    },
    body,
  });
  console.log(`Envoyé à ${to}\n→ ${res.status} ${await res.text()}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
