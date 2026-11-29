# Principes du produit

Ces règles l'emportent sur une fonctionnalité qui les contredirait. Les changer demande une
décision écrite dans `docs/decisions/`.

1. **Les données appartiennent au restaurateur.** Il peut exporter à tout moment tous ses
   documents et toutes ses données dans des formats ouverts (ZIP, CSV). Une suppression est réelle,
   sauvegardes comprises après leur délai de rotation.
2. **Zéro saisie par défaut.** Chaque fonctionnalité marche sans saisie manuelle ; le restaurateur
   corrige, il ne remplit pas. Une fonctionnalité qui exige une saisie doit le justifier.
3. **Des conseils transparents.** Tout conseil cite ses sources (documents, périodes, chiffres) et
   distingue l'estimé du vérifié. Pas de recommandation sans chiffre traçable.
4. **L'IA lit et explique, le code calcule.** Aucun montant, aucune marge, aucun prix conseillé
   n'est produit par un modèle : ils sortent de fonctions déterministes et testées.
5. **Pas de données personnelles sur les clients du restaurant.** Uniquement des agrégats
   (ventes par plat, ticket moyen).
6. **On ne vend jamais les données.** Les statistiques entre restaurants sont anonymisées
   (au moins 5 restaurants par agrégat), sur consentement explicite, et profitent aux restaurateurs.
7. **Neutralité vis-à-vis des fournisseurs.** Aucune rémunération de fournisseur ne peut
   influencer un classement, une comparaison ou un conseil.
8. **Sobriété.** Le moins de services possible, hébergés en Europe, portables d'un fournisseur à
   l'autre.
