# 0005 — Factures : e-mail d'abord, plateformes agréées ensuite

**Date** : 2026-11-30 · **Statut** : acceptée

## Contexte
Depuis le 1er septembre 2026, toute entreprise doit pouvoir recevoir des factures électroniques
via une plateforme agréée ; les PME émettront à partir de septembre 2027. Devenir soi-même
plateforme agréée demande une immatriculation et une conformité lourdes.

## Décision
1. **Maintenant** : chaque restaurant reçoit une adresse dédiée (`<jeton>@<domaine de réception>`).
   Un relais e-mail (par exemple Cloudflare Email Routing + Worker) poste les pièces jointes sur
   `/api/inbound/email`, authentifié par signature HMAC.
2. **Ensuite** : connecteurs vers les API des plateformes agréées choisies par nos clients, pour
   récupérer des factures déjà structurées (sans extraction par IA).
3. **Pas** de candidature au statut de plateforme agréée tant que le produit n'a pas trouvé son marché.

## Conséquences
- Effort du restaurateur : donner une adresse e-mail à ses fournisseurs, une seule fois.
- Le jeton de l'adresse est un secret : il est long, aléatoire et révocable.
