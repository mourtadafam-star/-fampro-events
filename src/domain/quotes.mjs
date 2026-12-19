// Modèle de domaine local. Jamais source d'autorité pour les documents émis,
// les autorisations ou la fiscalité : ces décisions relèvent du serveur.
import { quantityMinor } from './inventory.mjs';

const MAX = 999999999999999n;
const BPS = 10000n;
const UNITS = new Set(['unité','m²','forfait']);
const STATES = new Set(['issued','accepted']);

function text(value, field, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > max)
    throw new TypeError(`${field} invalide`);
  return value;
}
function money(value, field = 'Montant XOF') {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) value = String(value);
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,14})$/.test(value))
    throw new TypeError(`${field} doit être un entier XOF positif ou nul`);
  return BigInt(value);
}
function bounded(value) {
  if (value < -MAX || value > MAX) throw new RangeError('Montant hors limite du contrat');
  return value;
}
function basisPoints(value) {
  if (!Number.isInteger(value) || value < 0 || value >= 10000) throw new RangeError('Marge cible invalide (0–9999 points de base)');
  return BigInt(value);
}
function time(value, field) {
  if (!Number.isSafeInteger(value)) throw new TypeError(`${field} doit être un instant UTC en millisecondes entières`);
  return value;
}
function freeze(value) {
  for (const child of Object.values(value)) if (child && typeof child === 'object') freeze(child);
  return Object.freeze(value);
}
function roundPositive(n, d) { return (n * 2n + d) / (d * 2n); }

export function minimumSellingPrice(costXof, targetMarginBps) {
  const cost = money(costXof, 'Coût');
  const denominator = BPS - basisPoints(targetMarginBps);
  return bounded((cost * BPS + denominator - 1n) / denominator).toString();
}

/**
 * Prix, coûts et remise globale, hors taxes. Les données fiscales ne sont pas
 * proposées par défaut. Arrondi XOF à l'unité la plus proche, demi-unité vers
 * le haut, par ligne; calcul du seuil par arrondi au franc supérieur.
 */
export function calculateQuote({ lines, discountXof = '0', targetMarginBps = 0 }) {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 200)
    throw new RangeError('Le devis doit contenir 1 à 200 lignes');
  const target = basisPoints(targetMarginBps);
  const ids = new Set();
  let gross = 0n, costs = 0n;
  const snapshots = lines.map(line => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) throw new TypeError('Ligne invalide');
    const id = text(line.id, 'Identifiant ligne');
    if (ids.has(id)) throw new RangeError('Ligne dupliquée');
    ids.add(id);
    const label = text(line.label, 'Désignation', 240);
    const unit = line.unit;
    if (!UNITS.has(unit)) throw new TypeError('Unité de devis inconnue');
    const quantity = quantityMinor(line.quantity, unit === 'forfait' ? 'unité' : unit);
    if (quantity <= 0n || (unit === 'forfait' && quantity !== 1n)) throw new RangeError('Quantité de ligne invalide');
    const division = unit === 'm²' ? 100n : 1n;
    const unitPrice = money(line.unitPriceXof, 'Prix unitaire');
    const unitCost = money(line.unitCostXof, 'Coût unitaire');
    const price = bounded(roundPositive(quantity * unitPrice, division));
    const cost = bounded(roundPositive(quantity * unitCost, division));
    gross = bounded(gross + price);
    costs = bounded(costs + cost);
    return {id,label,unit,quantity:String(line.quantity),unitPriceXof:String(unitPrice),
      unitCostXof:String(unitCost),lineTotalXof:String(price),lineCostXof:String(cost)};
  });
  const discount = money(discountXof, 'Remise');
  if (discount > gross) throw new RangeError('Remise supérieure au sous-total');
  const net = gross - discount;
  const profit = net - costs;
  const min = minimumSellingPrice(String(costs), Number(target));
  // Troncature vers zéro uniquement pour l'affichage du ratio; validation par
  // multiplication exacte (ni arrondi de pourcentage ni flottants).
  const marginBps = net === 0n ? null : String(profit * BPS / net);
  const meetsTarget = net > 0n && profit * BPS >= net * target;
  return freeze({
    currency:'XOF', taxMode:'not_configured', lines:snapshots, subtotalXof:String(gross),
    discountXof:String(discount), netBeforeTaxXof:String(net), totalCostXof:String(costs),
    resultBeforeTaxXof:String(profit), targetMarginBps:Number(target), marginBps,
    minimumSellingPriceXof:min, meetsTarget, requiresReview:!meetsTarget,
  });
}

function draft({quoteId,versionId,customerRef,versionNumber,previousVersionId,lines,discountXof,targetMarginBps}) {
  text(quoteId,'Identifiant devis');text(versionId,'Identifiant version');text(customerRef,'Référence client');
  if (!Number.isSafeInteger(versionNumber) || versionNumber < 1) throw new RangeError('Numéro de version invalide');
  if ((versionNumber === 1) !== (previousVersionId === null)) throw new RangeError('Chaîne de versions incohérente');
  if (previousVersionId !== null) {
    text(previousVersionId,'Version précédente');
    if (previousVersionId === versionId) throw new RangeError('Identifiants de version identiques');
  }
  const calculation = calculateQuote({lines,discountXof,targetMarginBps});
  return freeze({quoteId,versionId,customerRef,versionNumber,previousVersionId,status:'draft',calculation});
}

export function createQuoteDraft(input) {
  return draft({...input,versionNumber:1,previousVersionId:null});
}

// Le propriétaire de l'agrégat devra valider que la version de départ est la
// version courante, et attribuer numéro/UUID atomiquement. Pas d'écrasement.
export function createQuoteRevision(previous, input) {
  if (!previous || !STATES.has(previous.status)) throw new TypeError('Seule une version émise ou acceptée peut être révisée');
  return draft({
    quoteId:previous.quoteId,customerRef:previous.customerRef,versionId:input.versionId,
    versionNumber:previous.versionNumber+1,previousVersionId:previous.versionId,
    lines:input.lines ?? previous.calculation.lines,discountXof:input.discountXof ?? previous.calculation.discountXof,
    targetMarginBps:input.targetMarginBps ?? previous.calculation.targetMarginBps,
  });
}

function normalizedDraft(version) {
  return draft({
    quoteId:version.quoteId,versionId:version.versionId,customerRef:version.customerRef,
    versionNumber:version.versionNumber,previousVersionId:version.previousVersionId,
    lines:version.calculation.lines,discountXof:version.calculation.discountXof,
    targetMarginBps:version.calculation.targetMarginBps,
  });
}

export function issueQuote(version, {issuedAtMs, validUntilMs}) {
  if (!version || version.status !== 'draft') throw new TypeError('Seul un brouillon peut être émis');
  const normalized = normalizedDraft(version);
  time(issuedAtMs,'Date d’émission');time(validUntilMs,'Fin de validité');
  if (validUntilMs <= issuedAtMs) throw new RangeError('Validité du devis incohérente');
  if (!normalized.calculation.meetsTarget) throw new RangeError('Marge insuffisante : validation de la direction requise');
  // L'approbation exceptionnelle n'est pas implémentée. Une simple valeur
  // booléenne fournie par le client ne saurait remplacer une autorisation.
  return freeze({...normalized,status:'issued',issuedAtMs,validUntilMs});
}

export function acceptQuote(version, {versionId, acceptedAtMs, acceptanceRef}) {
  if (!version || version.status !== 'issued') throw new TypeError('Seule une version émise peut être acceptée');
  if (version.versionId !== versionId) throw new RangeError('Version différente de celle présentée au client');
  time(acceptedAtMs,'Date d’acceptation');text(acceptanceRef,'Référence de preuve');
  const canonical=issueQuote(normalizedDraft(version),{issuedAtMs:version.issuedAtMs,validUntilMs:version.validUntilMs});
  if (acceptedAtMs < canonical.issuedAtMs || acceptedAtMs >= canonical.validUntilMs)
    throw new RangeError('Devis non valide à la date d’acceptation');
  return freeze({...canonical,status:'accepted',acceptedAtMs,acceptanceRef});
}

/** Projection autorisée du document client : liste blanche, pas de coût/marge. */
export function customerQuote(version) {
  if (!version || !STATES.has(version.status)) throw new TypeError('Le document doit être émis');
  const c=version.calculation;
  const projected={
    quoteId:version.quoteId,versionId:version.versionId,versionNumber:version.versionNumber,status:version.status,
    issuedAtMs:version.issuedAtMs,validUntilMs:version.validUntilMs,
    currency:c.currency,taxMode:c.taxMode,subtotalXof:c.subtotalXof,discountXof:c.discountXof,
    netBeforeTaxXof:c.netBeforeTaxXof,
    lines:c.lines.map(({id,label,unit,quantity,unitPriceXof,lineTotalXof})=>({id,label,unit,quantity,unitPriceXof,lineTotalXof})),
  };
  if (version.status === 'accepted') projected.acceptedAtMs=version.acceptedAtMs;
  return freeze(projected);
}
