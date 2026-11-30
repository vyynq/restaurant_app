// Detects purchase price changes on every validated invoice.
// describePriceIncrease returns a user-facing message, hence in French.

export interface PricePoint {
  pricePerBaseUnit: number;
  date: string; // AAAA-MM-JJ
  supplier?: string;
}

export interface PriceChange {
  changePct: number; // rounded to 0.1%
  previous: PricePoint;
  current: PricePoint;
  /** Estimated extra monthly cost if consumption stays at the last 30 days' level. */
  monthlyImpact: number | null;
}

/**
 * Compares a new price with the last known price of an ingredient.
 * Returns an increase when it exceeds the threshold (in %), otherwise null: no alert on
 * decreases or on noise (rounding, small promotional variations).
 *
 * @param history earlier prices, in any order
 * @param monthlyQty quantity bought over 30 days, in the base unit, when known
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

/** Human-readable alert message (email, notification). */
export function describePriceIncrease(ingredient: string, c: PriceChange): string {
  const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  const where = c.current.supplier ? ` chez ${c.current.supplier}` : "";
  const impact = c.monthlyImpact ? `, soit environ ${eur(c.monthlyImpact)} de plus par mois` : "";
  return `${ingredient}${where} : ${eur(c.previous.pricePerBaseUnit)} → ${eur(c.current.pricePerBaseUnit)} `
    + `(+${c.changePct.toLocaleString("fr-FR")} %)${impact}.`;
}
