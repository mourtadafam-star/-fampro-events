# DOC-01 — Calcul et versions de devis (lot initial)

`src/domain/quotes.mjs` fournit un contrat métier local et testable, sans
dépendance externe. Il réutilise la représentation exacte des quantités de
STOCK-01. Le code existant n'est pas chargé, modifié ou remplacé par ce module.

## Règles de calcul proposées

- Devise XOF : entrées entières non négatives sous forme de chaînes ou d'entiers
  JavaScript sûrs, calcul en BigInt, résultats financiers sous forme de chaînes.
  Valeurs absolues plafonnées à 999 999 999 999 999 XOF dans ce contrat.
- Lignes indépendantes : matériel, décoration, montage, transport ou autre
  prestation. Quantité entière en unité, centième en m² et quantité 1 pour un
  forfait. Calcul exact puis arrondi au franc le plus proche par ligne
  (demi-franc vers le haut). Remise globale explicite, jamais au-delà du total.
- Prix, coût complet prévisionnel et marge sur vente avant taxes distincts.
  Prix minimum pour une marge m : plafond(coût / (1 - m)).
  Le contrôle du seuil utilise une comparaison entière exacte ; le ratio
  d'affichage (points de base, tronqué vers zéro) ne décide pas du respect du seuil.
- La cible doit être fournie par une politique validée côté serveur dans
  l'application intégrée, et jamais librement contournable côté client.
  Le contrat local refuse l'émission si la marge est insuffisante. L'approbation
  exceptionnelle de la direction reste à implémenter côté serveur.
- Toutes les valeurs calculées sont **hors taxes**. taxMode=not_configured : les
  règles de fiscalité, numérotation légale, arrondis comptables et documents
  réels nécessitent une validation métier. Aucun calcul de TVA présumé.

Exemple : coût 180 000 FCFA, cible 25 % : prix minimum 240 000 FCFA.
Prix de départ 300 000 : remise maximale arithmétique 60 000 pour cette cible
(avant autres conditions de prix). Une remise de 60 001 est refusée à l'émission.

## Versions et émission

```js
import {
  createQuoteDraft, issueQuote, acceptQuote, createQuoteRevision, customerQuote,
} from '../src/domain/quotes.mjs';

const draft = createQuoteDraft({
  quoteId:'D-demo', versionId:'V-demo-1', customerRef:'C-demo',
  lines:[{
    id:'L1', label:'Location et montage', unit:'forfait', quantity:'1',
    unitPriceXof:'300000', unitCostXof:'180000',
  }],
  targetMarginBps:2500, discountXof:'60000',
});
const issued = issueQuote(draft,{issuedAtMs:100,validUntilMs:200});
const publicDocument = customerQuote(issued);
const accepted = acceptQuote(issued,{versionId:'V-demo-1',acceptedAtMs:150,acceptanceRef:'P-demo'});
const revision = createQuoteRevision(accepted,{versionId:'V-demo-2',discountXof:'50000'});
```

Les snapshots sont copiés et gelés; la modification d'un prix catalogue ou
d'une version ultérieure ne réécrit pas la version émise. Validité
[émission, expiration), acceptation de la version exacte avec une référence
de preuve. Une révision conserve les identifiants du devis et du client,
avec une nouvelle version pointant vers la précédente. La projection client
n'expose ni coûts internes ni objectif de marge. Note : Object.freeze protège
uniquement les objets de ce processus; ce n'est ni une signature ni une
garantie d'intégrité de la base.

## Vérification

`node tests/run-local.mjs` exécute les suites historiques, STOCK-01 et DOC-01.

## Gate avant intégration réelle

- Obtenir une instance de test isolée et mapper le schéma existant de
  réservations, factures, paiements et documents. Pas de réécriture des factures
  existantes. Ne pas présumer le format fiscal des factures ou avoirs.
- Versions, état courant, échéance, signature, identité/permissions et seuils
  revalidés côté serveur. RLS et droits d'accès sur devis, lignes, stockage
  privé et projections; les coûts ne doivent pas être récupérables par un client.
- Verrouiller le devis et ses versions, garantir le numéro de version unique,
  refuser les révisions obsolètes et les acceptations dépassées, veiller à
  l'idempotence des requêtes et figer les données de catalogue.
- Générer le PDF depuis le snapshot archivé après validation; tests sur
  concurrence et accès client A/B; conservation des documents historiques.
- L'acceptation d'un devis ne confirme ni stock, ni paiement, ni réservation.
  La future transaction de confirmation devra vérifier les allocations et
  conditions commerciales séparément.
- Le modèle n'implémente ni facturation légale ni émission de document réel;
  aucune interface ou base externe n'est encore raccordée.
