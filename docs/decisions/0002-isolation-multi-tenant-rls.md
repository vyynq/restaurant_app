# 0002 — Isolation multi-tenant par Row-Level Security

**Date** : 2026-11-30 · **Statut** : acceptée

## Contexte
Une fuite de données entre restaurants (prix d'achat, marges) tuerait la confiance dans le produit.

## Options
- Une base par restaurant : isolation forte, exploitation lourde.
- Filtre `WHERE restaurant_id = ?` dans le code : un oubli suffit à fuiter.
- **Base partagée + RLS PostgreSQL** : l'isolation est appliquée par la base.

## Décision
Chaque table métier porte `restaurant_id` avec une politique RLS en lecture et en écriture.
L'application se connecte avec `app_user` (`NOBYPASSRLS`, non propriétaire) et passe par
`withTenant()`, qui pose le tenant localement à la transaction.

## Conséquences
- Sans tenant, une requête ne voit rien ; les tests d'intégration le vérifient.
- Les statistiques entre restaurants (comparaisons anonymes) passeront par un traitement séparé,
  avec un rôle dédié, qui n'écrit que des agrégats.
