# Architecture decisions

One file per structural decision: context, options, decision, consequences. A decision is
never rewritten; if it changes, a new decision supersedes it and says so.

| # | Decision | Status |
|---|---|---|
| [0001](0001-typescript-monolith-postgres.md) | Modular TypeScript monolith, PostgreSQL for everything | Accepted |
| [0002](0002-multi-tenant-isolation-rls.md) | Multi-tenant isolation with Row-Level Security | Accepted |
| [0003](0003-ai-reads-code-computes.md) | AI reads, code computes; swappable AI provider | Accepted |
| [0004](0004-immutable-documents.md) | Vault of immutable, content-addressed documents | Accepted |
| [0005](0005-invoice-intake.md) | Invoices: email first, certified platforms next | Accepted |
| [0006](0006-freemium-business-model.md) | Freemium model, neutrality towards suppliers | Accepted |
| [0007](0007-pwa-france-closed-source.md) | PWA, France first, closed source | Accepted |
| [0008](0008-envelope-encryption-crypto-shredding.md) | Per-restaurant envelope encryption and crypto-shredding | Accepted |
| [0009](0009-detection-honeytokens.md) | Append-only security log, detection rules, honeytokens, purple team in CI | Accepted |
| [0010](0010-satellite-services.md) | Modular monolith with satellite services per trust zone | Accepted |
| [0011](0011-kubernetes-platform.md) | Kubernetes platform: zero trust, signed images, GitOps, secrets store | Accepted |
