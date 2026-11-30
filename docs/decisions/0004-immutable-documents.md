# 0004 — Vault of immutable, content-addressed documents

**Date**: 2026-11-30 · **Status**: accepted

## Context
The app becomes the place where the restaurant keeps its documents (invoices, delivery notes,
contracts, menus, end-of-day POS reports). Every number shown must be traceable to its source.

## Decision
- Every incoming document is stored as is, unmodified, in object storage.
- Its key is derived from its SHA-256 fingerprint: `restaurants/<id>/<sha256>`. The same file
  received twice (by email, then by upload) is stored and processed only once.
- Extracted data lives in PostgreSQL and points to the source document.
- Storage sits behind an interface (`ObjectStore`): local folder in development,
  R2/Scaleway/OCI in production. *(Update, 2026-11-30: MinIO, initially planned for local
  development, no longer publishes public Docker images.)*

## Consequences
- Full traceability from a number to its document.
- Deleting a document must also delete the object (principle 1), after checking that no other
  row references it.
