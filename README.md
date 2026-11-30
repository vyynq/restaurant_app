# Copilote de marge

La marge réelle de chaque plat d'un restaurant, calculée à partir de ses factures fournisseurs, sans paramétrage.

Cadrage du MVP : https://claude.ai/artifact/EKqCpd43rtUUchrbmSSsMV

## Démarrage

Prérequis : Node.js ≥ 22.9 et Docker.

```bash
cp .env.example .env          # puis choisir un APP_DB_PASSWORD
npm install
npm run db:up                 # PostgreSQL en local (attend qu'il soit prêt)
npm run db:migrate            # schéma, RLS, rôle app_user, file pg-boss
npm run db:seed               # compte de démo : demo@copilote.local / demo-copilote-2026
npm run dev                   # http://localhost:3000
npm run worker                # dans un second terminal
```

Tester la réception d'une facture par e-mail (l'app et le worker doivent tourner) :
`npm run test:email` ou `npm run test:email -- chemin/vers/facture.pdf`.

Vérifications : `npm run lint`, `npm run typecheck`, `npm test`. Les tests d'intégration
tournent dès que `APP_DATABASE_URL` pointe vers une base migrée ; sinon ils sont ignorés.

## Architecture

```
Next.js (pages + API) ──► PostgreSQL (données + file de jobs pg-boss)
                                │
                          Worker (même code) ──► modèle IA vision (extraction)
                                │
                          Stockage objet S3 (factures)
```

- **Un seul langage** (TypeScript) et **un seul service de données** (PostgreSQL) : la file de
  jobs vit dans Postgres via pg-boss, pas de Redis à héberger.
- L'API ne fait qu'enregistrer la facture et poser un job ; l'appel au modèle se fait dans le
  worker, hors transaction.

## Authentification

Better Auth (e-mail et mot de passe, haché en scrypt), sessions de 30 jours en cookie `httpOnly`.
Les tables `auth_*` sont créées par `migrations/0003_auth.sql`. Chaque compte est rattaché à son
restaurant (`memberships`, rôle patron ou chef) ; `getCurrentContext()` est le seul point qui
transforme une session en restaurant. `src/proxy.ts` redirige vers `/connexion` sans cookie, mais la
vérification réelle est faite côté serveur sur chaque page et chaque route d'API.
Limitation de débit : 5 tentatives de connexion et 3 inscriptions par minute.

## Sécurité multi-tenant

Chaque table métier porte `restaurant_id`, et l'isolation est faite **par la base**, pas par le code :

- les migrations créent le rôle `app_user` (`NOBYPASSRLS`, non propriétaire des tables) ;
  l'application et le worker se connectent **uniquement** avec ce rôle ;
- chaque table a une politique RLS `restaurant_id = current_restaurant_id()` en lecture et en écriture ;
- `withTenant(restaurantId, fn)` (`src/server/db/tenant.ts`) ouvre une transaction et pose
  `app.restaurant_id` en local : le réglage disparaît au commit, il ne fuit jamais d'une requête à l'autre ;
- sans tenant, une requête ne voit aucune ligne. Un oubli de `WHERE` ne peut donc pas exposer
  les données d'un autre restaurant.

Les tests de `tests/integration.test.ts` vérifient ces garanties sur un vrai PostgreSQL.

## Coffre-fort de documents

Tous les documents passent par `ingestDocument()` (`src/server/documents/ingest.ts`) :
contrôle du type et de la taille, empreinte SHA-256, déduplication, stockage immuable
(`restaurants/<id>/<sha256>`), enregistrement, puis extraction en arrière-plan pour les factures.
Le stockage est local en développement (`STORAGE_DRIVER=local`, dossier `.storage/`) et S3
compatible (Cloudflare R2, Scaleway, OCI) en pré-production et en production.

## Réception des factures par e-mail

Chaque restaurant a une adresse `<inbox_token>@INBOUND_EMAIL_DOMAIN`. Un relais e-mail
(Cloudflare Email Routing + Worker, par exemple) poste le message sur `POST /api/inbound/email` :

```json
{ "to": "…", "from": "…", "subject": "…",
  "attachments": [{ "filename": "f.pdf", "contentType": "application/pdf", "contentBase64": "…" }] }
```

En-têtes obligatoires : `x-inbound-timestamp` (secondes Unix) et `x-inbound-signature`
= HMAC-SHA256(`INBOUND_EMAIL_SECRET`, `"<timestamp>.<corps brut>"`) en hexadécimal.
Une requête de plus de 5 minutes est refusée (anti-rejeu). Les petits logos de signature
sont ignorés. En production, limiter aussi la taille des requêtes au niveau du reverse proxy.

## Décisions et principes

Les choix structurants sont dans [`docs/decisions/`](docs/decisions/README.md) et les règles du
produit dans [`docs/principes.md`](docs/principes.md).

## Organisation du code

| Dossier | Contenu |
|---|---|
| `migrations/` | SQL versionné : schéma, RLS, rôles. Fait foi. |
| `src/domain/` | Logique métier pure et testée : unités, coût matière, marge, menu engineering, hausses de prix, règles des documents, contrat d'extraction |
| `src/server/db/` | Client Drizzle (`app_user`), schéma typé, `withTenant` |
| `src/server/documents/`, `src/server/storage.ts` | Coffre-fort : ingestion et stockage objet |
| `src/server/inbound/` | Réception des documents par e-mail |
| `src/server/jobs/` | Jobs du worker (extraction de facture) |
| `src/worker/` | Process worker pg-boss |
| `src/app/` | Pages et routes API Next.js |
| `scripts/` | Migration et données de démo |

## Feuille de route

1. **Coffre-fort et alertes de prix** (en cours)
   - [x] Stockage immuable et dédupliqué des documents
   - [x] Réception des factures par e-mail signée
   - [x] Détection des hausses de prix (domaine)
   - [x] Authentification (Better Auth) et upload depuis l'app
   - [ ] Extracteur IA réel, choisi par banc d'essai sur de vraies factures
   - [ ] Rapprochement des lignes avec les ingrédients, enregistrement des prix, alertes par e-mail
2. **Comparateur de fournisseurs** : rapprochement des produits entre fournisseurs
3. **Marge et simulation** : fiches des 10 plats principaux, branchement caisse
4. **Prix conseillés** : historique des ventes, prix du quartier
5. **Assistant IA** sur les données du restaurant
6. **Comparaisons anonymes entre restaurants**

Déploiement : VPS + Docker Compose + Caddy, sauvegardes chiffrées.
