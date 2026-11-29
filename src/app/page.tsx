import { Suspense } from "react";
import { connection } from "next/server";
import { getDishMargins } from "@/server/margins";
import type { MenuClass } from "@/domain/costing";

const CLASS_LABEL: Record<MenuClass, { label: string; hint: string }> = {
  star: { label: "Star", hint: "populaire et rentable : à mettre en avant" },
  plowhorse: { label: "Locomotive", hint: "populaire mais peu rentable : revoir prix ou recette" },
  puzzle: { label: "Énigme", hint: "rentable mais peu vendu : mieux le présenter" },
  dog: { label: "Poids mort", hint: "ni populaire ni rentable : à retirer ?" },
};

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <h1 className="text-2xl font-semibold">Copilote de marge</h1>
      <p className="mt-1 text-neutral-500">La marge réelle de chaque plat, à partir de vos factures.</p>
      <Suspense fallback={<p className="mt-8 text-neutral-500">Calcul des marges…</p>}>
        <MarginTable />
      </Suspense>
    </main>
  );
}

async function MarginTable() {
  await connection(); // rendu à chaque requête : les données changent avec chaque facture

  // Temporaire, en attendant l'authentification : restaurant de démo fixé par l'environnement.
  const restaurantId = process.env.DEMO_RESTAURANT_ID;
  if (!restaurantId) {
    return (
      <p className="mt-8 rounded-lg border border-neutral-300 p-4 dark:border-neutral-700">
        Lancez <code>npm run db:seed</code> puis renseignez <code>DEMO_RESTAURANT_ID</code> dans <code>.env</code>.
      </p>
    );
  }

  const { threshold, rows } = await getDishMargins(restaurantId);

  return (
    <section className="mt-8">
      <p className="mb-3 text-sm text-neutral-500">
        Seuil d&apos;alerte : marge inférieure à {threshold} % du prix HT.
      </p>
      <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left dark:bg-neutral-900">
            <tr>
              <th className="px-4 py-3 font-medium">Plat</th>
              <th className="px-4 py-3 text-right font-medium">Prix HT</th>
              <th className="px-4 py-3 text-right font-medium">Coût matière</th>
              <th className="px-4 py-3 text-right font-medium">Marge</th>
              <th className="px-4 py-3 text-right font-medium">Marge %</th>
              <th className="px-4 py-3 text-right font-medium">Vendus</th>
              <th className="px-4 py-3 font-medium">Carte</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-neutral-200 dark:border-neutral-800">
                <td className="px-4 py-3">
                  {r.name}
                  {r.warnings.map((w) => (
                    <div key={w} className="text-xs text-amber-600">{w}</div>
                  ))}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{eur(r.priceHt)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{eur(r.cost)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{eur(r.margin)}</td>
                <td className={`px-4 py-3 text-right tabular-nums ${r.belowThreshold ? "font-semibold text-red-600" : ""}`}>
                  {r.marginPct.toLocaleString("fr-FR")} %
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{r.qtySold}</td>
                <td className="px-4 py-3" title={r.menuClass ? CLASS_LABEL[r.menuClass].hint : undefined}>
                  {r.menuClass ? CLASS_LABEL[r.menuClass].label : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
