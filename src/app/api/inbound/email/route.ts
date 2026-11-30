import { handleInboundEmail } from "@/server/inbound/email";
import { enqueueExtraction } from "@/server/queue";
import { storeFromEnv } from "@/server/storage";
import { scannerFromEnv } from "@/server/scan/clamav";
import { eventFromRequest, logSecurityEvent } from "@/server/security/events";

const MAX_BODY_BYTES = 30 * 1024 * 1024; // base64-encoded attachments (+33%)

export async function POST(request: Request) {
  const secret = process.env.INBOUND_EMAIL_SECRET;
  const domain = process.env.INBOUND_EMAIL_DOMAIN;
  if (!secret || !domain) {
    return Response.json({ error: "email intake is not configured" }, { status: 503 });
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return Response.json({ error: "payload too large" }, { status: 413 });

  const rawBody = await request.text();
  const res = await handleInboundEmail(
    rawBody,
    { timestamp: request.headers.get("x-inbound-timestamp"), signature: request.headers.get("x-inbound-signature") },
    { secret, domain, store: storeFromEnv(), enqueueExtraction, scan: scannerFromEnv() },
  );
  // Forged webhooks and guessed inbox addresses are the two ways to abuse this public endpoint.
  if (res.status === 401 || res.status === 404) {
    await logSecurityEvent({
      type: res.status === 401 ? "intake.signature_invalid" : "intake.unknown_inbox",
      severity: res.status === 401 ? "medium" : "low",
      ...eventFromRequest(request),
    });
  }
  return Response.json(res.body, { status: res.status });
}
