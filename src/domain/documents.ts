// Règles d'acceptation des documents entrants, indépendantes du transport (upload, e-mail…).

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024; // 20 Mo

export const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/xml", // factures électroniques structurées (UBL, CII)
  "text/xml",
]);

/** En dessous de cette taille, une image jointe à un e-mail est presque toujours un logo de signature. */
const SIGNATURE_IMAGE_MAX_BYTES = 20 * 1024;

export type RejectReason = "unsupported_type" | "too_large" | "empty" | "signature_image";

export function checkDocument(mimeType: string, size: number, opts: { fromEmail?: boolean } = {}): RejectReason | null {
  const type = mimeType.toLowerCase().split(";")[0].trim();
  if (size === 0) return "empty";
  if (size > MAX_DOCUMENT_BYTES) return "too_large";
  if (!ACCEPTED_MIME_TYPES.has(type)) return "unsupported_type";
  if (opts.fromEmail && type.startsWith("image/") && size < SIGNATURE_IMAGE_MAX_BYTES) return "signature_image";
  return null;
}

/** Extrait le jeton de réception d'une adresse "Nom <jeton@domaine>" ou "jeton@domaine". */
export function inboxTokenFromAddress(address: string, domain: string): string | null {
  const email = (address.match(/<([^>]+)>/)?.[1] ?? address).trim().toLowerCase();
  const [local, host] = email.split("@");
  if (!local || host !== domain.toLowerCase()) return null;
  return /^[0-9a-f]{32}$/.test(local) ? local : null;
}
