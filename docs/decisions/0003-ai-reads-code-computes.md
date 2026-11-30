# 0003 — AI reads, code computes; swappable AI provider

**Date**: 2026-11-30 · **Status**: accepted

## Context
AI models read documents very well but can get a calculation wrong or invent a number.
Model prices and quality change every quarter.

## Decision
- AI is used to **extract** (documents → structured data validated by a zod schema), to
  **match** (product labels) and to **explain**. Every amount shown comes from a
  deterministic, tested function in `src/domain`.
- Every AI use goes through an interface (`InvoiceExtractor`, …); the provider is chosen by a
  benchmark on real invoices (accuracy, cost per invoice), not up front.
- Customer data is never sent to a free tier that reuses it for training.
- Fingerprint cache: the same document is never sent to a model twice.

## Consequences
Switching AI provider = writing an implementation of the interface and re-running the benchmark.
