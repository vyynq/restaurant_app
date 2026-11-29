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
