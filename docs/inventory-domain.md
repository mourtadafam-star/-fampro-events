# STOCK-01 — Contrat de disponibilité et de retour (premier lot)

Le module `src/domain/inventory.mjs` est une fonction de domaine pure, sans accès
au réseau, sans dépendance et sans modification du code chargé par l'application.
Il constitue un oracle de référence pour la future RPC transactionnelle et ses
tests. Le système actuel conserve son fonctionnement jusqu'à validation et
bascule contrôlée. Aucun schéma SQL ni comportement de production ne change.

## Contrat proposé

- Un calcul concerne **un seul SKU**. Le serveur prépare un instantané cohérent
  comprenant sa capacité et ses allocations, y compris blocages physiques.
- Le créneau inclut le départ/préparation, montage, événement, démontage, retour
  et délai de contrôle ; temps en millisecondes UTC entières. Les créneaux sont
  demi-ouverts : [début, fin). La conversion depuis les horaires métier est à
  faire avant l'appel.
- Les quantités sont transmises en chaînes décimales exactes : unité entière,
  m² jusqu'au centième. Les valeurs numériques JavaScript sont admises seulement
  si elles sont entières sûres. Les résultats sont des chaînes, pas des flottants.
  La précision est une proposition à confirmer avec le catalogue réel.
- Capacité de référence **avant** les engagements et blocages transmis.
  Ne pas soustraire deux fois un même article. La projection des actifs physiques
  et allocations doit être conçue et vérifiée au niveau SQL avant activation.
- Hold expiré, annulé ou retourné : non comptabilisé ; une sortie avec retour en
  retard bloque l'avenir jusqu'à résolution. Une quarantaine `blocked` exige
  une fin indéfinie (`endMs: null`) : pas de remise en service automatique.
  La libération de la quarantaine nécessite une décision habilitée.
- Le maximum simultané des quantités occupées est calculé par balayage des
  bornes, pas par somme globale des allocations qui chevauchent le créneau.
- Une exclusion pour modification vise une allocation hold/confirmed, jamais une
  sortie physique ou une quarantaine. Les réservations multi-lignes nécessiteront
  une API de modification atomique et la vérification des propriétaires.
- Les statuts retournés/annulés doivent être normalisés par le serveur et les
  quantités isolées représentées séparément. Ce module ne change aucun état.
- Retour cumulatif : clôture explicite, distinction entre sains, isolés,
  en attente de retour et manquants. Un retour partiel ne crée pas une perte.

## Exemple synthétique

```js
import { getAvailability, reconcileReturn } from '../src/domain/inventory.mjs';

const result = getAvailability({
  unit: 'unité', capacity: '10', startMs: 10, endMs: 40, nowMs: 0,
  requestQuantity: '3',
  allocations: [
    { id:'a', startMs:10, endMs:20, quantity:'7', status:'confirmed' },
    { id:'b', startMs:20, endMs:30, quantity:'7', status:'confirmed' },
  ],
});
// available = '3', peakOccupied = '7', canFit = true

const resultReturn = reconcileReturn({
  unit:'unité', dispatched:'200', returned:'195', isolated:'8', finalized:true,
});
// healthy = '187', isolated = '8', missing = '5'
```

## Tests et utilisation

Depuis la racine du dépôt (Node.js récent, sans dépendance à installer) :

```sh
node tests/run-local.mjs
```

Le runner exécute les trois suites historiques et les tests du nouveau contrat.
Les tests métier utilisent uniquement des données synthétiques. Ils vérifient
notamment les créneaux contigus, chevauchements, options expirées, retards,
quarantaines, unités et retours. La comparaison systématique à 200 jeux
synthétiques contrôle le maximum d'occupation.

## Gate d'intégration

Une estimation locale ne permet jamais de confirmer une réservation. Avant
activation : obtenir un schéma initial autorisé et un environnement TEST
distinct ; définir les états et allocations canoniques ; implémenter une RPC
transactionnelle qui verrouille les ressources dans un ordre stable ; répéter
les scénarios avec deux connexions DB en concurrence, une seule réussite quand
la capacité est insuffisante ; vérifier RLS, migration, tests de restauration,
retours et rapprochement des mouvements historiques. Maintenir une seule source
de vérité ; le module JS reste un oracle/test ou une aide d'affichage, jamais
un second moteur d'autorité.

Ce lot n'inclut ni le raccordement à l'UI ni la migration SQL. Il ne certifie pas
une installation physique ou l'état réel du matériel.
