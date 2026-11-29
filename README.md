# Copilote de marge

La marge réelle de chaque plat d'un restaurant, calculée à partir de ses factures fournisseurs, sans paramétrage.

Cadrage du MVP : https://claude.ai/artifact/EKqCpd43rtUUchrbmSSsMV

## Démarrage

Prérequis : Node.js ≥ 22.9 et Docker.

```bash
cp .env.example .env          # puis choisir un APP_DB_PASSWORD
npm install
npm run db:up                 # PostgreSQL + MinIO en local
npm run db:migrate            # schéma, RLS, rôle app_user, file pg-boss
npm run db:seed               # restaurant de démo : copier l'id affiché dans DEMO_RESTAURANT_ID
npm run dev                   # http://localhost:3000
npm run worker                # dans un second terminal
```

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

## Organisation du code

| Dossier | Contenu |
|---|---|
| `migrations/` | SQL versionné : schéma, RLS, rôles. Fait foi. |
| `src/domain/` | Logique métier pure et testée : unités, coût matière, marge, menu engineering, contrat d'extraction |
| `src/server/db/` | Client Drizzle (`app_user`), schéma typé, `withTenant` |
| `src/server/jobs/` | Jobs du worker (extraction de facture) |
| `src/worker/` | Process worker pg-boss |
| `src/app/` | Pages et routes API Next.js |
| `scripts/` | Migration et données de démo |

## Prochaines étapes

- [ ] Authentification (Better Auth) et sélection du restaurant
- [ ] Upload des factures vers le stockage objet (URL signées) + déduplication par SHA-256
- [ ] Extracteur Gemini (remplace `FakeExtractor`), mesuré sur 20 vraies factures
- [ ] Écran de validation des lignes extraites et rattachement aux ingrédients
- [ ] Import de la carte et fiches techniques suggérées
- [ ] Import CSV des ventes, alertes par e-mail
- [ ] Déploiement : VPS + Docker Compose + Caddy, sauvegardes chiffrées
