-- 0005_invoice_guard: result of the guard run on every extraction (threat T7).
-- A quarantined invoice is kept (it is evidence) but never used for prices or alerts.
ALTER TYPE invoice_status ADD VALUE IF NOT EXISTS 'quarantined';
ALTER TABLE invoices ADD COLUMN guard jsonb;
