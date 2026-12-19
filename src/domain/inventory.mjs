// Contrat de domaine pur et indépendant de Supabase.
// Ne pas utiliser pour confirmer une réservation sans transaction serveur.
const UNITS = new Map([['unité', 0], ['m²', 2]]);
const STATUSES = new Set(['hold', 'confirmed', 'out', 'blocked', 'cancelled', 'returned']);

function precision(unit) {
  if (!UNITS.has(unit)) throw new TypeError('Unité inconnue');
  return UNITS.get(unit);
}

// Les API échangent des chaînes décimales exactes (ou des entiers JS sûrs).
// Ne jamais passer de nombre flottant : aucune approximation silencieuse.
export function quantityMinor(value, unit) {
  const digits = precision(unit);
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) value = String(value);
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$/.test(value)) {
    throw new TypeError('Quantité décimale invalide');
  }
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > digits) throw new RangeError('Précision incompatible avec l’unité');
  return BigInt(whole) * 10n ** BigInt(digits) + BigInt(fraction.padEnd(digits, '0') || '0');
}

function format(value, unit) {
  const digits = precision(unit);
  if (digits === 0) return value.toString();
  const scale = 10n ** BigInt(digits);
  const fraction = (value % scale).toString().padStart(digits, '0').replace(/0+$/, '');
  return `${value / scale}${fraction ? '.' + fraction : ''}`;
}

function instant(value, field) {
  if (!Number.isSafeInteger(value)) throw new TypeError(`${field} doit être un instant UTC en millisecondes entières`);
  return value;
}

function interval(start, end) {
  instant(start, 'startMs');
  instant(end, 'endMs');
  if (start >= end) throw new RangeError('Créneau vide ou inversé');
}

function nonemptyId(value, field) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim()) throw new TypeError(`${field} invalide`);
}

/**
 * Disponibilité d'un seul article (SKU), à partir d'un instantané cohérent.
 * capacity : stock de référence, avant déduction des engagements/blocages
 * fournis ci-dessous. Ne pas déduire deux fois les mêmes indisponibilités.
 * Chaque allocation représente une quantité non dupliquée à un instant donné.
 * Le statut 'blocked' (quarantaine) exige une fin indéfinie jusqu'à résolution.
 * Un 'out' sans fin bloque aussi jusqu'à résolution.
 * Un 'out' non rendu à la fin prévue (nowMs >= endMs) bloque indéfiniment.
 * Un hold est actif jusqu'à expiresAtMs (exclu), calculé au moment nowMs.
 * excludeAllocationId sert seulement à simuler l'édition d'un hold/confirmed ;
 * il ne peut exclure un mouvement physique ni une quarantaine.
 * Résultat = estimation ; le serveur doit revérifier sous verrou à la confirmation.
 */
export function getAvailability({
  unit, capacity, startMs, endMs, nowMs, allocations,
  requestQuantity, excludeAllocationId = null,
}) {
  interval(startMs, endMs);
  instant(nowMs, 'nowMs');
  const total = quantityMinor(capacity, unit);
  if (!Array.isArray(allocations)) throw new TypeError('Liste d’allocations invalide');
  if (excludeAllocationId !== null) nonemptyId(excludeAllocationId, 'excludeAllocationId');
  const request = requestQuantity === undefined ? null : quantityMinor(requestQuantity, unit);
  if (request === 0n) throw new RangeError('Quantité demandée nulle');

  const deltas = new Map();
  const ids = new Set();
  let excludedFound = false;
  const add = (time, delta) => deltas.set(time, (deltas.get(time) ?? 0n) + delta);

  for (const a of allocations) {
    if (a === null || typeof a !== 'object' || Array.isArray(a)) throw new TypeError('Allocation invalide');
    nonemptyId(a.id, 'id');
    if (ids.has(a.id)) throw new RangeError('Allocation dupliquée');
    ids.add(a.id);
    if (!STATUSES.has(a.status)) throw new TypeError('Statut inconnu');
    const q = quantityMinor(a.quantity, unit);
    if (q === 0n) throw new RangeError('Allocation nulle');
    instant(a.startMs, 'startMs');
    if (a.status === 'blocked' && a.endMs !== null) throw new RangeError('Quarantaine sans date de libération automatique');
    if (a.endMs === null) {
      if (!['out', 'blocked'].includes(a.status)) throw new RangeError('Fin obligatoire pour ce statut');
    } else {
      interval(a.startMs, a.endMs);
    }
    if (a.status === 'hold') instant(a.expiresAtMs, 'expiresAtMs');

    if (a.id === excludeAllocationId) {
      if (!['hold', 'confirmed'].includes(a.status)) throw new RangeError('Exclusion physique ou statut non modifiable');
      excludedFound = true;
      continue;
    }
    if (['cancelled', 'returned'].includes(a.status)) continue;
    if (a.status === 'hold' && a.expiresAtMs <= nowMs) continue;

    const openEnded = a.endMs === null || (a.status === 'out' && a.endMs <= nowMs);
    const start = Math.max(startMs, a.startMs);
    const end = openEnded ? endMs : Math.min(endMs, a.endMs);
    if (start >= end) continue;
    add(start, q);
    add(end, -q);
  }
  if (excludeAllocationId !== null && !excludedFound) throw new RangeError('Allocation à modifier introuvable');

  // Balayage des instants distincts. Départs/arrivées au même instant sont
  // agrégés avant le calcul : les créneaux [a,b) et [b,c) ne se chevauchent pas.
  let occupied = 0n;
  let peak = 0n;
  for (const time of [...deltas.keys()].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)) {
    occupied += deltas.get(time);
    if (occupied > peak) peak = occupied;
  }
  const available = total > peak ? total - peak : 0n;
  return {
    unit,
    capacity: format(total, unit),
    peakOccupied: format(peak, unit),
    available: format(available, unit),
    overallocated: peak > total,
    canFit: request === null ? null : request <= available,
  };
}

/**
 * Contrôle cumulatif des retours d'une sortie physique.
 * Un retour partiel ne constitue pas une perte : les unités non retournées
 * restent en prestation jusqu'à clôture, où elles deviennent manquantes.
 * Les articles isolés (endommagés ou en attente d'inspection) ne sont pas sains.
 */
export function reconcileReturn({ unit, dispatched, returned, isolated, finalized }) {
  if (typeof finalized !== 'boolean') throw new TypeError('État de clôture obligatoire');
  const sent = quantityMinor(dispatched, unit);
  const received = quantityMinor(returned, unit);
  const quarantine = quantityMinor(isolated, unit);
  if (sent === 0n || received > sent || quarantine > received) throw new RangeError('Quantités de retour incohérentes');
  const pending = sent - received;
  return {
    unit,
    dispatched: format(sent, unit),
    returned: format(received, unit),
    healthy: format(received - quarantine, unit),
    isolated: format(quarantine, unit),
    outstanding: format(finalized ? 0n : pending, unit),
    missing: format(finalized ? pending : 0n, unit),
    finalized,
  };
}
