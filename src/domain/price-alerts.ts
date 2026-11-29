// Détection des variations de prix d'achat, à chaque nouvelle facture validée.

export interface PricePoint {
  pricePerBaseUnit: number;
  date: string; // AAAA-MM-JJ
  supplier?: string;
}

export interface PriceChange {
  changePct: number; // arrondi à 0,1 %
  previous: PricePoint;
  current: PricePoint;
  /** Surcoût mensuel estimé si la consommation reste celle des 30 derniers jours. */
  monthlyImpact: number | null;
}

/**
 * Compare un nouveau prix au dernier prix connu d'un ingrédient.
 * Renvoie une hausse si elle dépasse le seuil (en %), sinon null : on n'alerte pas sur
 * les baisses ni sur le bruit (arrondis, petites variations promotionnelles).
 *
 * @param history prix antérieurs, dans n'importe quel ordre
 * @param monthlyQty quantité achetée sur 30 jours, dans l'unité de base, si connue
 */
export function detectPriceIncrease(
  history: PricePoint[],
  current: PricePoint,
  thresholdPct: number,
  monthlyQty?: number,
): PriceChange | null {
  const previous = history
    .filter((p) => p.date <= current.date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!previous || previous.pricePerBaseUnit <= 0) return null;

  const changePct = ((current.pricePerBaseUnit - previous.pricePerBaseUnit) / previous.pricePerBaseUnit) * 100;
  if (changePct < thresholdPct) return null;

  return {
    changePct: Math.round(changePct * 10) / 10,
    previous,
    current,
    monthlyImpact:
      monthlyQty === undefined
        ? null
        : Math.round((current.pricePerBaseUnit - previous.pricePerBaseUnit) * monthlyQty * 100) / 100,
  };
}

/** Message lisible pour l'alerte (e-mail, notification). */
export function describePriceIncrease(ingredient: string, c: PriceChange): string {
  const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  const where = c.current.supplier ? ` chez ${c.current.supplier}` : "";
  const impact = c.monthlyImpact ? `, soit environ ${eur(c.monthlyImpact)} de plus par mois` : "";
  return `${ingredient}${where} : ${eur(c.previous.pricePerBaseUnit)} → ${eur(c.current.pricePerBaseUnit)} `
    + `(+${c.changePct.toLocaleString("fr-FR")} %)${impact}.`;
}
