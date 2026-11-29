# 0003 — L'IA lit, le code calcule ; fournisseur d'IA interchangeable

**Date** : 2026-11-30 · **Statut** : acceptée

## Contexte
Les modèles d'IA lisent très bien les documents mais peuvent se tromper dans un calcul ou
inventer un chiffre. Les prix et la qualité des modèles évoluent tous les trimestres.

## Décision
- L'IA sert à **extraire** (documents → données structurées validées par un schéma zod), à
  **rapprocher** (libellés de produits) et à **expliquer**. Tout montant affiché sort d'une
  fonction déterministe et testée de `src/domain`.
- Chaque usage de l'IA passe par une interface (`InvoiceExtractor`, …) ; le fournisseur est
  choisi par un banc d'essai sur de vraies factures (précision, coût par facture), et non a priori.
- Les données des clients ne partent jamais vers une offre gratuite qui les réutilise pour
  l'entraînement.
- Cache par empreinte : un même document n'est jamais envoyé deux fois à un modèle.

## Conséquences
Changer de fournisseur d'IA = écrire une implémentation de l'interface et relancer le banc d'essai.
