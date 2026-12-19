# FIN-02B — Dépenses et règlements

## État
Schéma SQL candidat, **non appliqué** ; délibérément hors migrations automatiques.
La seule branche Supabase recensée est main, status MIGRATIONS_FAILED. Métadonnées
publiques vérifiées en lecture seule : reservations.id UUID, paiements et
staff_accounts (auth_user_id UUID, role text, active boolean) existants.
Aucune donnée métier lue et aucune modification de production.

Le moteur JS local prend en charge dépenses directes et frais généraux, catégories,
fournisseur en texte, référence de justificatif, règlement partiel, solde fournisseur,
décaissements par période, idempotence et plafonnement. Une référence texte n'est
pas un fichier téléversé ; le stockage privé des justificatifs est un lot suivant.
Les frais généraux sont indépendants des réservations.

## Décisions à valider
- Les dépenses du lot représentent des charges constatées (pas les budgets).
- Droits limités au propriétaire administrateur actif et MFA AAL2 obligatoire.
  Aucun droit employé ; pas de workflow d'approbation distinct dans ce lot.
- Les dépenses sont append-only : aucun changement ou suppression. Les corrections,
  avoirs fournisseurs et annulations nécessitent un futur journal de contre-écritures.
- Le FK restrict sur reservations protège les dépenses contre la suppression
  d'une réservation reliée. Vérifier le parcours suppression avant activation.
- Aucun débit réel de Wave, Orange Money ou banque ; simple journal de règlement.
- Solde restant des dépenses de la période = solde à la date du snapshot, pas
  solde historique à la fin de la période. Pas de fiscalité présumée.
- Maximum 1000 dépenses / règlements : l'API refuse un résultat tronqué.

## Préproduction et recette bloquante
1. Créer un projet TEST isolé (ne pas copier de données personnelles en clair),
   restaurer les schémas nécessaires et résoudre l'historique des migrations.
2. Vérifier que fampro_finance_v1 n'est pas exposé dans PostgREST. Vérifier les
   rôles et droits hérités, propriétaires des fonctions, politiques RLS et
   l'absence de droits direct DML. Exécuter le SQL dans TEST, pas main.
3. Tester comme anon, client, employé, admin désactivé, admin AAL1 : toutes les
   RPC doivent être refusées, lecture directe impossible. Admin actif AAL2 seul
   autorisé. Tester un ID d'événement inexistant et le FK de suppression.
4. Dépense 125 000, règlement 25 000, solde 100 000 ; double clic/rejeu strictement
   identique ne doit pas multiplier le paiement. Rejeu divergent, paiement
   supérieur, montant décimal/negatif, date antérieure et doublon inter-dépense :
   refus. Deux transactions concurrentes de 100 000 sur 125 000 : une seule réussit.
   Comparer l'état final et les acteurs enregistrés.
5. Vérifier snapshot atomique, absence de troncature silencieuse, accès API et
   types date/XOF. Lancer les advisors Supabase et tests navigateur (mobile).
6. Après validation, générer une migration officielle via CLI Supabase, prévoir
   sauvegarde et rollback, demander explicitement autorisation de production.
   Ne pas supprimer les journaux en cas de rollback : désactiver les façades et
   préserver les tables pour réconciliation.

Références : documentation Supabase Row Level Security, Database Functions,
MFA, sécurité Data API. Le script n'a pas exécuté de test SQL (Postgres/Supabase
CLI ne sont pas installés et aucun projet TEST n'a été identifié).

## Interface candidate
`admin-expenses.js` est une carte pour Rapports : création, règlement, consultation,
lecture des références de justificatifs et charges générales. Le fichier est
volontairement **non référencé par index.html**. Le code appelle uniquement les
façades financières prévues ; il vérifie MFA, n'affiche pas de données partielles,
et conserve une clé d'idempotence en mémoire lors d'une réponse incertaine.
Après fermeture/actualisation de la page, cette clé en mémoire n'est pas conservée :
une réconciliation du journal avant une nouvelle opération est indispensable.
Les refus explicites de validation, de droit et de contrainte connus libèrent la clé ;
les timeouts et conflits de clé la conservent. Cette distinction doit être testée
avec les erreurs réellement renvoyées par PostgREST.

La recette TEST doit aussi couvrir session expirée, tentative de rejeu après timeout,
formulaire invalide, actualisation échouée, données malveillantes affichées comme texte,
sélection événement/charges fixes et écran étroit. Pas de validation navigateur réelle
dans cet environnement. L'interface n'est pas mise en production par ce commit.

## Vérifications du 19 décembre 2026
La recette PostgreSQL 17 sur données synthétiques GitHub Actions est réussie :
https://github.com/mourtadafam-star/-fampro-events/actions/runs/50547044178 .
Elle couvre la création, permissions, MFA simulé, rejeu et deux règlements
concurrents. Elle ne remplace pas un test Supabase Auth/PostgREST réel.
Le contrôle en lecture seule de production a confirmé le schéma cible absent,
les RPC nouvelles absentes, RLS reservations/staff_accounts activées, un compte
propriétaire actif et aucun facteur MFA vérifié. Branche Supabase refusée
(offre Pro nécessaire). Ne pas appliquer avant confirmation d'une sauvegarde
restaurable et activation MFA par le propriétaire.
L'option de configuration MFA dans Paramètres ne crée pas automatiquement de
facteur ; le propriétaire doit choisir la configuration, scanner le QR et
confirmer le code. Le portail client est inchangé.
La consolidation candidate distingue flux de caisse des journaux, charges fixes,
contribution directe par événement et dépenses constatées. Les écarts historiques
empêchent l'affichage d'un flux net fiable ; les remboursements et justificatifs
téléversés ne sont pas encore raccordés. Les sources legacy et dépenses sont lues
séparément, pas dans une clôture atomique.
