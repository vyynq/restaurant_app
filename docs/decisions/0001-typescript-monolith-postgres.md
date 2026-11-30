# 0001 — Modular TypeScript monolith, PostgreSQL for everything

**Date**: 2026-11-30 · **Status**: accepted

## Context
One or two people build the product; hosting costs must stay minimal; the team wants to
learn operations (security, backups, monitoring).

## Options
- Microservices + Redis + managed database: flexible but expensive to operate.
- Serverless (Vercel + managed database): simple at first, the bill grows with usage.
- **Modular monolith** (Next.js + a worker from the same codebase) **and PostgreSQL only**
  (data, pg-boss job queue, full-text search, later pgvector).

## Decision
A modular TypeScript monolith; PostgreSQL is the only data service.
Code is split by domain (`src/domain`, `src/server/...`) so that a service can be extracted
later if a measured need requires it.

## Consequences
- One language, one deployment, one service to back up.
- The job queue shares the database: to watch beyond a few hundred thousand jobs per day
  (not a concern for a long time).
