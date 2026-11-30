// Drizzle schema: typed mirror of migrations/*.sql.
// The SQL migrations are the source of truth (they also hold RLS and roles);
// this file only exists to write typed queries.
import { sql } from "drizzle-orm";
import type { GuardResult } from "@/domain/invoice-guard";
import {
  pgTable, pgEnum, uuid, text, numeric, date, timestamp, real, integer, jsonb, primaryKey, unique, customType,
} from "drizzle-orm/pg-core";

export const memberRole = pgEnum("member_role", ["owner", "chef"]);
export const invoiceStatus = pgEnum("invoice_status", ["uploaded", "extracting", "extracted", "validated", "failed", "quarantined"]);
export const baseUnit = pgEnum("base_unit", ["kg", "l", "piece"]);
export const alertKind = pgEnum("alert_kind", ["price_up", "margin_low"]);
export const documentKind = pgEnum("document_kind", ["invoice", "delivery_note", "contract", "menu", "pos_report", "other"]);
export const documentSource = pgEnum("document_source", ["upload", "email", "einvoice"]);

// Accounts managed by Better Auth (migration 0003): only the columns our queries need.
export const authUser = pgTable("auth_user", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
});

export const restaurants = pgTable("restaurants", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  marginThresholdPct: numeric("margin_threshold_pct", { precision: 5, scale: 2 }).notNull().default("65.00"),
  priceAlertThresholdPct: numeric("price_alert_threshold_pct", { precision: 5, scale: 2 }).notNull().default("5.00"),
  inboxToken: text("inbox_token").notNull().unique().default(sql`encode(gen_random_bytes(16), 'hex')`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const memberships = pgTable("memberships", {
  userId: uuid("user_id").notNull().references(() => authUser.id, { onDelete: "cascade" }),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  role: memberRole("role").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.restaurantId] })]);

export const suppliers = pgTable("suppliers", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  siret: text("siret"),
}, (t) => [unique().on(t.restaurantId, t.name)]);

// PostgreSQL bytea <-> Node.js Buffer.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// Per-restaurant data keys, wrapped by the master key (migration 0004).
export const tenantKeys = pgTable("tenant_keys", {
  restaurantId: uuid("restaurant_id").primaryKey().references(() => restaurants.id, { onDelete: "cascade" }),
  kekId: text("kek_id").notNull(),
  wrappedDek: bytea("wrapped_dek").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  kind: documentKind("kind").notNull(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  storageKey: text("storage_key").notNull(),
  source: documentSource("source").notNull(),
  sender: text("sender"),
  encryption: text("encryption").$type<"none" | "aes-256-gcm/v1">().notNull().default("none"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique().on(t.restaurantId, t.sha256)]);

export const invoices = pgTable("invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  documentId: uuid("document_id").notNull().unique().references(() => documents.id, { onDelete: "cascade" }),
  supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
  issuedAt: date("issued_at"),
  totalHt: numeric("total_ht", { precision: 12, scale: 2 }),
  status: invoiceStatus("status").notNull().default("uploaded"),
  error: text("error"),
  guard: jsonb("guard").$type<GuardResult>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ingredients = pgTable("ingredients", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  baseUnit: baseUnit("base_unit").notNull(),
}, (t) => [unique().on(t.restaurantId, t.name)]);

export const invoiceLines = pgTable("invoice_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  invoiceId: uuid("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
  rawLabel: text("raw_label").notNull(),
  qty: numeric("qty", { precision: 12, scale: 3 }).notNull(),
  unit: text("unit").notNull(),
  unitPriceHt: numeric("unit_price_ht", { precision: 12, scale: 4 }).notNull(),
  ingredientId: uuid("ingredient_id").references(() => ingredients.id, { onDelete: "set null" }),
  confidence: real("confidence"),
});

export const ingredientPrices = pgTable("ingredient_prices", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  ingredientId: uuid("ingredient_id").notNull().references(() => ingredients.id, { onDelete: "cascade" }),
  pricePerBaseUnit: numeric("price_per_base_unit", { precision: 12, scale: 4 }).notNull(),
  effectiveAt: date("effective_at").notNull(),
  invoiceLineId: uuid("invoice_line_id").references(() => invoiceLines.id, { onDelete: "set null" }),
});

export const dishes = pgTable("dishes", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  priceTtc: numeric("price_ttc", { precision: 10, scale: 2 }).notNull(),
  vatRate: numeric("vat_rate", { precision: 5, scale: 4 }).notNull().default("0.10"),
}, (t) => [unique().on(t.restaurantId, t.name)]);

export const recipeItems = pgTable("recipe_items", {
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  dishId: uuid("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
  ingredientId: uuid("ingredient_id").notNull().references(() => ingredients.id, { onDelete: "restrict" }),
  qty: numeric("qty", { precision: 10, scale: 3 }).notNull(),
  unit: text("unit").notNull(),
  lossPct: numeric("loss_pct", { precision: 5, scale: 2 }).notNull().default("0"),
}, (t) => [primaryKey({ columns: [t.dishId, t.ingredientId] })]);

export const sales = pgTable("sales", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  dishId: uuid("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  qty: integer("qty").notNull(),
  revenueHt: numeric("revenue_ht", { precision: 12, scale: 2 }),
});

export const alerts = pgTable("alerts", {
  id: uuid("id").primaryKey().defaultRandom(),
  restaurantId: uuid("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  kind: alertKind("kind").notNull(),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
});
