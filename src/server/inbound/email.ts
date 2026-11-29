// Réception des documents par e-mail (décision 0005).
// Un relais (par ex. Cloudflare Email Routing + Worker) reçoit le courrier adressé à
// <jeton>@<domaine>, puis poste ce JSON signé sur /api/inbound/email.
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { inboxTokenFromAddress } from "@/domain/documents";
import { db } from "@/server/db/client";
import { ingestDocument, type IngestDeps, type IngestResult } from "@/server/documents/ingest";

export const InboundEmail = z.object({
  to: z.string().min(3),
  from: z.string().min(3),
  subject: z.string().optional(),
  attachments: z.array(z.object({
    filename: z.string().min(1).max(255),
    contentType: z.string().min(1),
    contentBase64: z.string(),
  })).max(20),
});

const MAX_CLOCK_SKEW_SECONDS = 300;

/** Signature = HMAC-SHA256(secret, "<timestamp>.<corps brut>"), en hexadécimal. */
export function signInbound(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifySignature(secret: string, timestamp: string | null, signature: string | null,
  rawBody: string, now = Date.now()): boolean {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  // Refuse les requêtes trop anciennes : une requête interceptée ne peut pas être rejouée plus tard.
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) return false;
  const expected = Buffer.from(signInbound(secret, timestamp, rawBody), "hex");
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export interface InboundResponse {
  status: number;
  body: { accepted: number; duplicates: number; rejected: number } | { error: string };
}

export async function handleInboundEmail(
  rawBody: string,
  headers: { timestamp: string | null; signature: string | null },
  deps: IngestDeps & { secret: string; domain: string },
): Promise<InboundResponse> {
  if (!verifySignature(deps.secret, headers.timestamp, headers.signature, rawBody)) {
    return { status: 401, body: { error: "signature invalide" } };
  }

  let email: z.infer<typeof InboundEmail>;
  try {
    email = InboundEmail.parse(JSON.parse(rawBody));
  } catch {
    return { status: 400, body: { error: "contenu invalide" } };
  }

  const token = inboxTokenFromAddress(email.to, deps.domain);
  const restaurantId = token
    ? ((await db.execute(sql`select restaurant_id_for_inbox(${token}) as id`)).rows[0]?.id as string | null)
    : null;
  if (!restaurantId) return { status: 404, body: { error: "adresse inconnue" } };

  const results: IngestResult[] = [];
  for (const a of email.attachments) {
    results.push(await ingestDocument({
      restaurantId,
      data: Buffer.from(a.contentBase64, "base64"),
      filename: a.filename,
      mimeType: a.contentType,
      kind: "invoice", // par défaut ; un classement automatique viendra plus tard
      source: "email",
      sender: email.from.slice(0, 320),
    }, deps));
  }

  return {
    status: 202,
    body: {
      accepted: results.filter((r) => r.status === "stored").length,
      duplicates: results.filter((r) => r.status === "duplicate").length,
      rejected: results.filter((r) => r.status === "rejected").length,
    },
  };
}
