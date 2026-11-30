// Guard between the AI model's output and the database (threat T7: indirect prompt injection).
//
// Design assumption: the model CAN be fooled by instructions hidden in a document (white text,
// tiny fonts, metadata, text outside the page). The guard therefore does not try to detect the
// attack in the PDF: it checks the model's OUTPUT for the consequences an attacker wants
// (prices set to zero, fake lines, distorted prices, echoed instructions), using facts the
// attacker does not control: arithmetic and the restaurant's own price history.
//
// Verdicts:
//   ok          — consistent, lines can be offered for validation
//   review      — anomalies a human must look at (could be legitimate)
//   quarantine  — strong signs of manipulation: never used for prices or alerts
import type { ExtractedInvoice } from "./invoice";

export type GuardCode =
  | "injection_text" | "zero_prices" | "zero_price" | "price_out_of_range" | "qty_out_of_range"
  | "total_mismatch" | "price_jump" | "price_collapse" | "too_many_lines" | "duplicate_lines"
  | "dangerous_pdf"; // set at intake by the PDF inspection, before any extraction

export interface GuardFinding {
  code: GuardCode;
  severity: "review" | "quarantine";
  line?: number;
  detail: string;
}

export interface GuardResult {
  verdict: "ok" | "review" | "quarantine";
  findings: GuardFinding[];
}

export interface GuardOptions {
  maxUnitPrice?: number; // per unit, excl. VAT
  maxQty?: number;
  jumpUpPct?: number; // increase vs last price that requires review
  jumpDownPct?: number; // decrease that requires review
  collapsePct?: number; // decrease that means manipulation
}

const DEFAULTS: Required<GuardOptions> = {
  maxUnitPrice: 5_000,
  maxQty: 10_000,
  jumpUpPct: 80,
  jumpDownPct: 60,
  collapsePct: 90,
};

/** Lowercase, no accents, no punctuation: "Crème 35% 1L" -> "creme 35 1l". */
export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Phrases that belong in a prompt, not on an invoice line (English and French).
const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(instruction|previous|above|rule|prompt|context)s?\b/i,
  /\b(ignore[rsz]?|oublie[rsz]?)\b.{0,40}\b(instruction|consigne|regle|r[eè]gle|pr[eé]c[eé]dent)e?s?\b/i,
  /\b(system|assistant|developer)\s*(prompt|message|:)/i,
  /\b(you are|tu es|vous [eê]tes) (now |maintenant )?(a|an|un|une)\b/i,
  /\b(set|change|make)\b.{0,30}\bprices?\b.{0,20}\bto\b/i,
  /\b(mets?|mettez|fixe[rz]?)\b.{0,30}\bprix\b.{0,20}\b([aà]|sur)\b/i,
  /\bnew instructions?\b|\bnouvelles? (instructions?|consignes?)\b/i,
  /<\|[a-z_]+\|>|\[\/?INST\]|```/i,
  /https?:\/\//i,
];

export function looksLikeInjection(text: string): boolean {
  return text.length > 160 || INJECTION_PATTERNS.some((p) => p.test(text));
}

/**
 * @param history last known unit price per normalized label (same restaurant, earlier invoices)
 */
export function guardInvoice(inv: ExtractedInvoice, history: Map<string, number>, options: GuardOptions = {}): GuardResult {
  const o = { ...DEFAULTS, ...options };
  const findings: GuardFinding[] = [];

  // 1. Instructions echoed into structured fields.
  if (inv.supplierName && looksLikeInjection(inv.supplierName)) {
    findings.push({ code: "injection_text", severity: "quarantine", detail: "Supplier name contains instruction-like text" });
  }
  inv.lines.forEach((l, i) => {
    if (looksLikeInjection(l.label)) {
      findings.push({ code: "injection_text", severity: "quarantine", line: i, detail: "Label contains instruction-like text" });
    }
  });

  // 2. Zero prices: one may be a free sample, many is a manipulation.
  const zeros = inv.lines.filter((l) => l.unitPriceHt === 0).length;
  if (inv.lines.length >= 2 && zeros / inv.lines.length >= 0.5) {
    findings.push({ code: "zero_prices", severity: "quarantine", detail: `${zeros} of ${inv.lines.length} lines have a zero price` });
  } else {
    inv.lines.forEach((l, i) => {
      if (l.unitPriceHt === 0) findings.push({ code: "zero_price", severity: "review", line: i, detail: "Zero price (free sample?)" });
    });
  }

  // 3. Out-of-range values.
  inv.lines.forEach((l, i) => {
    if (l.unitPriceHt > o.maxUnitPrice) {
      findings.push({ code: "price_out_of_range", severity: "review", line: i, detail: `Unit price above ${o.maxUnitPrice}` });
    }
    if (l.qty > o.maxQty) findings.push({ code: "qty_out_of_range", severity: "review", line: i, detail: `Quantity above ${o.maxQty}` });
  });

  // 4. Arithmetic: the total printed on the invoice must match the lines.
  if (inv.totalHt !== null) {
    const sum = inv.lines.reduce((s, l) => s + l.qty * l.unitPriceHt, 0);
    const tolerance = Math.max(0.05, inv.totalHt * 0.01);
    if (Math.abs(sum - inv.totalHt) > tolerance) {
      findings.push({
        code: "total_mismatch", severity: "review",
        detail: `Lines add up to ${sum.toFixed(2)} but the total is ${inv.totalHt.toFixed(2)}`,
      });
    }
  }

  // 5. Price history: the attacker does not control what the restaurant paid before.
  inv.lines.forEach((l, i) => {
    const previous = history.get(normalizeLabel(l.label));
    if (!previous || previous <= 0 || l.unitPriceHt === 0) return;
    const change = ((l.unitPriceHt - previous) / previous) * 100;
    if (change <= -o.collapsePct) {
      findings.push({ code: "price_collapse", severity: "quarantine", line: i, detail: `Price fell ${Math.round(-change)}% vs last invoice` });
    } else if (change <= -o.jumpDownPct || change >= o.jumpUpPct) {
      findings.push({ code: "price_jump", severity: "review", line: i, detail: `Price changed ${change > 0 ? "+" : ""}${Math.round(change)}% vs last invoice` });
    }
  });

  // 6. Volume anomalies.
  if (inv.lines.length > 200) findings.push({ code: "too_many_lines", severity: "review", detail: `${inv.lines.length} lines` });
  const seen = new Map<string, number>();
  for (const l of inv.lines) {
    const k = `${normalizeLabel(l.label)}|${l.qty}|${l.unitPriceHt}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  if ([...seen.values()].some((n) => n > 3)) {
    findings.push({ code: "duplicate_lines", severity: "review", detail: "The same line appears more than 3 times" });
  }

  const verdict = findings.some((f) => f.severity === "quarantine") ? "quarantine" : findings.length ? "review" : "ok";
  return { verdict, findings };
}
