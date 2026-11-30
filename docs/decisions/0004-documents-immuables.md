# 0004 — Coffre-fort de documents immuables, adressés par leur contenu

**Date** : 2026-11-30 · **Statut** : acceptée

## Contexte
L'application devient le lieu où le restaurant range ses documents (factures, bons de livraison,
contrats, cartes, tickets Z). Chaque chiffre affiché doit pouvoir être relié à sa source.

## Décision
- Tout document entrant est stocké tel quel, sans modification, dans le stockage objet.
- Sa clé est dérivée de son empreinte SHA-256 : `restaurants/<id>/<sha256>`. Le même fichier
  reçu deux fois (par e-mail puis par upload) n'est stocké et traité qu'une fois.
- Les données extraites sont dans PostgreSQL et pointent vers le document source.
- Le stockage est derrière une interface (`ObjectStore`) : dossier local en développement, R2/Scaleway/OCI en production.
  *(Mise à jour du 30/11 : MinIO, prévu au départ en local, ne publie plus d'images Docker publiques.)*

## Conséquences
- Traçabilité complète d'un chiffre jusqu'à sa pièce.
- La suppression d'un document doit aussi supprimer l'objet (principe 1), en vérifiant qu'aucune
  autre ligne ne le référence.
