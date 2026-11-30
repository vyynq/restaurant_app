# Threat model

Living document: every security control in the code points to a threat ID below (`T1`…), and
every threat lists what mitigates it today and what is still open.
Last review: 2026-11-30.

## What we protect

| Asset | Why it matters |
|---|---|
| Purchase prices, margins, supplier list | Commercially sensitive: a competitor or a supplier could exploit them |
| Original documents (invoices, contracts) | Contain names, addresses, bank details of third parties |
| Accounts and sessions | Access to all of the above |
| Integrity of computed numbers | A wrong margin leads to a wrong business decision |
| Availability of intake | A restaurant that loses invoices loses trust |

## Who attacks

| Attacker | Capability | Goal |
|---|---|---|
| **Curious or malicious tenant** | Valid account in our app | Read another restaurant's data |
| **Malicious document sender** | Can email our intake address or get a document uploaded | Exploit the parser, poison the AI extraction, falsify prices |
| **External attacker** | Internet access to the app | Take over accounts, exploit web vulnerabilities |
| **Compromised dependency** | Code running inside our build or runtime | Exfiltrate secrets or data |
| **Insider / leaked backup** | Access to a database dump or the storage bucket | Read data outside the app |

## Entry points

1. Web app and API (`/api/*`, Server Actions)
2. Email intake webhook (`/api/inbound/email`)
3. Uploaded and emailed files, read by the worker and an AI model
4. The build pipeline (dependencies, CI, container images)
5. Backups and object storage

## Threats

| ID | Threat | Mitigations in place | Still open |
|---|---|---|---|
| **T1** | A tenant reads or modifies another restaurant's data | PostgreSQL RLS on every business table; app connects as `app_user` (`NOBYPASSRLS`); `withTenant()` sets the tenant per transaction; integration tests; **cross-tenant fuzzer in CI** (`npm run test:tenants`): every route from the build manifest, planted canaries, positive control, validated by mutation testing (RLS disabled → 5 leaks caught) | — |
| **T2** | Account takeover (brute force, credential stuffing) | scrypt hashing; 5 sign-in attempts / minute; generic error messages; `httpOnly` + `SameSite=Lax` cookies, `Secure` over HTTPS; **detection** per account (catches attacks spread over many addresses, which per-IP rate limiting misses) and per address (stuffing) — rules R1, R2, R8 | Email verification, MFA; the reverse proxy must overwrite `X-Forwarded-For`, otherwise the per-IP limit is bypassable (the purple-team exercise does exactly that) |
| **T3** | Session theft or fixation | Server-validated sessions, 30-day expiry; signed 5-minute cookie cache | Security headers (CSP, HSTS) |
| **T4** | Open redirect after sign-in | `safeNext()` only accepts internal paths; tested in a browser | — |
| **T5** | Forged or replayed intake webhook | HMAC-SHA256 signature, 5-minute replay window, constant-time comparison | Secret rotation procedure |
| **T6** | Malicious file exploits the parser (PDF, image, XML) | Type and size checks; ClamAV scan at intake (INSTREAM, infected files refused); static PDF inspection (scripts, launch actions, attachments, hex-obfuscated names) quarantines weaponized PDFs before any parser runs; **content disarm** in a separate **sandbox service** (no secrets, no egress, read-only filesystem, Falco rules on any unexpected process): PDFs rendered to images by poppler in a child process with no environment, a private temp dir, page limit, timeout and memory cap; models only see the images; original never executed in our origin (`Content-Security-Policy: sandbox`, `nosniff`) | Re-encode uploaded images |
| **T7** | **Indirect prompt injection** in a document falsifies extracted prices | Hardened extraction prompt (document = data); strict output schema; **guard** on the model's output assuming the model was fooled: instruction-like text, zero prices, out-of-range values, arithmetic, price history; quarantine status never used for prices; history built from trusted invoices only (history poisoning, found by the red team); **adversarial corpus** of 11 PDFs (white text, 1-pt font, off-page text, metadata) run in CI: 7/8 attacks caught, 0 false quarantine | Known gap: fake line with a consistent total (mitigated by human validation; OCR cross-check planned); live run against the real model |
| **T8** | Data readable from a leaked backup or bucket | Documents encrypted with AES-256-GCM using a per-restaurant key wrapped by a master key outside the database (decision 0008); deleting a restaurant destroys its key (crypto-shredding); tested against a leftover "backup" copy | Master key in Vault/KMS; KEK rotation script; field-level encryption of sensitive database columns |
| **T9** | Compromised dependency or build | Lockfile; Dependabot (npm, actions, Docker); `npm audit` gate (high+) in CI; actions pinned to commit SHAs; unused dependencies removed; distroless non-root images; Trivy scan (critical); SBOM and SLSA provenance attached to images; images signed keyless with cosign and verified in CI; **Kyverno refuses any unsigned or foreign image at admission** (tested with a deliberately unsigned image); every installer and chart pinned by SHA-256 | — |
| **T10** | Attack goes unnoticed | **Security event log** (sign-ins, throttling, forged webhooks, malware, weaponized PDFs, quarantines, unknown document ids, tenant deletion) written to stdout as JSON and to an **append-only** table the app cannot read, change or erase; **8 detection rules** mapped to MITRE ATT&CK, run every minute by the worker with a separate `security_detector` role, deduplicated alerts, optional chat webhook; **honeytokens**: decoy accounts, a decoy document advertised in `robots.txt`, decoy paths (`/admin`, `/.env`…); **purple-team exercise in CI**: 9 real attacks against the running app, the build fails if one goes undetected (decision 0009) | **Falco** runtime rules feed the same log (rule R9); OpenTelemetry traces per invoice | Ship logs off the server (Loki/Wazuh, deployment phase); response playbooks; alert on the detector itself going silent |
| **T11** | Secrets committed to the repo | `.env` git-ignored; startup configuration check; gitleaks on the full history in CI; in the cluster, secrets live in **OpenBao** (generated there, audited) and reach pods through External Secrets; Argo CD may not deploy Secrets from Git | — |
| **T13** | Lateral movement after one component is compromised | Trust zones (decision 0010); default-deny NetworkPolicies; Linkerd mTLS with identity-based authorization; one ServiceAccount and one Secret per component, no API tokens; tested with the network layer removed | Egress gateway with an allow-list for the AI provider |
| **T12** | Denial of service on intake or uploads | Body size limits; 20 files per upload; queue with retries | Per-tenant quotas, reverse-proxy limits |

## Out of scope (for now)

- Physical security of the hosting provider.
- A fully compromised server (root access): mitigated later by keeping secrets in a KMS
  and by encrypted, off-server backups.
