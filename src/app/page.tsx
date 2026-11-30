import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, FileText, Store } from "lucide-react";
import { Card, EmptyState, PageHeader, Skeleton, Stat } from "@/components/ui";
import { InvoiceStatusBadge, MenuClassBadge } from "@/components/labels";
import { getCurrentRestaurantId } from "@/server/current-restaurant";
import { getOverview } from "@/server/queries";
import { cn, dateTime, eur, pct } from "@/lib/format";

export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Vue d'ensemble" description="Vos marges et vos achats, mis à jour à chaque facture reçue." />
      <Suspense fallback={<OverviewSkeleton />}>
        <Overview />
      </Suspense>
    </>
  );
}

async function Overview() {
  await connection();
  const restaurantId = getCurrentRestaurantId();
  if (!restaurantId) return <NoRestaurant />;
  const o = await getOverview(restaurantId);

  const ranked = [...o.dishes].sort((a, b) => b.marginPct - a.marginPct);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Marge brute moyenne"
          value={o.marginPct === null ? "—" : pct(o.marginPct)}
          hint="pondérée par les ventes"
          tone={o.marginPct !== null && o.marginPct < o.threshold ? "bad" : undefined}
        />
        <Stat label="Coût matière" value={o.foodCostPct === null ? "—" : pct(o.foodCostPct)} hint="du chiffre d'affaires HT" />
        <Stat label="Achats ce mois-ci" value={eur(o.spendThisMonth)} hint={`${o.documentsThisMonth} document${o.documentsThisMonth > 1 ? "s" : ""} reçu${o.documentsThisMonth > 1 ? "s" : ""}`} />
        <Stat
          label="Factures à vérifier"
          value={String(o.invoicesToReview)}
          hint={o.invoicesToReview > 0 ? "lues, en attente de validation" : "tout est à jour"}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card
          title="Marge par plat"
          className="lg:col-span-3"
          flush
          action={<Link href="/carte" className="flex items-center gap-1 text-xs text-fg-muted hover:text-fg">Tout voir <ArrowRight className="size-3" /></Link>}
        >
          {ranked.length === 0 ? (
            <EmptyState icon={<Store className="size-5" />} title="Aucun plat" description="Importez votre carte pour calculer vos marges." />
          ) : (
            <ul className="divide-y divide-border">
              {ranked.slice(0, 6).map((d) => (
                <li key={d.id} className="flex items-center gap-4 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{d.name}</p>
                    <p className="text-xs text-fg-muted tabular-nums">{eur(d.cost)} de matière pour {eur(d.priceHt)} HT</p>
                  </div>
                  <div className="hidden w-32 sm:block">
                    <div className="h-1.5 overflow-hidden rounded-full bg-bg-muted">
                      <div
                        className={cn("h-full rounded-full", d.belowThreshold ? "bg-red-500" : "bg-accent")}
                        style={{ width: `${Math.max(0, Math.min(100, d.marginPct))}%` }}
                      />
                    </div>
                  </div>
                  <span className={cn("w-16 text-right text-sm font-medium tabular-nums", d.belowThreshold && "text-red-600 dark:text-red-400")}>
                    {pct(d.marginPct)}
                  </span>
                  <span className="hidden w-24 text-right md:block"><MenuClassBadge value={d.menuClass} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Derniers documents"
          className="lg:col-span-2"
          flush
          action={<Link href="/documents" className="flex items-center gap-1 text-xs text-fg-muted hover:text-fg">Tout voir <ArrowRight className="size-3" /></Link>}
        >
          {o.recentDocuments.length === 0 ? (
            <EmptyState icon={<FileText className="size-5" />} title="Aucun document" description="Vos factures apparaîtront ici dès réception." />
          ) : (
            <ul className="divide-y divide-border">
              {o.recentDocuments.map((d) => (
                <li key={d.id}>
                  <Link href={`/documents/${d.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-bg-subtle">
                    <FileText className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{d.filename}</p>
                      <p className="text-xs text-fg-muted">{dateTime(d.receivedAt)}</p>
                    </div>
                    <InvoiceStatusBadge status={d.invoiceStatus} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function NoRestaurant() {
  return (
    <Card>
      <EmptyState
        icon={<Store className="size-5" />}
        title="Aucun restaurant configuré"
        description="Lancez npm run db:seed, puis renseignez DEMO_RESTAURANT_ID dans le fichier .env."
      />
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[106px] rounded-xl" />)}
      </div>
      <div className="grid gap-6 lg:grid-cols-5">
        <Skeleton className="h-80 rounded-xl lg:col-span-3" />
        <Skeleton className="h-80 rounded-xl lg:col-span-2" />
      </div>
    </div>
  );
}

