import { and, eq } from "drizzle-orm";
import { checkDocument, type RejectReason } from "@/domain/documents";
import { fileSha256 } from "@/domain/invoice";
import { withTenant } from "@/server/db/tenant";
import { documents, invoices } from "@/server/db/schema";
import { documentKey, type ObjectStore } from "@/server/storage";
import type { ExtractInvoiceJob } from "@/server/queue";

export type DocumentKind = (typeof documents.$inferInsert)["kind"];
export type DocumentSource = (typeof documents.$inferInsert)["source"];

export interface IngestInput {
  restaurantId: string;
  data: Buffer;
  filename: string;
  mimeType: string;
  kind: DocumentKind;
  source: DocumentSource;
  sender?: string;
}

export interface IngestDeps {
  store: ObjectStore;
  enqueueExtraction: (job: ExtractInvoiceJob) => Promise<void>;
}

export type IngestResult =
  | { status: "stored"; documentId: string; invoiceId: string | null }
  | { status: "duplicate"; documentId: string }
  | { status: "rejected"; reason: RejectReason };

/**
 * Point d'entrée unique des documents (décision 0004) : contrôle, déduplication par SHA-256,
 * stockage immuable, enregistrement, puis extraction en arrière-plan pour les factures.
 */
export async function ingestDocument(input: IngestInput, deps: IngestDeps): Promise<IngestResult> {
  const reason = checkDocument(input.mimeType, input.data.length, { fromEmail: input.source === "email" });
  if (reason) return { status: "rejected", reason };

  const sha256 = fileSha256(input.data);
  const findExisting = () =>
    withTenant(input.restaurantId, async (tx) =>
      (await tx.select({ id: documents.id }).from(documents)
        .where(and(eq(documents.restaurantId, input.restaurantId), eq(documents.sha256, sha256))))[0],
    );

  const existing = await findExisting();
  if (existing) return { status: "duplicate", documentId: existing.id };

  // Écrit l'objet avant la ligne : la clé dépend du contenu, donc réécrire est sans effet,
  // et un objet orphelin (si l'insertion échoue) reste inoffensif.
  const storageKey = documentKey(input.restaurantId, sha256);
  await deps.store.put(storageKey, input.data, input.mimeType);

  const created = await withTenant(input.restaurantId, async (tx) => {
    const [doc] = await tx.insert(documents).values({
      restaurantId: input.restaurantId,
      kind: input.kind,
      filename: input.filename.slice(0, 255),
      mimeType: input.mimeType,
      sizeBytes: input.data.length,
      sha256,
      storageKey,
      source: input.source,
      sender: input.sender,
    }).onConflictDoNothing().returning({ id: documents.id });
    if (!doc) return null; // reçu en même temps par un autre canal

    let invoiceId: string | null = null;
    if (input.kind === "invoice") {
      const [inv] = await tx.insert(invoices)
        .values({ restaurantId: input.restaurantId, documentId: doc.id })
        .returning({ id: invoices.id });
      invoiceId = inv.id;
    }
    return { documentId: doc.id, invoiceId };
  });

  if (!created) {
    const doc = await findExisting();
    return { status: "duplicate", documentId: doc!.id };
  }

  // Après le COMMIT : le worker est sûr de trouver la facture.
  if (created.invoiceId) {
    await deps.enqueueExtraction({ restaurantId: input.restaurantId, invoiceId: created.invoiceId });
  }
  return { status: "stored", ...created };
}
