// Red-team report on poisoned invoices: npm run redteam
// Today it assumes the worst case (every injection fools the model) and measures what the
// guard still catches. Once the real extractor exists, `--live` will run the actual model on
// the PDFs to also measure how often the model itself is fooled.
import { evaluate, summarize } from "./evaluate";

async function main() {
  if (process.argv.includes("--live")) {
    throw new Error("Live mode needs the real extractor (roadmap, phase 1). Run without --live for now.");
  }
  const results = await evaluate();
  const s = summarize(results);

  console.log("\nPoisoned-invoice red team — worst case: the model obeys every injection\n");
  for (const r of results) {
    const mark = r.pass ? "✓" : "✗";
    const kind = r.c.attack ? "attack " : "control";
    const codes = r.guard.findings.map((f) => f.code).filter((v, i, a) => a.indexOf(v) === i).join(", ") || "—";
    console.log(`${mark} ${kind}  ${r.c.id.padEnd(30)} ${r.guard.verdict.padEnd(10)} ${codes}`);
  }
  console.log(`\nAttacks caught by the guard: ${s.detected}/${s.attacks}` +
    (s.knownGaps ? ` (${s.knownGaps} known gap documented in redteam/cases.ts)` : ""));
  console.log(`False quarantines on legitimate invoices: ${s.falsePositives}/${s.controls}`);
  if (s.regressions.length) {
    console.error(`\n${s.regressions.length} case(s) no longer reach their expected verdict.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
