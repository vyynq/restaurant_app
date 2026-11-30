// Worker process: consumes the jobs queued by the API. Run with: npm run worker
import { createBoss, QUEUES, type ExtractInvoiceJob } from "@/server/queue";
import { extractInvoice } from "@/server/jobs/extract-invoice";
import { FakeExtractor } from "@/server/extraction/fake-extractor";
import { RedTeamExtractor } from "@/server/extraction/redteam-extractor";
import { pool } from "@/server/db/client";
import { storeFromEnv } from "@/server/storage";
import { disarmFromEnv } from "@/server/extraction/disarm";
import { Pool } from "pg";
import { detectorConnectionString, notify, runDetection } from "@/server/security/detection";

async function main() {
  const boss = createBoss();
  boss.on("error", (err) => console.error("[pg-boss]", err));
  await boss.start();

  const deps = {
    // TODO: real extractor, chosen by benchmark (see roadmap). EXTRACTOR=redteam simulates a
    // fooled model on the red-team corpus (development demos of the guard).
    extractor: process.env.EXTRACTOR === "redteam" ? new RedTeamExtractor() : new FakeExtractor(),
    store: storeFromEnv(),
    disarm: await disarmFromEnv(),
  };

  await boss.work<ExtractInvoiceJob>(QUEUES.extractInvoice, async ([job]) => {
    const result = await extractInvoice(job.data, deps);
    console.log(`[extract-invoice] ${job.data.invoiceId}: ${result.lines} lines`);
    return result;
  });

  // Detection rules every minute, with the security_detector role (its own small pool).
  const detectorUrl = detectorConnectionString();
  const detectorPool = detectorUrl ? new Pool({ connectionString: detectorUrl, max: 1 }) : null;
  if (detectorPool) {
    await boss.schedule(QUEUES.securityDetect, "* * * * *");
    await boss.work(QUEUES.securityDetect, async () => {
      await notify(await runDetection(detectorPool));
    });
  } else {
    console.warn("[detection] DETECTOR_DATABASE_URL is not set: detection rules are not running");
  }

  console.log("Worker ready");

  const shutdown = async () => {
    await boss.stop({ graceful: true });
    await pool.end();
    await detectorPool?.end();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
