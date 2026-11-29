# 0001 — Monolithe modulaire TypeScript, PostgreSQL pour tout

**Date** : 2026-11-30 · **Statut** : acceptée

## Contexte
Une à deux personnes développent le produit ; le coût d'hébergement doit rester minimal ;
l'équipe veut apprendre l'exploitation (sécurité, sauvegardes, supervision).

## Options
- Microservices + Redis + base managée : souple mais coûteux à exploiter.
- Serverless (Vercel + base managée) : simple au début, facture qui grimpe avec l'usage.
- **Monolithe modulaire** (Next.js + worker issus du même code) **et PostgreSQL seul** (données,
  file de jobs pg-boss, recherche plein texte, plus tard pgvector).

## Décision
Monolithe modulaire en TypeScript ; PostgreSQL est le seul service de données.
Découpage du code par domaine (`src/domain`, `src/server/...`) pour pouvoir extraire un service
plus tard si un besoin mesuré l'exige.

## Conséquences
- Un seul langage, un seul déploiement, un seul service à sauvegarder.
- La file de jobs partage la base : à surveiller au-delà de quelques centaines de milliers de jobs
  par jour (ce n'est pas un problème avant longtemps).
