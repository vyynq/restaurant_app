-- 0002_documents: document vault (decision 0004) and email intake (decision 0005).

CREATE TYPE document_kind AS ENUM ('invoice', 'delivery_note', 'contract', 'menu', 'pos_report', 'other');
CREATE TYPE document_source AS ENUM ('upload', 'email', 'einvoice');

-- Every incoming document, stored as received. storage_key is derived from the SHA-256:
-- the same file received twice is stored and processed only once per restaurant.
CREATE TABLE documents (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  kind           document_kind NOT NULL,
  filename       text NOT NULL,
  mime_type      text NOT NULL,
  size_bytes     integer NOT NULL CHECK (size_bytes >= 0),
  sha256         text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key    text NOT NULL,
  source         document_source NOT NULL,
  sender         text,                      -- sender address for the email source
  received_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, sha256)
);
CREATE INDEX documents_by_date ON documents (restaurant_id, received_at DESC);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON documents
  USING (restaurant_id = current_restaurant_id())
  WITH CHECK (restaurant_id = current_restaurant_id());

-- An invoice now points to its source document.
-- Existing invoices (development environments) are migrated before the columns are dropped.
ALTER TABLE invoices ADD COLUMN document_id uuid REFERENCES documents(id) ON DELETE CASCADE;

INSERT INTO documents (restaurant_id, kind, filename, mime_type, size_bytes, sha256, storage_key, source)
SELECT restaurant_id, 'invoice', file_key, 'application/octet-stream', 0,
       CASE WHEN file_sha256 ~ '^[0-9a-f]{64}$' THEN file_sha256 ELSE encode(digest(file_sha256, 'sha256'), 'hex') END,
       file_key, 'upload'
FROM invoices
ON CONFLICT (restaurant_id, sha256) DO NOTHING;

UPDATE invoices i SET document_id = d.id
FROM documents d
WHERE d.restaurant_id = i.restaurant_id AND d.storage_key = i.file_key;

DELETE FROM invoices WHERE document_id IS NULL; -- duplicate files: the invoice already exists
ALTER TABLE invoices ALTER COLUMN document_id SET NOT NULL;
ALTER TABLE invoices ADD CONSTRAINT invoices_document_unique UNIQUE (document_id);
ALTER TABLE invoices DROP COLUMN file_key, DROP COLUMN file_sha256;

-- Dedicated intake address: <inbox_token>@<domain>. Secret, long, random and revocable.
ALTER TABLE restaurants
  ADD COLUMN inbox_token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  ADD COLUMN price_alert_threshold_pct numeric(5,2) NOT NULL DEFAULT 5.00;

-- The email webhook must find the restaurant BEFORE the tenant is known, while RLS hides
-- the whole restaurants table. This function returns the id and nothing else.
-- It runs with the owner's rights: FORCE is removed on restaurants so that the owner
-- (and only the owner, app_user stays subject to RLS) can run this lookup,
-- even when it is not a superuser in production.
ALTER TABLE restaurants NO FORCE ROW LEVEL SECURITY;

CREATE FUNCTION restaurant_id_for_inbox(token text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM restaurants WHERE inbox_token = token
$$;
REVOKE ALL ON FUNCTION restaurant_id_for_inbox(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION restaurant_id_for_inbox(text) TO app_user;

-- app_user privileges on the tables of this migration and the following ones.
GRANT SELECT, INSERT, UPDATE, DELETE ON documents TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
