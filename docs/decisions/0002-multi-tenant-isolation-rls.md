# 0002 — Multi-tenant isolation with Row-Level Security

**Date**: 2026-11-30 · **Status**: accepted

## Context
A data leak between restaurants (purchase prices, margins) would destroy trust in the product.

## Options
- One database per restaurant: strong isolation, heavy operations.
- A `WHERE restaurant_id = ?` filter in code: one omission is enough to leak.
- **Shared database + PostgreSQL RLS**: isolation is enforced by the database.

## Decision
Every business table carries `restaurant_id` with an RLS policy for reads and writes.
The app connects as `app_user` (`NOBYPASSRLS`, not the owner) and goes through `withTenant()`,
which sets the tenant locally to the transaction.

## Consequences
- Without a tenant, a query sees nothing; integration tests check it.
- Cross-restaurant statistics (anonymous comparisons) will go through a separate process with
  a dedicated role that only writes aggregates.
