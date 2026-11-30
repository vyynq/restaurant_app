# Roadmap

Goal: a product **online and used by real restaurants**, and a project that demonstrates a
cloud and security engineering level. Every phase ends with something that works.

Legend: 🧑 = Ilyas · 🤖 = Claude · 🤝 = together

## Phase 1 — A real, usable product (in progress)

- [x] 🤖 **Authentication**: sign-up, sign-in, sessions, owner / chef roles, one restaurant per account, protected routes
- [ ] 🧑 Collect 10 to 20 real supplier invoices (and a menu) from one or two restaurants
- [ ] 🤝 **Real AI extractor**: benchmark 2 or 3 models (accuracy, cost per invoice), choice recorded as a decision
- [ ] 🤖 **Invoice validation**: line correction screen, matching with ingredients, price recording
- [ ] 🤖 **Price alerts** wired: on every validated invoice, detect increases and record the alert

## Phase 2 — Online and properly operated

- [ ] 🧑 Create the accounts: Oracle Cloud (or Azure for Students), Cloudflare, a domain name
- [ ] 🤖 **Terraform**: server, network, firewall, object storage, DNS
- [ ] 🤖 **Hardened server**: key-only SSH, firewall, automatic updates, non-root user
- [ ] 🤖 **Deployment**: Docker images, Caddy (automatic HTTPS), deployed by CI on every merge to `main`
- [ ] 🤖 **Backups**: encrypted, daily, off-server, with an automated restore test
- [ ] 🤝 **Real email intake**: Cloudflare Email Routing + Worker to `/api/inbound/email`
- [ ] 🤖 **Outgoing email** (Brevo): address verification, password reset, alerts

## Phase 3 — Security and observability (the core of the CV)

- [ ] 🤝 **Threat model**: `docs/security.md` (assets, attackers, risks, countermeasures)
- [ ] 🤖 **Security headers** (CSP, HSTS…), rate limiting, audit log of sensitive actions
- [ ] 🤖 **Supply chain**: Dependabot, gitleaks, SBOM, minimal Docker image
- [ ] 🤝 **Pentest of our own app**: OWASP ZAP in CI, cross-restaurant access tests, malicious files
- [ ] 🤖 **Observability**: structured logs, metrics, Grafana dashboard, alerts (server, errors, job queue)

## Phase 4 — Value every week

- [ ] 🤖 **Weekly email**: price increases, spend per supplier
- [ ] 🤖 **5-minute onboarding**: account creation, intake address, sample invoice
- [ ] 🤖 **Recipe cards** for the 10 main dishes, suggested by AI and confirmed in one click
- [ ] 🤖 **Sales import** (CSV, then POS APIs)
- [ ] 🤖 **Full export** of data and documents (principle 1)

## Phase 5 — Selling

- [ ] 🤖 **Showcase README**: diagram, screenshots, demo link, key figures
- [ ] 🤝 **Landing page**: promise, demo, sign-up
- [ ] 🤝 **Legal documents**: legal notice, terms, privacy policy, GDPR data processing agreement
- [ ] 🧑 **Legal status**: micro-enterprise or student-entrepreneur status (PEPITE)
- [ ] 🧑 **Pilot** with 2 or 3 restaurants, feedback and testimonials
- [ ] 🤝 **Subscription price**, set from interviews and the pilot

## Later

Supplier comparison · margin simulation · suggested prices · AI assistant ·
anonymous cross-restaurant comparisons (see the scoping document).
