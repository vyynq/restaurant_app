# Feuille de route

Objectif : un produit **en ligne, utilisé par de vrais restaurants**, et un projet qui démontre un
niveau d'ingénieur cloud et sécurité. Chaque phase se termine par quelque chose qui fonctionne.

Légende : 🧑 = Ilyas · 🤖 = Claude · 🤝 = ensemble

## Phase 1 — Un vrai produit utilisable (en cours)

- [x] 🤖 **Authentification** : inscription, connexion, sessions, rôles patron / chef, un restaurant par compte, routes protégées
- [ ] 🧑 Récupérer 10 à 20 vraies factures fournisseurs (et une carte) dans un ou deux restaurants
- [ ] 🤝 **Extracteur IA réel** : banc d'essai de 2 ou 3 modèles (précision, coût par facture), choix écrit en décision
- [ ] 🤖 **Validation des factures** : écran de correction des lignes, rapprochement avec les ingrédients, enregistrement des prix
- [ ] 🤖 **Alertes de prix** branchées : à chaque facture validée, détection des hausses et enregistrement de l'alerte

## Phase 2 — En ligne, et bien exploité

- [ ] 🧑 Créer les comptes : Oracle Cloud (ou Azure for Students), Cloudflare, nom de domaine
- [ ] 🤖 **Terraform** : serveur, réseau, pare-feu, stockage objet, DNS
- [ ] 🤖 **Serveur durci** : SSH par clé uniquement, pare-feu, mises à jour automatiques, utilisateur non root
- [ ] 🤖 **Déploiement** : images Docker, Caddy (HTTPS automatique), déploiement par la CI à chaque merge sur `main`
- [ ] 🤖 **Sauvegardes** chiffrées quotidiennes hors serveur, et un test automatique de restauration
- [ ] 🤝 **Réception e-mail réelle** : Cloudflare Email Routing + Worker vers `/api/inbound/email`
- [ ] 🤖 **Envoi d'e-mails** (Brevo) : vérification d'adresse, mot de passe oublié, alertes

## Phase 3 — Sécurité et observabilité (le cœur du CV)

- [ ] 🤝 **Modèle de menaces** : `docs/securite.md` (actifs, attaquants, risques, contre-mesures)
- [ ] 🤖 **En-têtes de sécurité** (CSP, HSTS…), limitation de débit, journal d'audit des actions sensibles
- [ ] 🤖 **Chaîne logicielle** : Dependabot, gitleaks, SBOM, image Docker minimale
- [ ] 🤝 **Pentest de notre app** : OWASP ZAP dans la CI, tests d'accès entre restaurants, fichiers piégés
- [ ] 🤖 **Observabilité** : logs structurés, métriques, tableau de bord Grafana, alertes (serveur, erreurs, file de jobs)

## Phase 4 — De la valeur chaque semaine

- [ ] 🤖 **E-mail hebdomadaire** : hausses de prix, dépenses par fournisseur
- [ ] 🤖 **Prise en main en 5 minutes** : création du compte, adresse de réception, facture d'exemple
- [ ] 🤖 **Fiches techniques** des 10 plats principaux, suggérées par l'IA et validées en un clic
- [ ] 🤖 **Import des ventes** (CSV, puis API de caisse)
- [ ] 🤖 **Export complet** des données et des documents (principe 1)

## Phase 5 — Vendre

- [ ] 🤖 **README vitrine** : schéma, captures, lien de démo, chiffres clés
- [ ] 🤝 **Page d'accueil** : promesse, démo, inscription
- [ ] 🤝 **Documents légaux** : mentions légales, CGU, confidentialité, contrat de traitement RGPD
- [ ] 🧑 **Statut** : micro-entreprise ou statut étudiant-entrepreneur (PEPITE)
- [ ] 🧑 **Pilote** avec 2 ou 3 restaurants, retours et témoignages
- [ ] 🤝 **Prix** de l'abonnement, fixé à partir des entretiens et du pilote

## Ensuite

Comparateur de fournisseurs · simulation de marge · prix conseillés · assistant IA ·
comparaisons anonymes entre restaurants (voir le doc de cadrage).
