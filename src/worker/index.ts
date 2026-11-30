// Worker process: consumes the jobs queued by the API. Run with: npm run worker
import { createBoss, QUEUES, type ExtractInvoiceJob } from "@/server/queue";
import { extractInvoice } from "@/server/jobs/extract-invoice";
import { FakeExtractor } from "@/server/extraction/fake-extractor";
import { pool } from "@/server/db/client";
import { storeFromEnv } from "@/server/storage";

async function main() {
  const boss = createBoss();
  boss.on("error", (err) => console.error("[pg-boss]", err));
  await boss.start();

  const deps = {
    extractor: new FakeExtractor(), // TODO: real extractor, chosen by benchmark (see roadmap)
    store: storeFromEnv(),
  };

  await boss.work<ExtractInvoiceJob>(QUEUES.extractInvoice, async ([job]) => {
    const result = await extractInvoice(job.data, deps);
    console.log(`[extract-invoice] ${job.data.invoiceId}: ${result.lines} lines`);
    return result;
  });

  console.log("Worker ready");

  const shutdown = async () => {
    await boss.stop({ graceful: true });
    await pool.end();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
