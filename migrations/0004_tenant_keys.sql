-- 0004_tenant_keys: per-restaurant data encryption keys (threat T8, crypto-shredding).
--
-- Each restaurant has one data key (DEK), stored only in wrapped form: encrypted by the
-- master key (KEK), which never enters the database. Deleting the restaurant deletes this
-- row (ON DELETE CASCADE): every encrypted document of that restaurant becomes unreadable,
-- including copies left in object storage or in backups.

CREATE TABLE tenant_keys (
  restaurant_id  uuid PRIMARY KEY REFERENCES restaurants(id) ON DELETE CASCADE,
  kek_id         text NOT NULL,        -- which master key wrapped it (enables KEK rotation)
  wrapped_dek    bytea NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE tenant_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_keys
  USING (restaurant_id = current_restaurant_id())
  WITH CHECK (restaurant_id = current_restaurant_id());

-- How each stored object is encrypted. Documents ingested before this migration stay 'none'.
ALTER TABLE documents
  ADD COLUMN encryption text NOT NULL DEFAULT 'none'
  CHECK (encryption IN ('none', 'aes-256-gcm/v1'));

GRANT SELECT, INSERT, DELETE ON tenant_keys TO app_user;
