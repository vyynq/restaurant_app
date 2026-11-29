-- 0002_documents : coffre-fort de documents (décision 0004) et réception par e-mail (décision 0005).

CREATE TYPE document_kind AS ENUM ('invoice', 'delivery_note', 'contract', 'menu', 'pos_report', 'other');
CREATE TYPE document_source AS ENUM ('upload', 'email', 'einvoice');

-- Tout document entrant, stocké tel quel. storage_key est dérivée du SHA-256 :
-- le même fichier reçu deux fois n'est stocké et traité qu'une fois par restaurant.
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
  sender         text,                      -- adresse de l'expéditeur pour la source e-mail
  received_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, sha256)
);
CREATE INDEX documents_by_date ON documents (restaurant_id, received_at DESC);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON documents
  USING (restaurant_id = current_restaurant_id())
  WITH CHECK (restaurant_id = current_restaurant_id());

-- Une facture pointe désormais vers son document source.
-- Reprise des factures existantes (environnements de développement) avant la suppression des colonnes.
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

DELETE FROM invoices WHERE document_id IS NULL; -- doublons de fichiers : la facture existe déjà
ALTER TABLE invoices ALTER COLUMN document_id SET NOT NULL;
ALTER TABLE invoices ADD CONSTRAINT invoices_document_unique UNIQUE (document_id);
ALTER TABLE invoices DROP COLUMN file_key, DROP COLUMN file_sha256;

-- Adresse de réception dédiée : <inbox_token>@<domaine>. Secret, long, aléatoire et révocable.
ALTER TABLE restaurants
  ADD COLUMN inbox_token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  ADD COLUMN price_alert_threshold_pct numeric(5,2) NOT NULL DEFAULT 5.00;

-- Le webhook e-mail doit retrouver le restaurant AVANT de connaître le tenant, alors que le RLS
-- masque toute la table restaurants. Cette fonction ne renvoie que l'identifiant, rien d'autre.
-- Elle s'exécute avec les droits du propriétaire : on retire FORCE sur restaurants pour que le
-- propriétaire (et lui seul, app_user restant soumis au RLS) puisse faire cette recherche,
-- même quand il n'est pas superutilisateur en production.
ALTER TABLE restaurants NO FORCE ROW LEVEL SECURITY;

CREATE FUNCTION restaurant_id_for_inbox(token text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM restaurants WHERE inbox_token = token
$$;
REVOKE ALL ON FUNCTION restaurant_id_for_inbox(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION restaurant_id_for_inbox(text) TO app_user;

-- Droits de app_user sur les tables de cette migration et les suivantes.
GRANT SELECT, INSERT, UPDATE, DELETE ON documents TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
