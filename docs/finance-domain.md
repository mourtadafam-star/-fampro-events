# FIN-01 — Socle financier de l'administration FAMpro Évents

## État et périmètre

Le module `src/domain/finance.mjs` est indépendant de l'interface et de Supabase.
Il fournit des calculs testables en mémoire, pas des écritures financières sécurisées,
ni un logiciel comptable certifié. Aucune page client, migration, donnée de production
ou intégration de paiement n'est modifiée. Les types de paiement identifient les
règlements saisis ; ils ne déclenchent aucun transfert Wave ou Orange Money.

L'existant comporte déjà `reservations.montant_total`, `montant_paye`, `paiements`,
des rapports, une RPC `admin_record_payment` et les permissions employés
`paiements` / `rapports`. Le code historique et les migrations ont été lus, pas
l'état des tables réelles. Il faut conserver cette RPC et ses garanties, vérifier
son déploiement effectif et supprimer les chemins de double écriture seulement
après validation sur une base de test.

## Contrats

- Tous les montants sont en XOF entiers (chaînes décimales aux frontières, BigInt
  en calcul, limite 15 chiffres). Les dates sont civiles ISO et non des timestamps.
- `paymentSummary(agreement, movements)` distingue montant facturé, encaissements
  bruts, remboursements, encaissements nets, solde commercial, avoir et créance
  recouvrable. Le montant facturé est fourni, pas créé par le paiement.
- `appendPayment(agreement, movements, command)` ajoute un reçu ou remboursement
  à un journal immuable local, protège contre le rejeu, le dépassement et le
  remboursement cumulé excessif. Un remboursement référence un reçu et exige
  un motif ; une annulation ou un litige bloque un nouveau reçu. Le solde
  litigieux ou annulé n'est pas déclaré recouvrable sans décision métier.
- `reconcileLegacy(legacyPaidXof, agreement, movements)` signale un écart
  historique, sans déduire automatiquement l'origine ni le corriger.
- `eventFinance(agreement, movements, expenses)` agrège dépenses budgétées,
  constatées, réglées et restant dues, variance budgétaire, contribution directe
  et flux net de trésorerie. Les dépenses annulées sont exclues ; un coût n'est
  constaté que dans l'état posted. Catégories libres validées textuellement
  dans ce socle ; un référentiel contrôlé sera nécessaire côté serveur.

Exemple : montant facturé 400 000, reçu 100 000, coût direct constaté 125 000,
réglé 100 000. Contribution intermédiaire 275 000, trésorerie nette 0, créance
300 000 et dette dépense 25 000. La contribution n'est ni un résultat net ni
un chiffre d'affaires fiscal reconnu.

## FIN-02 — intégration à préparer (non exécutée)

1. Inventorier tables, RPC, contraintes, RLS et doublons sur base TEST isolée ;
   comparer les agrégats historiques sans corriger silencieusement. Vérifier
   la capacité de sauvegarde/restauration avant migration. Aucun backfill
   financier sans rapport de rapprochement approuvé.
2. Modèles proposés : catégories de charges, dépenses (réservation facultative
   pour frais généraux, montant prévu/constaté, statut, fournisseur, justificatif
   privé), événements d'approbation, mouvements de règlement des dépenses,
   remboursements clients rattachés au reçu existant, échéanciers et événements
   de rapprochement. Éviter de recréer la table paiements ; utiliser l'identité
   de réservation existante. Les champs monétaires seront entiers exacts,
   comptes d'audit créés côté serveur, clés étrangères et uniques.
3. RPC atomiques avec verrou sur facture/réservation et dépense, clés idempotentes
   uniques avec comparaison de payload et acteur ; vérifier les droits et
   l'état au moment de l'écriture. Un journal des mouvements non destructif
   et des contre-écritures remplace l'effacement. Actualiser le solde dans la
   même transaction ou le dériver du journal. Ne pas faire confiance au navigateur.
4. Permissions proposées : lecture finances, encaissement, demande de dépense,
   approbation indépendante, règlement et remboursement, exports et rapprochement.
   Admin supervise, personnel autorisé seulement selon droit dédié ; RLS et RPC
   refusent les autres comptes et toute lecture de données de coût côté client.
   Justificatifs dans un bucket privé, URLs temporaires et taille/type contrôlés.
5. Écrans uniquement dans l'application administrateur : Finances (résumé,
   filtres dates/événement, réalisé vs prévu), Dépenses (catégorie, justificatif,
   demande/validation/règlement), Paiements (historique, acomptes, soldes,
   remboursement avec confirmation et motif), Rapprochement (écarts et résolution
   auditée). Afficher l'état chargé/erreur et les confirmations réelles du serveur.
6. Tests DB transactionnels : deux encaissements concurrents, rejeu après
   timeout, remboursement concurrent, RLS anonyme/client/employé/admin,
   justificatif non autorisé, reprise de migration, totaux legacy réconciliés.
   Tests navigateur administrateur mobile et desktop, aucune régression du portail.
   Déploiement sur préproduction puis validation explicite avant fusion/production.

## FIN-03 — à spécifier séparément

Charges fixes et répartition, coûts multi-événements, investissement matériel et
amortissement économique, échéanciers de crédit (principal distinct des intérêts),
fournisseurs, rapprochement par caisse et moyen de paiement, rapports période et
exports. Aucune règle fiscale ni durée d'amortissement n'est imposée par ce lot.
Le calcul du résultat réel exige notamment la validation des règles de reconnaissance
du revenu ; l'état posted actuel désigne seulement une dépense constatée.

## Vérification

`node tests/run-local.mjs` : 25 cas finance, 37 cas stock/devis et les trois
suites historiques. Les tests sont locaux, sans identifiants, sans connexion DB,
sans test navigateur ni garantie de sécurité/concurrence serveur.
