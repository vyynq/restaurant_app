-- 0001_init : schéma du MVP + isolation multi-tenant par Row-Level Security.
--
-- Principe : chaque table métier porte restaurant_id. L'application se connecte
-- avec le rôle app_user (sans BYPASSRLS, non propriétaire des tables) et pose
-- app.restaurant_id au début de chaque transaction (voir src/server/db/tenant.ts).
-- Sans ce réglage, les politiques ne laissent rien voir ni écrire.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Restaurant courant de la transaction, NULL si non défini.
CREATE OR REPLACE FUNCTION current_restaurant_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.restaurant_id', true), '')::uuid
$$;

-- ---------------------------------------------------------------------------
-- Comptes (globaux : un utilisateur peut appartenir à plusieurs restaurants)
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL UNIQUE,
  name        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE restaurants (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL,
  margin_threshold_pct  numeric(5,2) NOT NULL DEFAULT 65.00,
  created_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE member_role AS ENUM ('owner', 'chef');

CREATE TABLE memberships (
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  role           member_role NOT NULL,
  PRIMARY KEY (user_id, restaurant_id)
);

-- ---------------------------------------------------------------------------
-- Achats
-- ---------------------------------------------------------------------------
CREATE TABLE suppliers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name           text NOT NULL,
  siret          text,
  UNIQUE (restaurant_id, name)
);

CREATE TYPE invoice_status AS ENUM ('uploaded', 'extracting', 'extracted', 'validated', 'failed');

CREATE TABLE invoices (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  supplier_id    uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  issued_at      date,
  total_ht       numeric(12,2),
  file_key       text NOT NULL,            -- clé dans le stockage objet
  file_sha256    text NOT NULL,            -- déduplication : même fichier = même facture
  status         invoice_status NOT NULL DEFAULT 'uploaded',
  error          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, file_sha256)
);

CREATE TYPE base_unit AS ENUM ('kg', 'l', 'piece');

CREATE TABLE ingredients (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name           text NOT NULL,
  base_unit      base_unit NOT NULL,
  UNIQUE (restaurant_id, name)
);

CREATE TABLE invoice_lines (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  invoice_id     uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  raw_label      text NOT NULL,            -- libellé tel qu'il apparaît sur la facture
  qty            numeric(12,3) NOT NULL,
  unit           text NOT NULL,            -- unité brute : "kg", "colis 5kg", "6x1L"...
  unit_price_ht  numeric(12,4) NOT NULL,
  ingredient_id  uuid REFERENCES ingredients(id) ON DELETE SET NULL,
  confidence     real                      -- confiance de l'extraction, 0 à 1
);

-- Historique de prix : source de vérité du coût d'un ingrédient.
CREATE TABLE ingredient_prices (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id        uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  ingredient_id        uuid NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  price_per_base_unit  numeric(12,4) NOT NULL CHECK (price_per_base_unit >= 0),
  effective_at         date NOT NULL,
  invoice_line_id      uuid REFERENCES invoice_lines(id) ON DELETE SET NULL
);
CREATE INDEX ingredient_prices_latest ON ingredient_prices (ingredient_id, effective_at DESC);

-- ---------------------------------------------------------------------------
-- Carte et ventes
-- ---------------------------------------------------------------------------
CREATE TABLE dishes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name           text NOT NULL,
  price_ttc      numeric(10,2) NOT NULL CHECK (price_ttc >= 0),
  vat_rate       numeric(5,4) NOT NULL DEFAULT 0.10,   -- 10 % en restauration sur place
  UNIQUE (restaurant_id, name)
);

-- Fiche technique : quantité d'un ingrédient dans une portion.
CREATE TABLE recipe_items (
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  dish_id        uuid NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  ingredient_id  uuid NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  qty            numeric(10,3) NOT NULL CHECK (qty > 0),
  unit           text NOT NULL,            -- g, kg, ml, cl, l, piece
  loss_pct       numeric(5,2) NOT NULL DEFAULT 0 CHECK (loss_pct >= 0 AND loss_pct < 100),
  PRIMARY KEY (dish_id, ingredient_id)
);

CREATE TABLE sales (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  dish_id        uuid NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  period_start   date NOT NULL,
  period_end     date NOT NULL,
  qty            integer NOT NULL CHECK (qty >= 0),
  revenue_ht     numeric(12,2),
  CHECK (period_end >= period_start)
);

CREATE TYPE alert_kind AS ENUM ('price_up', 'margin_low');

CREATE TABLE alerts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id  uuid NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  kind           alert_kind NOT NULL,
  payload        jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  sent_at        timestamptz
);

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE restaurants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON restaurants
  USING (id = current_restaurant_id())
  WITH CHECK (id = current_restaurant_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'suppliers', 'invoices', 'invoice_lines', 'ingredients', 'ingredient_prices',
    'dishes', 'recipe_items', 'sales', 'alerts'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (restaurant_id = current_restaurant_id())
         WITH CHECK (restaurant_id = current_restaurant_id())', t);
  END LOOP;
END $$;

-- users et memberships restent sans RLS : l'authentification doit pouvoir lister
-- les restaurants d'un utilisateur avant de choisir un tenant. Seule l'API d'auth
-- y touche, et toujours filtrée par user_id.

-- ---------------------------------------------------------------------------
-- Rôle applicatif (le mot de passe est défini hors migration, cf. README)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT EXECUTE ON FUNCTION current_restaurant_id() TO app_user;
