# 0010 — Modular monolith with satellite services per trust zone

**Status**: Accepted · **Date**: 2026-11-30 · Refines 0001

## Context

Decision 0001 chose a monolith. Two components do not fit it well from a security standpoint:

- the **PDF renderer** (poppler) parses attacker-controlled files: the most likely place for a
  remote code execution, yet it ran in the worker, next to the master key;
- the **AI extraction** needs a third-party API key and sends data to a provider: it should not
  share a process with tenant keys and the database.

## Decision

Split by **trust zone**, not by business domain:

- `sandbox` — `POST /render`: PDF in, PNG pages out. No secrets, no database, no egress,
  read-only root filesystem, capped concurrency, memory and pids.
- `extraction` — `POST /extract`: page images and file hash in, structured lines out. Holds only
  the AI key; never receives the original file. Its output stays untrusted (schema + guard in
  the worker).
- The core (app, worker, PostgreSQL, pg-boss) is unchanged: transactions, RLS and the queue keep
  working as before. The worker orchestrates and remains the only holder of tenant keys.

Services are plain `node:http` (no framework to patch), with body limits, 503 on overload and
generic errors. The worker image no longer contains poppler and refuses to start with
`DISARM=on` unless `SANDBOX_URL` is set.

## Alternatives considered

- **Full micro-services by domain** (identity, documents, pricing…): distributed transactions,
  one database per service, a broker, for a team of one and no load problem. Rejected for now.
- **Stay in-process with stronger OS limits** (seccomp, prlimit): useful, kept in development,
  but a compromised renderer would still share memory with the master key.

## Consequences

- One more network hop per invoice (~ms, negligible next to the model call).
- Inter-service traffic must be authenticated: Linkerd mTLS and authorization policies
  (sandbox and extraction accept calls from the worker identity only).
- Four images to build, scan and sign instead of two.
