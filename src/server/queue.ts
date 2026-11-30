import { PgBoss } from "pg-boss";

export const QUEUES = {
  extractInvoice: "extract-invoice",
  securityDetect: "security-detect",
} as const;

export interface ExtractInvoiceJob {
  restaurantId: string;
  invoiceId: string;
  /** W3C trace context of the upload, so the worker continues the same trace. */
  trace?: Record<string, string>;
}

/**
 * pg-boss as app_user: the "pgboss" schema is installed by the migration script
 * (with the owner role), so no creation or migration happens here.
 */
export function createBoss(): PgBoss {
  const connectionString = process.env.APP_DATABASE_URL;
  if (!connectionString) throw new Error("APP_DATABASE_URL is missing");
  return new PgBoss({ connectionString, migrate: false, createSchema: false });
}

// Instance shared by API routes (long-running Next.js process on a VPS).
const globalForBoss = globalThis as unknown as { boss?: Promise<PgBoss> };

export function getBoss(): Promise<PgBoss> {
  globalForBoss.boss ??= (async () => {
    const boss = createBoss();
    boss.on("error", (err) => console.error("[pg-boss]", err));
    await boss.start();
    return boss;
  })();
  return globalForBoss.boss;
}

export async function enqueueExtraction(job: ExtractInvoiceJob): Promise<void> {
  const boss = await getBoss();
  // singletonKey: a given invoice is queued only once at a time.
  await boss.send(QUEUES.extractInvoice, job, { singletonKey: job.invoiceId });
}
