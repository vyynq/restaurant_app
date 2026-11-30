import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { FileText, Mail } from "lucide-react";
import { Card, EmptyState, PageHeader, Skeleton, Table, Td, Th } from "@/components/ui";
import { DOCUMENT_KIND, DOCUMENT_SOURCE, InvoiceStatusBadge } from "@/components/labels";
import { CopyButton } from "@/components/copy-button";
import { UploadZone } from "@/components/upload-zone";
import { requireContext } from "@/server/current-restaurant";
import { getRestaurant, listDocuments } from "@/server/queries";
import { dateTime, eur } from "@/lib/format";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage() {
  return (
    <>
      <PageHeader
        title="Documents"
        description="Toutes vos pièces au même endroit, conservées telles que reçues. Les factures sont lues automatiquement."
      />
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <UploadZone />
          <Suspense fallback={<Skeleton className="h-full min-h-48 rounded-xl" />}>
            <InboxCard />
          </Suspense>
        </div>
        <Suspense fallback={<Skeleton className="h-72 rounded-xl" />}>
          <DocumentsTable />
        </Suspense>
      </div>
    </>
  );
}

async function InboxCard() {
  await connection();
  const { restaurantId } = await requireContext();
  const r = await getRestaurant(restaurantId);
  const domain = process.env.INBOUND_EMAIL_DOMAIN;
  if (!r || !domain) return null;
  const address = `${r.inboxToken}@${domain}`;

  return (
    <Card className="flex flex-col">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-bg-subtle text-fg-muted">
          <Mail className="size-5" strokeWidth={1.75} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium">Votre adresse de réception</p>
          <p className="mt-1 text-sm text-fg-muted">
            Donnez-la à vos fournisseurs, ou transférez-y vos factures : elles arrivent ici toutes seules.
          </p>
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-bg-subtle px-3 py-2 font-mono text-[13px] leading-5">
          {address}
        </code>
        <CopyButton value={address} label="Copier l'adresse" />
      </div>
    </Card>
  );
}

async function DocumentsTable() {
  await connection();
  const { restaurantId } = await requireContext();
  const docs = await listDocuments(restaurantId);

  return (
    <Card title={`${docs.length} document${docs.length > 1 ? "s" : ""}`} flush>
      {docs.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-5" />}
          title="Aucun document pour l'instant"
          description="Déposez une facture ci-dessus ou envoyez-la à votre adresse de réception."
        />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Document</Th>
              <Th>Type</Th>
              <Th>Reçu</Th>
              <Th>Statut</Th>
              <Th align="right">Montant HT</Th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id} className="group transition-colors hover:bg-bg-subtle">
                <Td>
                  <Link href={`/documents/${d.id}`} className="flex items-center gap-3">
                    <FileText className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} />
                    <span className="min-w-0">
                      <span className="block max-w-[22rem] truncate font-medium group-hover:underline">{d.filename}</span>
                      <span className="block text-xs text-fg-muted">
                        {DOCUMENT_SOURCE[d.source]}{d.sender ? ` · ${d.sender}` : ""}
                      </span>
                    </span>
                  </Link>
                </Td>
                <Td className="text-fg-muted">{DOCUMENT_KIND[d.kind]}</Td>
                <Td className="whitespace-nowrap text-fg-muted">{dateTime(d.receivedAt)}</Td>
                <Td><InvoiceStatusBadge status={d.invoiceStatus} /></Td>
                <Td align="right">{d.totalHt ? eur(Number(d.totalHt)) : <span className="text-fg-muted">—</span>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
