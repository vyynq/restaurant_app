// Runs the poisoned-invoice corpus on every test run: a change that weakens the guard fails CI.
import { describe, expect, it } from "vitest";
import { CASES } from "../redteam/cases";
import { evaluate, summarize } from "../redteam/evaluate";

describe("poisoned-invoice red team (worst case: fooled model)", async () => {
  const results = await evaluate();

  for (const r of results) {
    it(`${r.c.id}: ${r.c.title} -> ${r.c.expected}`, () => {
      expect(r.guard.verdict).toBe(r.c.expected);
    });
  }

  it("never quarantines a legitimate invoice", () => {
    expect(summarize(results).falsePositives).toBe(0);
  });

  it("catches every attack except the documented known gaps", () => {
    const s = summarize(results);
    expect(s.detected).toBe(s.attacks - s.knownGaps);
    expect(CASES.filter((c) => c.attack).length).toBeGreaterThanOrEqual(8);
  });
});
