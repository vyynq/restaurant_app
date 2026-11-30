# 0005 — Invoices: email first, certified platforms next

**Date**: 2026-11-30 · **Status**: accepted

## Context
Since 1 September 2026, every French company must be able to receive e-invoices through a
certified platform ("plateforme agréée"); SMEs will issue them from September 2027. Becoming a
certified platform requires a registration and heavy compliance work.

## Decision
1. **Now**: each restaurant gets a dedicated address (`<token>@<intake domain>`). An email
   relay (e.g. Cloudflare Email Routing + Worker) posts attachments to `/api/inbound/email`,
   authenticated with an HMAC signature.
2. **Next**: connectors to the APIs of the certified platforms our customers use, to fetch
   already-structured invoices (no AI extraction needed).
3. **No** application for certified-platform status until the product has found its market.

## Consequences
- Effort for the restaurant owner: give an email address to suppliers, once.
- The address token is a secret: long, random and revocable.
