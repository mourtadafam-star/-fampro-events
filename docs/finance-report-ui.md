# FIN-02A — Bilan financier de l'administration (lecture seule)

Dans l'écran **Rapports**, la carte Gestion financière présente quatre indicateurs :
montants contractuels des réservations actives (par date d'événement), montants payés
historiques, reste par réservation et encaissements du journal (par date de paiement).
Les paiements sont regroupés par mode. Les écarts entre le journal et le solde
dénormalisé, doublons, statuts inconnus et dates manquantes font l'objet d'un
contrôle explicite. Aucune anomalie n'est corrigée automatiquement.

- Session vérifiée auprès de Supabase, compte propriétaire actif et rôle admin,
  contrôle MFA existant, exclusion de l'aperçu employé. RLS existante reste
  l'autorité ; l'écran ne change aucune politique.
- Les deux requêtes ne forment pas un snapshot atomique. Si un résultat est
  tronqué (> 1000 lignes ou limite API inférieure), aucun total n'est affiché.
  Pagination transactionnelle / RPC agrégée à prévoir pour la suite.
- Les montants sont des entiers XOF ; les valeurs incohérentes bloquent le bilan.
  Les dates sont inclusives ; les valeurs sans date sont comptées à part.
- Aucun coût, remboursement ni résultat net réel n'est supposé. Les dépenses
  seront branchées après création et test des tables et RPC dédiées.
- Aucun transfert réel de paiement, aucune mutation, aucun cache de données
  financières dans le navigateur. Le JavaScript de l'écran peut être public,
  les données ne le sont pas.
- Aucun changement du portail client ni de la base Supabase.

Vérification : `node tests/run-local.mjs` (72 cas métier, trois suites historiques).
Le scénario navigateur isolé `node tests/finance-ui.browser.cjs` est fourni,
mais non validé dans l'environnement actuel : le lanceur Chromium est présent,
son binaire est absent. À exécuter avec Playwright et Chromium opérationnels
avant de considérer validée l'interface réelle. Les tests avec un compte admin
de préproduction et la base Supabase restent nécessaires.
