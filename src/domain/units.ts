// Converts kitchen units to the catalog base units (kg, l, piece).
// Error messages are user-facing, hence in French.

export type BaseUnit = "kg" | "l" | "piece";

const FACTORS: Record<string, { base: BaseUnit; factor: number }> = {
  mg: { base: "kg", factor: 1e-6 },
  g: { base: "kg", factor: 1e-3 },
  kg: { base: "kg", factor: 1 },
  ml: { base: "l", factor: 1e-3 },
  cl: { base: "l", factor: 1e-2 },
  dl: { base: "l", factor: 1e-1 },
  l: { base: "l", factor: 1 },
  piece: { base: "piece", factor: 1 },
  pc: { base: "piece", factor: 1 },
  u: { base: "piece", factor: 1 },
  unite: { base: "piece", factor: 1 },
};

function normalize(unit: string): string {
  return unit
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // "pièce" -> "piece", "unité" -> "unite"
    .replace(/s$/, ""); // "pieces" -> "piece", "kgs" -> "kg"
}

export class UnitError extends Error {}

/** Converts a quantity to the expected base unit. Throws UnitError when that is impossible. */
export function toBase(qty: number, unit: string, expected: BaseUnit): number {
  const entry = FACTORS[normalize(unit)];
  if (!entry) throw new UnitError(`Unité inconnue : "${unit}"`);
  if (entry.base !== expected) {
    throw new UnitError(`Impossible de convertir "${unit}" en ${expected}`);
  }
  return qty * entry.factor;
}
