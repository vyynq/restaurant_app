# Detection rules

Source of truth: `src/server/security/detection.ts`. Every rule is exercised by
`npm run purple-team` (CI) and the thresholds by `tests/detection.test.ts`.

| Rule | Severity | ATT&CK | Fires when (sliding window) | Triage |
|---|---|---|---|---|
| R1-brute-force | high | T1110.001 | ≥ 10 failed sign-ins on **one account**, any number of addresses (10 min) | Many addresses = botnet or proxy pool. Contact the owner, force a password reset, consider MFA |
| R2-credential-stuffing | high | T1110.004 | ≥ 5 **different accounts** failing from one address (10 min) | Leaked password list. Check for any *success* from the same address afterwards |
| R3-honeytoken | critical | T1078 / T1083 | Any contact with a decoy account or the decoy document | No legitimate user can do this. For the document: the user id in the evidence is an insider or a stolen session — revoke sessions |
| R4-idor-enumeration | high | T1087 / CWE-639 | One user requests ≥ 5 unknown document ids (10 min) | Probing for other tenants' data. RLS answered 404; verify with the tenant fuzzer that it still does |
| R5-scanner | medium | T1595.003 | One address hits ≥ 3 decoy paths (10 min) | Usually internet background noise. Escalate if the same address also appears in R1/R2 |
| R6-intake-abuse | high | T1190 | ≥ 5 forged webhook signatures or unknown inboxes from one address (10 min) | Someone found the endpoint without the HMAC secret. Rotate `INBOUND_EMAIL_SECRET` if signatures ever start to pass |
| R7-poisoned-documents | high | T1566.001 | ≥ 3 malware / weaponized PDFs / quarantined invoices for one restaurant (24 h) | Targeted campaign or a compromised supplier mailbox. Warn the restaurant, list the senders in the evidence |
| R8-throttled | medium | T1110 | ≥ 3 throttled auth requests from one address (10 min) | Automated tool that ignores 429s |

## Events recorded

| Type | Severity | Source |
|---|---|---|
| `auth.sign_in.success` / `.failure` | info / low | Better Auth hook (HTTP and server actions) |
| `auth.sign_up.success` / `.failure` | info | Better Auth hook |
| `auth.rate_limited` | medium | `/api/auth/*` route (the limiter answers before hooks) |
| `honeytoken.triggered` | critical | decoy account (sign-in/sign-up), decoy document (page and file) |
| `honeytoken.path_probe` | medium | `/api/honeypot`, via `src/proxy.ts` |
| `access.document_not_found` | low | document page and file route |
| `intake.signature_invalid` / `intake.unknown_inbox` | medium / low | email intake webhook |
| `intake.malware` / `intake.dangerous_pdf` | high | ingestion (ClamAV, PDF inspection) |
| `invoice.quarantined` / `invoice.flagged` | medium / low | extraction guard (worker) |
| `tenant.deleted` | info | restaurant deletion (crypto-shredding) |
