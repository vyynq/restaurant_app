# 0008 — Per-restaurant envelope encryption and crypto-shredding

**Date**: 2026-11-30 · **Status**: accepted

## Context
Documents hold third parties' personal data (names, addresses, bank details on invoices).
Deleting a restaurant must really erase them (principle 1, GDPR right to erasure), but copies
survive in backups and in object storage for weeks. Server-side encryption of the bucket does not
help: the provider holds one key for everything.

## Options
- Delete rows and objects, and wait for backup rotation: copies remain readable meanwhile.
- One key for the whole app: protects against a stolen bucket, not against retention.
- **One data key per restaurant, wrapped by a master key** (envelope encryption): destroying
  one small key erases a whole restaurant everywhere.

## Decision
- Each restaurant gets a random 256-bit data key (DEK), stored only wrapped by the master key
  (KEK) in `tenant_keys`, protected by RLS. The KEK never enters the database: it comes from
  `MASTER_KEY` today, and will move to HashiCorp Vault Transit or a cloud KMS behind the same
  `KeyEncryptionKey` interface.
- Documents are encrypted with AES-256-GCM before reaching storage. The associated data binds
  each ciphertext to its restaurant and fingerprint: a blob moved to another tenant fails.
- Deleting a restaurant deletes its key (cascade), then its objects best-effort.
- Unwrapped keys are cached for 5 minutes per process.

## Scope (stated honestly)
- **Covered**: every document stored after migration 0004, in the bucket and in bucket backups.
- **Not covered yet**: rows in PostgreSQL (prices, extracted lines) are deleted normally and
  disappear from database backups when those rotate. Field-level encryption of sensitive columns
  would extend crypto-shredding to them; it is deferred because it prevents SQL aggregation.
- Documents ingested before migration 0004 stay unencrypted until re-encrypted.

## Consequences
- Losing the master key makes every document unreadable: it must be backed up separately from
  the data, and rotation (re-wrapping every DEK, `kek_id`) must be scripted before production.
- A stolen bucket or bucket backup yields only ciphertext.
