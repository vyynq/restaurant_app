// Access-side signals: decoy document opened, or a document id that does not resolve for this
// tenant. The second is how cross-tenant enumeration (IDOR probing) looks from the inside: RLS
// already returns nothing, detection rule R4 notices someone keeps trying.
import { logSecurityEvent, clientIp } from "./events";
import { DECOY_DOCUMENT_ID } from "./honeytokens";

interface Who {
  restaurantId: string;
  userId: string;
  headers: Headers;
}

export async function recordDocumentMiss(id: string, who: Who, surface: "page" | "file"): Promise<void> {
  const decoy = id.toLowerCase() === DECOY_DOCUMENT_ID;
  await logSecurityEvent({
    type: decoy ? "honeytoken.triggered" : "access.document_not_found",
    severity: decoy ? "critical" : "low",
    restaurantId: who.restaurantId,
    actor: who.userId,
    ip: clientIp(who.headers),
    userAgent: who.headers.get("user-agent"),
    details: decoy ? { token: "decoy_document", surface } : { documentId: id.slice(0, 64), surface },
  });
}
