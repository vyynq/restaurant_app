import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { AlertTriangle, Store } from "lucide-react";
import { Card, EmptyState, PageHeader, Skeleton, Table, Td, Th } from "@/components/ui";
import { MENU_CLASS, MenuClassBadge } from "@/components/labels";
import { getCurrentRestaurantId } from "@/server/current-restaurant";
import { getDishMargins } from "@/server/margins";
import { cn, eur, pct } from "@/lib/format";
import type { MenuClass } from "@/domain/costing";

export const metadata: Metadata = { title: "Carte et marges" };

export default function MenuPage() {
  return (
    <>
      <PageHeader
        title="Carte et marges"
        description="Coût matière au dernier prix payé, marge sur le prix HT, et place de chaque plat dans votre carte."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <MenuTable />
      </Suspense>
    </>
  );
}

async function MenuTable() {
  await connection();
  const restaurantId = getCurrentRestaurantId();
  if (!restaurantId) {
    return <Card><EmptyState icon={<Store className="size-5" />} title="Aucun restaurant configuré" description="Renseignez DEMO_RESTAURANT_ID dans .env." /></Card>;
  }
  const { threshold, rows } = await getDishMargins(restaurantId);

  return (
    <div className="space-y-6">
      <Card flush>
        {rows.length === 0 ? (
          <EmptyState icon={<Store className="size-5" />} title="Aucun plat" description="Importez votre carte pour voir la marge de chaque plat." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Plat</Th>
                <Th align="right">Prix TTC</Th>
                <Th align="right">Prix HT</Th>
                <Th align="right">Coût matière</Th>
                <Th align="right">Marge</Th>
                <Th align="right">Marge %</Th>
                <Th align="right">Vendus</Th>
                <Th>Carte</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-bg-subtle">
                  <Td>
                    <p className="font-medium">{r.name}</p>
                    {r.warnings.map((w) => (
                      <p key={w} className="mt-0.5 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="size-3" /> {w}
                      </p>
                    ))}
                  </Td>
                  <Td align="right" className="text-fg-muted">{eur(r.priceTtc)}</Td>
                  <Td align="right">{eur(r.priceHt)}</Td>
                  <Td align="right">{eur(r.cost)}</Td>
                  <Td align="right" className="font-medium">{eur(r.margin)}</Td>
                  <Td align="right" className={cn("font-medium", r.belowThreshold ? "text-red-600 dark:text-red-400" : "text-accent")}>
                    {pct(r.marginPct)}
                  </Td>
                  <Td align="right" className="text-fg-muted">{r.qtySold.toLocaleString("fr-FR")}</Td>
                  <Td><MenuClassBadge value={r.menuClass} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(MENU_CLASS) as MenuClass[]).map((k) => (
          <div key={k} className="rounded-xl border border-border p-4">
            <MenuClassBadge value={k} />
            <p className="mt-2 text-[13px] text-fg-muted">{MENU_CLASS[k].hint}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-fg-muted">
        Seuil d&apos;alerte : marge inférieure à {threshold} % du prix HT. Classement selon la méthode
        de menu engineering (popularité × marge unitaire).
      </p>
    </div>
  );
}
