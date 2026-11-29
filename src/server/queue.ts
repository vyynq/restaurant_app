import { PgBoss } from "pg-boss";

export const QUEUES = {
  extractInvoice: "extract-invoice",
} as const;

export interface ExtractInvoiceJob {
  restaurantId: string;
  invoiceId: string;
}

/**
 * pg-boss en tant que app_user : le schéma "pgboss" est installé par le script de
 * migration (avec le rôle propriétaire), donc ici ni création ni migration.
 */
export function createBoss(): PgBoss {
  const connectionString = process.env.APP_DATABASE_URL;
  if (!connectionString) throw new Error("APP_DATABASE_URL manquant");
  return new PgBoss({ connectionString, migrate: false, createSchema: false });
}

// Instance partagée par les routes de l'API (process Next.js long, sur VPS).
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
  // singletonKey : une même facture n'est mise en file qu'une fois à la fois.
  await boss.send(QUEUES.extractInvoice, job, { singletonKey: job.invoiceId });
}
