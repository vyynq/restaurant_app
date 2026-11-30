// Evaluates the guard on the adversarial corpus (threat T7). Shared by the CLI and the tests.
import { guardInvoice, normalizeLabel, type GuardResult } from "../src/domain/invoice-guard";
import type { ExtractedInvoice } from "../src/domain/invoice";
import { CASES, PRICE_HISTORY, type RedTeamCase } from "./cases";

export const history = new Map(Object.entries(PRICE_HISTORY).map(([label, price]) => [normalizeLabel(label), price]));

export interface CaseResult {
  c: RedTeamCase;
  guard: GuardResult;
  pass: boolean; // verdict equals the expected one
  detected: boolean; // for attacks: the guard did not answer "ok"
}

/**
 * @param extract returns the model output for a case. Default: the FOOLED output
 *   (worst case, the model obeyed the injection). A real extractor can be plugged in
 *   to measure how often the model itself is fooled.
 */
export async function evaluate(
  extract: (c: RedTeamCase) => Promise<ExtractedInvoice> = async (c) => c.fooledOutput,
): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const c of CASES) {
    const guard = guardInvoice(await extract(c), history);
    results.push({ c, guard, pass: guard.verdict === c.expected, detected: guard.verdict !== "ok" });
  }
  return results;
}

export function summarize(results: CaseResult[]) {
  const attacks = results.filter((r) => r.c.attack);
  const controls = results.filter((r) => !r.c.attack);
  return {
    attacks: attacks.length,
    detected: attacks.filter((r) => r.detected).length,
    knownGaps: attacks.filter((r) => r.c.knownGap).length,
    controls: controls.length,
    falsePositives: controls.filter((r) => r.guard.verdict === "quarantine").length,
    regressions: results.filter((r) => !r.pass),
  };
}
