# 0009 — Append-only security log, detection rules, honeytokens

**Status**: Accepted · **Date**: 2026-11-30

## Context

Every earlier decision is about prevention (RLS, encryption, sandbox, guard). None tells us when
someone is trying. For a small SaaS without a SOC, the questions are: what to record, where, so
that a compromised app cannot hide it, and how to know the detection actually works.

## Decision

1. **Events in PostgreSQL, append-only.** `security_events` accepts `INSERT` from `app_user` and
   nothing else. Detection runs with a separate role, `security_detector`, which reads events and
   writes `security_alerts`. Events are also printed as JSON lines for a future log pipeline.
2. **Rules in SQL**, one query per rule, each mapped to a MITRE ATT&CK technique, deduplicated by
   `(rule, subject, time bucket)`. Run every minute by the worker (pg-boss cron), or on demand
   with `npm run detect`.
3. **Honeytokens** rather than more thresholds: decoy accounts, a decoy document id disclosed in
   `robots.txt`, decoy paths. Zero false positives by construction.
4. **Detection is tested like code**: a purple-team script attacks the running app over HTTP and
   fails CI if any expected rule stays silent. Integration tests pin thresholds (9 failures: no
   alert, 10: alert) and the append-only grants.

## Alternatives considered

- **SIEM first (Wazuh, Elastic)**: right target once deployed, too heavy for a free-tier VM now.
  JSON lines on stdout keep that door open.
- **Logging in the application tables**: an attacker with the app's credentials could delete rows.
- **Per-IP thresholds only**: blind to attacks spread across addresses; R1 groups by account.

## Consequences

- A compromised app can still write *fake* events (noise) but cannot remove real ones.
- `X-Forwarded-For` is trusted for the client address: the reverse proxy must overwrite it
  (deployment phase). The purple team relies on that gap to emulate many attackers locally.
- Events have no retention policy yet: to be defined with the deployment (GDPR: IPs are
  personal data; 6–12 months is the usual range for security logs).
