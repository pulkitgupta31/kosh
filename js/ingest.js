// Save a parsed document into the right records: card + statement, holdings, EPF, policy, loan,
// subscription, offer or bank balance. Matching existing records means re-importing never duplicates.
import * as store from './store.js';
import { issuerById, issuerByName, issuerFromText, catalogById } from './data/catalog.js';
import { today, toDate, inr, fmtDate, sum, diffDays } from './util.js';

const lc = (s) => String(s || '').trim().toLowerCase();
const squash = (s) => lc(s).replace(/[^a-z0-9]/g, '');
const dayOf = (d) => (d && toDate(d) ? toDate(d).getDate() : undefined);
const clean = (o) => {
  const r = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && !isFinite(v))) r[k] = v;
  return r;
};

function upsert(col, pred, obj, applied) {
  const cur = store.all(col).find(pred);
  const o = cur ? store.put(col, { ...cur, ...clean(obj), id: cur.id }) : store.put(col, clean(obj));
  applied.push({ col, id: o.id, created: !cur });
  return [o, !cur];
}

// ---------- credit card statement ----------
function applyCC(r, meta, applied) {
  const issuer = (r.issuerId && issuerById(r.issuerId)) || issuerByName(r.issuer) || null;
  const iid = issuer && issuer.id !== 'other' ? issuer.id : null;
  const cards = store.all('cards');
  let card = r.last4 ? cards.find((c) => c.last4 === r.last4 && (!iid || !c.issuerId || c.issuerId === iid || c.issuerId === 'other')) : null;
  if (!card && !r.last4 && iid) {
    const same = cards.filter((c) => c.issuerId === iid && !c.closed);
    if (same.length === 1) card = same[0];
  }
  const cat = (r.catalogId && catalogById(r.catalogId)) || (card?.catalogId && catalogById(card.catalogId)) || null;
  const fields = clean({
    issuerId: card?.issuerId && card.issuerId !== 'other' ? card.issuerId : iid || 'other',
    issuer: card?.issuer && card.issuerId !== 'other' ? card.issuer : issuer?.name || r.issuer || 'Card',
    name: card?.name || r.cardName || cat?.name || 'Credit card',
    catalogId: card?.catalogId || cat?.id,
    network: card?.network || (cat ? cat.network.split(' / ')[0] : undefined),
    last4: card?.last4 || r.last4,
    limit: r.creditLimit ?? card?.limit,
    billDay: (r.fromSms && card?.billDay) || (dayOf(r.statementDate) ?? card?.billDay),
    dueDay: dayOf(r.dueDate) ?? card?.dueDay,
    rewardPoints: r.rewardPoints ?? card?.rewardPoints,
  });
  const existed = !!card;
  card = existed ? store.put('cards', { ...card, ...fields }) : store.put('cards', fields);
  applied.push({ col: 'cards', id: card.id, created: !existed });

  const statementDate = r.statementDate || meta.date || today();
  // A bill alert by SMS gives the due date but rarely the statement date, so it and the statement PDF
  // (whichever comes first) are the same bill when the due dates match or the dates are a few days apart.
  const sameBill = (s) => s.statementDate === statementDate || ((s.fromSms || r.fromSms)
    && ((r.dueDate && s.dueDate === r.dueDate) || Math.abs(diffDays(s.statementDate, statementDate) ?? 99) <= 6));
  const prev = store.all('stmts').find((s) => s.cardId === card.id && sameBill(s));
  const keepPdf = r.fromSms && prev && !prev.fromSms; // the PDF's own dates and transactions win
  const [st] = upsert('stmts', (s) => s.cardId === card.id && sameBill(s), keepPdf ? { totalDue: prev.totalDue ?? r.totalDue, minDue: prev.minDue ?? r.minDue } : {
    cardId: card.id, statementDate, dueDate: r.dueDate, totalDue: r.totalDue, minDue: r.minDue,
    periodFrom: r.periodFrom, periodTo: r.periodTo, creditLimit: r.creditLimit, availableLimit: r.availableLimit,
    rewardPoints: r.rewardPoints, txns: r.txns && r.txns.length ? r.txns : undefined,
    paid: r.totalDue != null && r.totalDue <= 0 ? true : undefined, source: meta.source, docId: meta.docId, fromSms: !!r.fromSms,
  }, applied);

  // Payments shown in this statement settle the previous bill.
  const paidIn = sum((r.txns || []).filter((t) => t.cr && t.cat === 'payment'), (t) => t.amount);
  const older = store.all('stmts').filter((s) => s.cardId === card.id && s.id !== st.id && s.statementDate < statementDate && !s.paid);
  for (const s of older) {
    if (paidIn >= (Number(s.totalDue) || 0) - 1 || s.statementDate < older.map((x) => x.statementDate).sort().pop()) {
      store.patch('stmts', s.id, { paid: true, paidOn: s.paidOn || statementDate, autoPaid: true });
    }
  }
  return `${card.issuer} ${card.name} ••${card.last4 || '····'}: ${inr(r.totalDue, { dec: true })} due ${fmtDate(r.dueDate, { year: true })}`;
}

// ---------- mutual fund / demat CAS ----------
function applyCAS(r, meta, applied) {
  const group = r.source === 'NSDL' || r.source === 'CDSL' ? 'demat' : 'mf';
  const keyOf = (h) => `${h.isin || squash(h.name)}|${h.folio || ''}`;
  const asOf = r.asOf || meta.date || today();
  const seen = new Set();
  for (const h of r.holdings || []) {
    const k = keyOf(h);
    seen.add(k);
    upsert('holdings', (x) => x.source === 'cas' && keyOf(x) === k, {
      kind: h.kind || 'mf', name: h.name, isin: h.isin, folio: h.folio, amc: h.amc, units: h.units, nav: h.nav,
      navDate: h.navDate || asOf, value: h.value, cost: h.cost, source: 'cas', casGroup: group, casSource: r.source, asOf, pan: r.pan,
    }, applied);
  }
  // A consolidated statement lists every holding: older ones missing from it were sold or switched.
  let removed = 0;
  if (r.consolidated !== false && (r.holdings || []).length) {
    for (const x of store.all('holdings')) {
      if (x.source === 'cas' && x.casGroup === group && !seen.has(keyOf(x)) && (!r.pan || !x.pan || x.pan === r.pan) && (!x.asOf || x.asOf <= asOf)) {
        store.del('holdings', x.id);
        removed++;
      }
    }
  }
  return `${r.source || 'CAS'}: ${(r.holdings || []).length} holdings worth ${inr(r.totalValue)}${removed ? `, ${removed} no longer held` : ''}`;
}

// ---------- EPF ----------
function applyEPF(r, meta, applied) {
  const list = store.all('epf');
  const match = (e) => (r.memberId && e.memberId === r.memberId) || (!r.memberId && r.uan && e.uan === r.uan);
  if (r.fromSms) {
    const cur = list.find(match) || (list.length === 1 ? list[0] : null);
    const part = clean({ uan: r.uan, memberId: r.memberId, total: r.total, totalAsOf: meta.date || today(), lastContribution: r.lastContribution, dueMonth: r.dueMonth });
    const o = cur ? store.put('epf', { ...cur, ...part }) : store.put('epf', part);
    applied.push({ col: 'epf', id: o.id, created: !cur });
    return `EPF balance ${inr(r.total)}`;
  }
  const [o] = upsert('epf', match, {
    uan: r.uan, memberId: r.memberId, establishment: r.establishment, employee: r.employee, employer: r.employer,
    pension: r.pension, asOf: r.asOf || meta.date, basic: r.basic, rows: r.rows && r.rows.length ? r.rows : undefined,
  }, applied);
  return `EPF ${o.establishment || o.memberId || ''}: ${inr((r.employee || 0) + (r.employer || 0))}`.replace('  ', ' ');
}

// ---------- insurance ----------
function applyInsurance(r, meta, applied) {
  const [o] = upsert('policies', (p) => (r.policyNo ? squash(p.policyNo) === squash(r.policyNo) : p.insurer === r.insurer && p.type === r.type && (!r.plan || p.plan === r.plan)), {
    insurer: r.insurer, type: r.type, policyNo: r.policyNo, plan: r.plan, sumInsured: r.sumInsured, premium: r.premium,
    frequency: r.frequency, start: r.start, end: r.end, nextDue: r.nextDue, nominee: r.nominee, source: meta.source,
  }, applied);
  return `${o.insurer || 'Policy'} ${o.plan || o.type || ''}: cover ${inr(o.sumInsured, { compact: true })}, renews ${fmtDate(o.nextDue || o.end, { year: true })}`;
}

// ---------- loans ----------
function applyLoan(r, meta, applied) {
  const [o] = upsert('loans', (l) => !l.closed && (r.account ? l.account === r.account && (!r.lender || !l.lender || lc(l.lender) === lc(r.lender)) : r.lender && lc(l.lender) === lc(r.lender) && l.type === r.type), {
    type: r.type, lender: r.lender, account: r.account, principal: r.principal, rate: r.rate, tenure: r.tenure, emi: r.emi,
    start: r.start, nextDue: r.nextDue, outstanding: r.outstanding, outstandingAsOf: r.outstanding != null ? meta.date || today() : undefined,
    source: meta.source,
  }, applied);
  return `${o.lender || 'Loan'} ${o.type || ''} loan: ${inr(r.outstanding ?? r.principal)} outstanding`;
}

// ---------- subscriptions ----------
function applySub(r, meta, applied) {
  const [o] = upsert('subs', (s) => lc(s.name) === lc(r.name), {
    name: r.name, amount: r.amount, cycle: r.cycle, lastCharged: r.date, nextRenewal: r.nextRenewal, active: true, source: meta.source,
  }, applied);
  return `${o.name}: ${inr(o.amount, { dec: true })} per ${o.cycle === 'yearly' ? 'year' : o.cycle === 'quarterly' ? 'quarter' : 'month'}`;
}

// ---------- offers ----------
function applyOffer(r, meta, applied) {
  const issuer = issuerByName(r.issuer) || issuerFromText(r.issuer || '', meta.from || '');
  const [o] = upsert('offers', (x) => squash(x.title) === squash(r.title) && (x.issuerId || null) === (issuer?.id || null), {
    issuer: issuer?.name || r.issuer, issuerId: issuer?.id, title: r.title, value: r.value, validTill: r.validTill, category: r.category,
    source: meta.source === 'upload' || meta.source === 'paste' ? 'manual' : 'email', from: meta.from, messageId: meta.messageId,
    account: meta.account, date: meta.date,
  }, applied);
  return `Offer: ${o.title}`;
}

// ---------- bank balance ----------
function applyBank(r, meta, applied) {
  const [o] = upsert('holdings', (h) => h.kind === 'bank' && lc(h.bank) === lc(r.bank) && h.account === r.account, {
    kind: 'bank', name: `${r.bank || 'Bank'} savings${r.account ? ' ••' + r.account : ''}`, bank: r.bank, account: r.account,
    value: r.closing, asOf: r.asOf || meta.date || today(), source: 'statement',
  }, applied);
  return `${o.name}: ${inr(r.closing)}`;
}

// ---------- one spend from a bank or card alert (SMS) ----------
function applySpend(r, meta, applied) {
  let cardId;
  if (r.via === 'card' && r.last4) {
    const cards = store.all('cards').filter((c) => c.last4 && String(c.last4).slice(-4) === String(r.last4).slice(-4));
    const card = cards.find((c) => !r.issuerId || !c.issuerId || c.issuerId === r.issuerId || c.issuerId === 'other') || null;
    cardId = card?.id;
  }
  const date = r.date || meta.date || today();
  // The same spend often comes twice: as a text and as the bank's alert e-mail. Their wording differs, so match
  // on amount, card or account ending and day, and only across sources (two equal spends in one day by text stay two).
  const twin = store.all('spends').find((x) => x.key !== r.key && x.source && meta.source && x.source !== meta.source
    && x.amount === r.amount && (x.last4 || null) === (r.last4 || null) && Math.abs(diffDays(x.date, date) ?? 99) <= 1);
  if (twin) return `${inr(twin.amount, { dec: true })} at ${twin.desc} was already saved`;
  const [o] = upsert('spends', (x) => x.key === r.key, {
    key: r.key, date, amount: r.amount, desc: r.desc, cat: r.cat || 'other', cr: false, upi: r.upi,
    via: r.via, issuerId: r.issuerId, bank: r.bank, last4: r.last4, cardId, available: r.available, source: meta.source, docId: meta.docId,
  }, applied);
  const where = cardId ? `card ••${r.last4}` : r.last4 ? `${r.bank || 'account'} ••${r.last4}` : r.bank || '';
  return `${inr(o.amount, { dec: true })} at ${o.desc}${where ? ' · ' + where : ''}, ${fmtDate(o.date)}`;
}

const APPLY = { spend: applySpend, cc: applyCC, cas: applyCAS, epf: applyEPF, insurance: applyInsurance, loan: applyLoan, sub: applySub, offer: applyOffer, bank: applyBank };
export const canApply = (r) => !!(r && APPLY[r.kind]);

// Returns {summary, applied:[{col, id, created}]}
export function applyParsed(r, meta = {}) {
  if (!canApply(r)) throw new Error('Nothing to save from this document');
  const applied = [];
  const summary = APPLY[r.kind](r, meta, applied);
  return { summary, applied };
}

// Remove what an import created (records it only updated stay as they are).
export function undoApplied(applied = []) {
  let n = 0;
  for (const a of applied) if (a.created && store.get(a.col, a.id)) { store.del(a.col, a.id); n++; }
  return n;
}

// Is this parse good enough to save without asking?
export function confident(r) {
  if (!canApply(r)) return false;
  if (r.ai) return true;
  if (r.kind === 'cc') return r.confidence >= 0.75 && r.totalDue != null && !!r.dueDate;
  if (r.kind === 'cas') return (r.holdings || []).length > 0;
  if (r.kind === 'epf') return r.fromSms ? r.total != null : (r.employee || 0) + (r.employer || 0) > 0;
  if (r.kind === 'sub') return r.amount != null;
  if (r.kind === 'spend') return r.amount != null && !!r.key;
  if (r.kind === 'offer') return !!r.value;
  return (r.confidence || 0) >= 0.75;
}
