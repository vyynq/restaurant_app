# Copilote

The real margin of every dish in a restaurant, computed from its supplier invoices, with no setup.

The product targets French restaurants: the user interface is in French; code, docs and
commit messages are in English.

MVP scoping document: https://claude.ai/artifact/EKqCpd43rtUUchrbmSSsMV

## Getting started

Requirements: Node.js ≥ 22.9 and Docker.

```bash
cp .env.example .env          # then fill APP_DB_PASSWORD, BETTER_AUTH_SECRET and MASTER_KEY
                              # (secrets: openssl rand -base64 32)
npm install
npm run db:up                 # local PostgreSQL (waits until it is ready)
npm run db:migrate            # schema, RLS, app_user role, pg-boss queue
npm run db:seed               # demo account: demo@copilote.local / demo-copilote-2026
npm run dev                   # http://localhost:3000
npm run worker                # in a second terminal
```

Test invoice intake by email (the app and the worker must be running):
`npm run test:email` or `npm run test:email -- path/to/invoice.pdf`.

Checks: `npm run lint`, `npm run typecheck`, `npm test`. Integration tests run whenever
`APP_DATABASE_URL` points to a migrated database; otherwise they are skipped.

## Architecture

A **modular monolith with satellite services** (decision 0010): the core (app, worker,
PostgreSQL) stays one codebase and one database; the two components that handle untrusted
input or a third-party key run as separate services, each in its own trust zone.

```
             Browser / email relay
                      │
             Next.js app (pages + API) ──► PostgreSQL (data, RLS, pg-boss queue, security log)
                                                 │
                                           Worker  ── holds tenant keys, talks to the database
                                         ┌───────┴────────┐
                     Sandbox (PDF → PNG)                   Extraction (AI model)
                     no secrets, no egress                 AI key only, never the original file
```

| Component | Holds | Never holds |
|---|---|---|
| app | session secret, master key (encrypts uploads), DB access (app_user) | AI key, PDF parser |
| worker | master key, DB access | PDF parser, AI key |
| sandbox | nothing | any secret, any network route out |
| extraction | AI provider key | DB access, tenant keys, original files |

Without `SANDBOX_URL` / `EXTRACTION_URL`, the worker does both in-process (development).
`docker compose --profile split up -d --build` runs the split version locally.

## Authentication

Better Auth (email and password, scrypt hash), 30-day sessions in an `httpOnly` cookie.
The `auth_*` tables are created by `migrations/0003_auth.sql`. Each account is linked to its
restaurant (`memberships`, owner or chef role); `getCurrentContext()` is the only place that
turns a session into a restaurant. `src/proxy.ts` redirects to `/sign-in` when there is no
cookie, but the real check happens on the server for every page and API route.
Rate limiting: 5 sign-in attempts and 3 sign-ups per minute. Cookies are `Secure` only when
`BETTER_AUTH_URL` is `https://` (Safari rejects Secure cookies on plain-HTTP localhost).

The server checks its configuration at startup (`src/instrumentation.ts`) and exits with the
list of missing or invalid variables.

## Multi-tenant security

Every business table carries `restaurant_id`, and isolation is enforced **by the database**,
not by application code:

- migrations create the `app_user` role (`NOBYPASSRLS`, does not own the tables);
  the app and the worker connect **only** with this role;
- every table has an RLS policy `restaurant_id = current_restaurant_id()` for reads and writes;
- `withTenant(restaurantId, fn)` (`src/server/db/tenant.ts`) opens a transaction and sets
  `app.restaurant_id` locally: the setting disappears on commit and never leaks between requests;
- without a tenant, a query sees no rows. A missing `WHERE` cannot expose another
  restaurant's data.

`tests/integration.test.ts` checks these guarantees against a real PostgreSQL, and
`npm run test:tenants` (also run in CI) attacks the running app: it discovers every route from the
build manifest, calls each one as restaurant A with restaurant B's identifiers, and fails if any of
B's planted canaries shows up. It was validated by disabling RLS on purpose: it caught 5 leaks.

Threat model: [`docs/security.md`](docs/security.md).

## Document vault

Every document goes through `ingestDocument()` (`src/server/documents/ingest.ts`):
type and size checks, SHA-256 fingerprint, deduplication, immutable storage
(`restaurants/<id>/<sha256>`), persistence, then background extraction for invoices.
Storage is local in development (`STORAGE_DRIVER=local`, `.storage/` folder) and
S3-compatible (Cloudflare R2, Scaleway, OCI) in staging and production.

## Encryption and crypto-shredding

Every document is encrypted with AES-256-GCM before it reaches storage, with **one data key per
restaurant**, itself wrapped by a master key that never enters the database (`MASTER_KEY`, later
Vault or a KMS). Deleting a restaurant (`npm run tenant:delete -- <id>`) destroys its key: any copy
of its documents left in storage or in backups becomes permanently unreadable. Scope and limits:
[decision 0008](docs/decisions/0008-envelope-encryption-crypto-shredding.md).

## Poisoned invoices (indirect prompt injection)

A supplier can hide instructions in an invoice (white text, 1-point font, text outside the page, PDF
metadata) to make the AI misread prices. The extraction prompt treats documents as data, but the
real defense assumes the model **was** fooled: a guard (`src/domain/invoice-guard.ts`) checks the
model's output against arithmetic and the restaurant's own price history, and quarantines what
looks manipulated. `redteam/` holds 11 generated PDFs; `npm run redteam` prints the report and the
tests fail if the guard regresses:

```
Attacks caught by the guard: 7/8 (1 known gap documented in redteam/cases.ts)
False quarantines on legitimate invoices: 0/3
```

The red team also found a real flaw: invoices only flagged for review were feeding the price
history, so a ×10 poisoned invoice made the next legitimate one look manipulated. The history
now only uses trusted invoices. `EXTRACTOR=redteam npm run worker` simulates a fooled model on
the corpus to see the quarantine screen.

## Document sandbox

Three layers before a model reads anything (threat T6): **ClamAV** scans every file at intake
(`CLAMAV_HOST`, `docker compose --profile security up -d`); a **static PDF inspection** quarantines
PDFs carrying scripts, launch actions or attachments, without ever parsing them; **content disarm**
renders each page to an image in a constrained child process (no environment, timeout, page and
memory limits), so the model only sees what a person would see: white text, off-page text and
metadata are gone.

## Detection and response

Prevention fails eventually, so attacks must also be **seen** (threat T10, decision 0009).

- **Security events** (failed sign-ins, throttling, forged webhooks, malware, weaponized PDFs,
  quarantined invoices, unknown document ids…) go to stdout as JSON lines and to an
  **append-only** table: the app can insert, never read, update or delete, so an intruder
  cannot erase their traces.
- **Honeytokens**: decoy admin accounts, a decoy document advertised in `robots.txt`, decoy
  paths that scanners probe (`/admin`, `/.env`, `/wp-login.php`). No legitimate user ever
  touches them, so one contact is a critical alert.
- **Detection rules** (`src/server/security/detection.ts`, documented in
  [docs/detection/rules.md](docs/detection/rules.md)): 8 SQL rules mapped to MITRE ATT&CK,
  run every minute by the worker with a dedicated read-only role, deduplicated alerts.
- **Purple team in CI**: `npm run purple-team` attacks the running app (distributed brute
  force, credential stuffing, scanner, IDOR enumeration, decoys, forged webhooks, weaponized
  PDFs), then runs the rules and fails if any technique went unnoticed.

```bash
npm start                 # in one terminal
npm run purple-team       # 8/8 attack techniques detected
npm run detect -- --all   # latest alerts
```

## Cloud platform (Kubernetes)

Everything below runs on a throwaway cluster in CI at every push (`kind`), and on a laptop
with `deploy/k8s/dev-up.sh` (k3d). Production on one Oracle Always Free VM uses the same
manifests (decision 0011).

| Layer | What | Proven in CI by |
|---|---|---|
| Workloads | One Deployment per trust zone; non-root, read-only filesystems, no capabilities, seccomp; Pod Security `restricted` on the namespace | A privileged or root pod is refused |
| Network | Default-deny NetworkPolicies; sandbox without egress; worker without internet; extraction to public HTTPS only | 10 allowed/blocked flows probed from inside the pods |
| Zero trust | Linkerd mTLS everywhere; sandbox and extraction accept the **worker's identity** only | With the NetworkPolicy deleted, the app still gets a 403 |
| Supply chain | Kyverno admits only images signed by this repository's CI (cosign keyless, Rekor), pinned by digest | Signed image admitted, unsigned image in our own registry refused, Docker Hub refused |
| GitOps | Argo CD deploys `deploy/k8s/overlays/prod`; an AppProject limits what Git may create (no Secrets, no cluster-wide objects); drift is reverted | A deleted NetworkPolicy comes back on its own |
| Secrets | OpenBao (Vault fork) + External Secrets; values generated inside OpenBao, read-only Kubernetes auth, audit log | Secrets owned by External Secrets, reads in the audit log |
| Runtime | Falco (eBPF) with Copilote rules → Falcosidekick → app → detection rule R9 | A shell opened in the sandbox becomes a critical alert |
| Observability | OpenTelemetry spans with W3C context across app → queue → worker → services; Jaeger | One trace spans the four processes |

```bash
deploy/k8s/dev-up.sh                      # k3d cluster, images, random secrets, deploy
MESH=1 deploy/k8s/dev-up.sh               # same, with Linkerd
deploy/k8s/test-isolation.sh              # prove the network rules from inside
kubectl -n copilote port-forward svc/app 8080:80
kubectl -n copilote port-forward svc/jaeger 16686:16686   # traces
```

Every third-party installer is pinned and checked against a SHA-256 recorded in the
repository (Linkerd CLI, Kyverno, Argo CD and Helm charts), like the GitHub Actions pinned
to commits.

## Invoice intake by email

Each restaurant has an address `<inbox_token>@INBOUND_EMAIL_DOMAIN`. An email relay
(e.g. Cloudflare Email Routing + Worker) posts the message to `POST /api/inbound/email`:

```json
{ "to": "…", "from": "…", "subject": "…",
  "attachments": [{ "filename": "f.pdf", "contentType": "application/pdf", "contentBase64": "…" }] }
```

Required headers: `x-inbound-timestamp` (Unix seconds) and `x-inbound-signature`
= HMAC-SHA256(`INBOUND_EMAIL_SECRET`, `"<timestamp>.<raw body>"`), hex-encoded.
Requests older than 5 minutes are rejected (replay protection). Small signature logos are
ignored. In production, also cap the request size at the reverse proxy.

## Software supply chain

Every push runs lint, types, tests, the tenant fuzzer, `npm audit` (high and critical) and
gitleaks on the full history. Third-party actions are pinned to commit SHAs and kept up to date by
Dependabot. The `Dockerfile` builds two distroless, non-root images:

| Image | Contents |
|---|---|
| `ghcr.io/vyynq/restaurant_app/app` | Next.js standalone server |
| `ghcr.io/vyynq/restaurant_app/worker` | Worker and migrations bundled into single files, no `node_modules` |

Images are scanned with Trivy, published with an SBOM and SLSA provenance, signed keyless with
cosign (Sigstore) and their signature is verified in CI. To verify an image yourself:

```bash
cosign verify ghcr.io/vyynq/restaurant_app/app:latest \
  --certificate-identity-regexp '^https://github.com/vyynq/restaurant_app/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

## Decisions, principles, roadmap

- Architecture decisions: [`docs/decisions/`](docs/decisions/README.md)
- Product principles: [`docs/principles.md`](docs/principles.md)
- Roadmap: [`docs/roadmap.md`](docs/roadmap.md)

## Code layout

| Folder | Contents |
|---|---|
| `migrations/` | Versioned SQL: schema, RLS, roles. Source of truth. |
| `src/domain/` | Pure, tested business logic: units, food cost, margin, menu engineering, price increases, document rules, extraction contract |
| `src/server/db/` | Drizzle client (`app_user`), typed schema, `withTenant` |
| `src/server/auth*.ts`, `src/server/accounts.ts`, `src/server/current-restaurant.ts` | Authentication, accounts and restaurant membership |
| `src/server/documents/`, `src/server/storage.ts` | Vault: ingestion and object storage |
| `src/server/inbound/` | Document intake by email |
| `src/server/jobs/` | Worker jobs (invoice extraction) |
| `src/worker/` | pg-boss worker process |
| `src/app/` | Next.js pages and API routes (`(app)` signed-in area, `(auth)` sign-in and sign-up) |
| `scripts/` | Migrations, demo data, email intake test |
