import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { headers } from "next/headers";
import { recordDocumentMiss } from "@/server/security/access";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, ExternalLink, ShieldAlert } from "lucide-react";
import { Badge, buttonStyles, Card, EmptyState, Skeleton, Table, Td, Th } from "@/components/ui";
import { DOCUMENT_KIND, DOCUMENT_SOURCE, GUARD_FINDING, InvoiceStatusBadge } from "@/components/labels";
import { requireContext } from "@/server/current-restaurant";
import { getDocument } from "@/server/queries";
import { cn, date, dateTime, eur, fileSize, num } from "@/lib/format";

export default function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  return (
    <>
      <Link href="/documents" className="mb-6 inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
        <ArrowLeft className="size-4" /> Documents
      </Link>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <DocumentDetail params={params} />
      </Suspense>
    </>
  );
}

async function DocumentDetail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const { restaurantId, user } = await requireContext();
  const data = await getDocument(restaurantId, id);
  if (!data) {
    await recordDocumentMiss(id, { restaurantId, userId: user.id, headers: await headers() }, "page");
    notFound();
  }
  const { doc, invoice, lines } = data;

  const linesTotal = lines.reduce((s, l) => s + l.totalHt, 0);
  const invoiceTotal = invoice?.totalHt ? Number(invoice.totalHt) : null;
  const totalsMatch = invoiceTotal !== null && Math.abs(linesTotal - invoiceTotal) <= Math.max(0.05, invoiceTotal * 0.01);
  const toReview = lines.filter((l) => l.needsReview).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-[22px] font-semibold tracking-tight">{doc.filename}</h1>
          <p className="mt-1 text-sm text-fg-muted">
            {DOCUMENT_KIND[doc.kind]} · {DOCUMENT_SOURCE[doc.source]}{doc.sender ? ` de ${doc.sender}` : ""} · reçu le {dateTime(doc.receivedAt)}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <a href={`/api/documents/${doc.id}/file?inline=1`} target="_blank" rel="noopener" className={buttonStyles.secondary}>
            <ExternalLink className="size-4" /> Ouvrir
          </a>
          <a href={`/api/documents/${doc.id}/file`} className={buttonStyles.secondary}>
            <Download className="size-4" /> Télécharger
          </a>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Info label="Statut">{invoice ? <InvoiceStatusBadge status={invoice.status} /> : "—"}</Info>
        <Info label="Date de facture">{invoice?.issuedAt ? date(new Date(invoice.issuedAt)) : "—"}</Info>
        <Info label="Montant HT">{invoiceTotal !== null ? eur(invoiceTotal) : "—"}</Info>
        <Info label="Fichier">{fileSize(doc.sizeBytes)}</Info>
      </div>

      {invoice?.status === "failed" && (
        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>
            La lecture a échoué. Le document reste conservé.
            {invoice.error && <span className="mt-1 block font-mono text-xs opacity-80">{invoice.error}</span>}
          </p>
        </div>
      )}

      {invoice?.guard && invoice.guard.findings.length > 0 && (
        <div className={cn(
          "rounded-xl border p-4 text-sm",
          invoice.guard.verdict === "quarantine"
            ? "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
            : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200",
        )}>
          <p className="flex items-center gap-2 font-medium">
            <ShieldAlert className="size-4 shrink-0" />
            {invoice.guard.verdict === "quarantine"
              ? "Facture mise en quarantaine : ses prix ne seront pas utilisés"
              : "Points à vérifier avant de valider cette facture"}
          </p>
          <ul className="mt-2 space-y-1 pl-6">
            {invoice.guard.findings.map((f, i) => (
              <li key={i} className="list-disc">
                {GUARD_FINDING[f.code] ?? f.code}
                {f.line !== undefined && lines[f.line] && <span className="opacity-75"> — {lines[f.line].label}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {invoice && (
        <Card
          title="Lignes lues sur la facture"
          flush
          action={lines.length > 0 && (
            totalsMatch && toReview === 0
              ? <span className="flex items-center gap-1.5 text-xs text-accent"><CheckCircle2 className="size-3.5" /> Le total des lignes correspond</span>
              : <span className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="size-3.5" /> {toReview} ligne{toReview > 1 ? "s" : ""} à vérifier</span>
          )}
        >
          {lines.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="size-5" />}
              title={invoice.status === "uploaded" || invoice.status === "extracting" ? "Lecture en cours" : "Aucune ligne"}
              description="Les lignes apparaîtront ici dès que la facture aura été lue."
            />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Produit</Th>
                  <Th align="right">Quantité</Th>
                  <Th>Unité</Th>
                  <Th align="right">Prix unitaire HT</Th>
                  <Th align="right">Total HT</Th>
                  <Th align="right">Fiabilité</Th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className={cn(l.needsReview && "bg-amber-50/60 dark:bg-amber-950/20")}>
                    <Td className="font-medium">{l.label}</Td>
                    <Td align="right">{num(l.qty)}</Td>
                    <Td className="text-fg-muted">{l.unit}</Td>
                    <Td align="right">{eur(l.unitPriceHt)}</Td>
                    <Td align="right">{eur(l.totalHt)}</Td>
                    <Td align="right">
                      <Badge tone={l.confidence >= 0.8 ? "green" : "amber"}>{Math.round(l.confidence * 100)} %</Badge>
                    </Td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4} className="px-5 py-3 text-right text-sm text-fg-muted">Total des lignes</td>
                  <td className="px-5 py-3 text-right text-sm font-medium tabular-nums">{eur(linesTotal)}</td>
                  <td />
                </tr>
              </tfoot>
            </Table>
          )}
        </Card>
      )}

      <p className="text-xs text-fg-muted">
        Original conservé sans modification · empreinte SHA-256 <span className="font-mono">{doc.sha256.slice(0, 16)}…</span>
      </p>
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border px-4 py-3">
      <p className="text-xs text-fg-muted">{label}</p>
      <div className="mt-1 text-sm font-medium tabular-nums">{children}</div>
    </div>
  );
}
