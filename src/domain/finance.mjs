// Socle métier pur, pas un grand livre comptable ni une autorisation serveur.
// Tous les montants d'entrée sont des francs CFA (XOF) entiers non négatifs.
const MAX = 999999999999999n;
const MODES = new Set(['cash', 'wave', 'orange_money', 'bank', 'cheque', 'other']);
const STATES = new Set(['active', 'cancelled', 'disputed']);
const EXPENSE_STATES = new Set(['planned', 'approved', 'posted', 'cancelled']);
function id(v, name) {
  if (typeof v !== 'string' || !v.trim() || v.trim() !== v || v.length > 160)
    throw new TypeError(name + ' invalide');
  return v;
}
function money(v, positive = false) {
  if (typeof v === 'number' && Number.isSafeInteger(v)) v = String(v);
  if (typeof v !== 'string' || !/^(0|[1-9][0-9]{0,14})$/.test(v))
    throw new TypeError('Montant XOF entier invalide');
  const n = BigInt(v);
  if (positive && n === 0n) throw new RangeError('Montant strictement positif requis');
  return n;
}
function out(v) {
  if (v > MAX || v < -MAX) throw new RangeError('Total hors limite');
  return v.toString();
}
function date(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v))
    throw new TypeError('Date civile ISO requise');
  const parsed = new Date(v + 'T00:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== v)
    throw new TypeError('Date civile invalide');
  return v;
}
function oneOf(v, choices, name) {
  if (!choices.has(v)) throw new TypeError(name + ' invalide');
  return v;
}
function unique(rows, key) {
  if (!Array.isArray(rows)) throw new TypeError('Liste requise');
  const seen = new Set();
  for (const r of rows) {
    const k = id(r[key], key);
    if (seen.has(k)) throw new Error('Identifiant dupliqué : ' + k);
    seen.add(k);
  }
}
function agreement(a) {
  return { eventId: id(a.eventId, 'Événement'), clientId: id(a.clientId, 'Client'),
    billed: money(a.billedXof), state: oneOf(a.state, STATES, 'Statut') };
}
function movement(m) {
  const kind = oneOf(m.kind, new Set(['receipt', 'refund']), 'Mouvement');
  return {
    operationId: id(m.operationId, 'Opération'), eventId: id(m.eventId, 'Événement'),
    clientId: id(m.clientId, 'Client'), kind, amountXof: out(money(m.amountXof, true)),
    date: date(m.date), mode: oneOf(m.mode, MODES, 'Mode'),
    originalId: kind === 'refund' ? id(m.originalId, 'Encaissement original') : null,
    reason: kind === 'refund' ? id(m.reason, 'Motif') : null,
    reference: m.reference == null ? null : id(m.reference, 'Référence'),
  };
}
// L'ordre du journal est l'ordre d'enregistrement, non celui des dates civiles.
function journal(a, rows) {
  unique(rows, 'operationId');
  const receipts = new Map();
  let received = 0n, refunded = 0n;
  for (const raw of rows) {
    const m = movement(raw), amount = money(m.amountXof);
    if (m.eventId !== a.eventId || m.clientId !== a.clientId)
      throw new Error('Mouvement hors réservation/client');
    if (m.kind === 'receipt') {
      receipts.set(m.operationId, { amount, refunded: 0n, date: m.date });
      received += amount;
    } else {
      const orig = receipts.get(m.originalId);
      if (!orig || m.date < orig.date || orig.refunded + amount > orig.amount)
        throw new Error('Remboursement non rapprochable ou excessif');
      orig.refunded += amount;
      refunded += amount;
    }
  }
  return { received, refunded, net: received - refunded };
}
export function paymentSummary(rawAgreement, rows) {
  const a = agreement(rawAgreement), j = journal(a, rows);
  const delta = a.billed - j.net;
  return Object.freeze({ billedXof: out(a.billed), receivedXof: out(j.received),
    refundedXof: out(j.refunded), netReceivedXof: out(j.net),
    // Les créances annulées/litigieuses nécessitent une décision et non un effacement.
    balanceXof: out(delta), collectibleXof: a.state === 'active' ? out(delta > 0n ? delta : 0n) : null,
    creditXof: out(delta < 0n ? -delta : 0n), status: a.state });
}
export function appendPayment(rawAgreement, rows, command) {
  const a = agreement(rawAgreement), before = journal(a, rows), m = movement(command);
  if (m.eventId !== a.eventId || m.clientId !== a.clientId) throw new Error('Mouvement hors réservation/client');
  const old = rows.find(r => r.operationId === m.operationId);
  if (old) {
    if (JSON.stringify(movement(old)) !== JSON.stringify(m)) throw new Error('Conflit de clé idempotente');
    return Object.freeze(rows.map(r => Object.freeze(movement(r))));
  }
  if (m.kind === 'receipt' && (a.state !== 'active' || before.net + money(m.amountXof) > a.billed))
    throw new Error('Encaissement interdit ou dépassement du reste dû');
  const next = [...rows.map(movement), m];
  journal(a, next);
  paymentSummary(rawAgreement, next); // contrôle des limites cumulées
  return Object.freeze(next.map(Object.freeze));
}
// Comparaison en lecture seule du montant dénormalisé historique et du journal.
export function reconcileLegacy(legacyPaidXof, rawAgreement, rows) {
  const legacy = money(legacyPaidXof), j = journal(agreement(rawAgreement), rows);
  return Object.freeze({ legacyXof: out(legacy), journalXof: out(j.net),
    differenceXof: out(legacy - j.net), needsReview: legacy !== j.net });
}
function expense(e) {
  const expenseId = id(e.expenseId, 'Dépense'), eventId = id(e.eventId, 'Événement');
  const category = id(e.category, 'Catégorie'), state = oneOf(e.state, EXPENSE_STATES, 'Statut dépense');
  const planned = money(e.plannedXof), actual = money(e.actualXof), paid = money(e.paidXof);
  if ((state !== 'posted' && (actual !== 0n || paid !== 0n)) || paid > actual)
    throw new Error('Dépense non comptabilisée ou règlement excessif');
  return { expenseId, eventId, category, state, planned, actual, paid };
}
export function eventFinance(rawAgreement, rows, expenses) {
  const a = agreement(rawAgreement), p = paymentSummary(rawAgreement, rows);
  unique(expenses, 'expenseId');
  let planned = 0n, posted = 0n, paid = 0n;
  const categories = new Map();
  for (const raw of expenses) {
    const e = expense(raw);
    if (e.eventId !== a.eventId) throw new Error('Dépense hors événement');
    if (e.state === 'cancelled') continue;
    planned += e.planned; posted += e.actual; paid += e.paid;
    const c = categories.get(e.category) ?? { planned: 0n, posted: 0n, paid: 0n };
    c.planned += e.planned; c.posted += e.actual; c.paid += e.paid;
    categories.set(e.category, c);
  }
  return Object.freeze({ ...p, plannedExpensesXof: out(planned), postedExpensesXof: out(posted),
    paidExpensesXof: out(paid), expensesDueXof: out(posted - paid),
    budgetVarianceXof: out(planned - posted),
    // Montant commercial moins coûts directs, pas un résultat comptable/fiscal.
    plannedContributionXof: a.state === 'active' ? out(a.billed - planned) : null,
    contributionOnPostedCostsXof: a.state === 'active' ? out(a.billed - posted) : null,
    netCashFlowXof: out(money(p.netReceivedXof) - paid),
    categories: Object.freeze([...categories].map(([category, c]) => Object.freeze({
      category, plannedXof: out(c.planned), postedXof: out(c.posted), paidXof: out(c.paid),
    }))),
  });
}
