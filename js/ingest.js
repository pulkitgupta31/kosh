// Save a parsed document into the right records: card + statement, holdings, EPF, policy, loan,
// subscription, offer or bank balance. Matching existing records means re-importing never duplicates.
import * as store from './store.js';
import { issuerById, issuerByName, issuerFromText, catalogById } from './data/catalog.js';
import { today, toDate, inr, fmtDate, sum, diffDays } from './util.js';
import { matchCard } from './insights.js';
import { smsKey } from './parse/sms.js';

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
  // A passbook covers one financial year. Passbooks for different years (or the same one again) add up their
  // monthly rows and interest without counting any twice, and the balance comes from the newest one.
  const cur = list.find(match);
  const asOf = r.asOf || meta.date;
  const newer = !cur?.asOf || !asOf || asOf >= cur.asOf;
  const [o] = upsert('epf', match, {
    uan: r.uan, memberId: r.memberId, establishment: r.establishment,
    ...(newer ? { employee: r.employee, employer: r.employer, pension: r.pension, asOf, basic: r.basic } : {}),
    rows: mergeBy(cur?.rows, r.rows, (x) => `${x.month}|${x.date || ''}|${x.dr ? 'dr' : 'cr'}`, (x) => x.month, 240),
    interest: mergeBy(cur?.interest, r.interest, (x) => x.asOf, (x) => x.asOf, 40),
  }, applied);
  const shown = newer ? (r.employee || 0) + (r.employer || 0) : (o.employee || 0) + (o.employer || 0);
  return `EPF ${o.establishment || o.memberId || ''}: ${inr(shown)}${newer ? '' : ' (an older passbook: its months were added)'}`.replace('  ', ' ');
}

// Union of two lists by key, the second list winning, sorted by `order`, the newest `max` kept.
// → undefined when both are empty, so a record keeps what it had.
function mergeBy(old, add, key, order, max) {
  const m = new Map();
  for (const x of old || []) m.set(key(x), x);
  for (const x of add || []) m.set(key(x), x);
  if (!m.size) return undefined;
  return [...m.values()].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)).slice(-max);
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

// ---------- bank accounts ----------
// A bank's short name for matching: the card issuer id where Kosh knows the bank ("hdfc"), else its first word.
function bankKey(name) {
  const n = String(name || '').trim();
  if (!n) return '';
  const i = issuerFromText(n, '');
  if (i && i.id !== 'other') return i.id;
  if (/state bank/i.test(n)) return 'sbi';
  return squash(n.split(/\s+/)[0]);
}
const digits = (s) => String(s || '').replace(/\D/g, '');
// Does a saved account number (any number of its last digits) end the same way as the digits a text shows?
function sameEnding(saved, shown) {
  const a = digits(saved), b = digits(shown);
  if (a.length < 3 || b.length < 3) return false;
  const n = Math.min(a.length, b.length, 4);
  return a.slice(-n) === b.slice(-n);
}
// The bank account (a 'bank' holding) a text or statement is about: same ending, and the same bank where both
// name one. Two accounts that both fit leave it unknown.
export function findBankAccount(bank, last4) {
  if (!last4) return null;
  const k = bankKey(bank);
  const fit = store.all('holdings').filter((h) => h.kind === 'bank' && sameEnding(h.account, last4)
    && (!k || !bankKey(h.bank) || bankKey(h.bank) === k));
  if (fit.length === 1) return fit[0];
  const exact = fit.filter((h) => k && bankKey(h.bank) === k);
  return exact.length === 1 ? exact[0] : null;
}

// The name Kosh gives an account it found in a text: bank and ending only, never the whole number.
export const accountLabel = (bank, last4) => `${bank || 'Bank account'} ••${last4}`;
// Is this ending one of your saved cards (same bank where both say)? A card is never listed as a bank account.
function isCardEnding(issuerId, last4) {
  return store.all('cards').some((c) => c.last4 && sameEnding(c.last4, last4) && (!issuerId || !c.issuerId || c.issuerId === issuerId || c.issuerId === 'other'));
}
// May a text that names an ending Kosh does not know add it as a bank account? Only for money moving in or out
// of an account (not a card, a debit card's ending or an ATM withdrawal), when the text names the bank or says
// the ending is an account's, and the ending is not one of your cards.
function mayAddAccount(r) {
  return !!r.last4 && !['card', 'debitcard', 'atm'].includes(r.via) && (!!r.bank || !!r.acct) && !isCardEnding(r.issuerId, r.last4);
}
// A text can tell more about an account Kosh found earlier: the bank's name, or more of the number's digits
// ("XX765" then "XX0765"). Only names Kosh made up itself are changed; a name you typed stays.
function moreAbout(acc, r) {
  const part = {};
  const auto = acc.source === 'sms' && acc.name === accountLabel(acc.bank, acc.account);
  if (!acc.bank && r.bank) part.bank = r.bank;
  if (acc.source === 'sms' && digits(r.last4).length > digits(acc.account).length && sameEnding(acc.account, r.last4)) part.account = r.last4;
  if (auto && (part.bank || part.account)) part.name = accountLabel(part.bank || acc.bank, part.account || acc.account);
  return part;
}

// The money in and out of one bank account that Kosh has from texts and alert e-mails, newest first. A
// transaction belongs to the account that findBankAccount picks for it, so a text that fits two accounts is
// shown under neither. Card spends are the card's, not the account's.
export function accountTxns(accId) {
  // Same day: the one saved last first (texts are saved in the order they arrived).
  return store.all('spends').map((x, i) => [x, i]).filter(([x]) => x.last4 && !x.cardId && x.via !== 'card' && findBankAccount(x.bank, x.last4)?.id === accId)
    .sort(([a, i], [b, j]) => (b.date || '').localeCompare(a.date || '') || j - i).map(([x]) => x);
}

// A text moved money in or out of an account, or showed its balance: bring the account's balance up to date.
// The balance the bank wrote in the text wins. Without one, the amount is added or taken off, but only when
// the balance Kosh has is from before the text (a statement or a typed balance of the same day may already
// include it). The previous balance is noted so that undoing the import puts it back.
// An account Kosh has not seen yet is added from any such text; until a text gives its balance, it has none
// (Money shows "Balance not known yet").
function moveBalance(r, meta, applied, delta) {
  if (!r.last4 || r.via === 'card') return null;
  const date = r.date || meta.date || today();
  let acc = findBankAccount(r.bank, r.last4);
  const created = !acc;
  if (!acc) {
    if (!mayAddAccount(r)) return null;
    acc = store.put('holdings', clean({ kind: 'bank', name: accountLabel(r.bank, r.last4), bank: r.bank || undefined, account: r.last4, source: 'sms' }));
  }
  const prev = { value: acc.value, asOf: acc.asOf, balFrom: acc.balFrom };
  let part = created ? {} : moreAbout(acc, r);
  if (!created) for (const k of Object.keys(part)) prev[k] = acc[k];
  if (r.balance != null) {
    if (created || !acc.asOf || date >= acc.asOf) part = { ...part, value: r.balance, asOf: date, balFrom: 'text' };
  } else if (delta && acc.value != null && acc.asOf && (date > acc.asOf || (date === acc.asOf && acc.balFrom === 'text'))) {
    part = { ...part, value: Math.round((Number(acc.value) + delta) * 100) / 100, asOf: date, balFrom: 'text' };
  }
  if (!Object.keys(part).length) {
    if (created) applied.push({ col: 'holdings', id: acc.id, created: true });
    return acc;
  }
  acc = store.put('holdings', { ...acc, ...part });
  applied.push(created ? { col: 'holdings', id: acc.id, created: true } : { col: 'holdings', id: acc.id, created: false, prev });
  return acc;
}

// Texts saved before Kosh listed every account only made an account when they gave its balance. Add the
// accounts those older texts name (the money-in and money-out already saved), once, with no balance yet.
export function addAccountsFromTexts() {
  const added = [];
  const spends = store.all('spends').filter((x) => x.last4 && !x.cardId && (x.via === 'account' || x.via === 'upi'))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  for (const x of spends) {
    if (!x.bank || findBankAccount(x.bank, x.last4) || !mayAddAccount(x)) continue;
    added.push(store.put('holdings', { kind: 'bank', name: accountLabel(x.bank, x.last4), bank: x.bank, account: x.last4, source: 'sms' }));
  }
  return added;
}
// Run addAccountsFromTexts once on each phone (not in the sample data). → the accounts it added
export function addAccountsFromTextsOnce() {
  if (store.isDemo() || store.settings()?.textAccounts) return [];
  const added = addAccountsFromTexts();
  store.setSettings({ textAccounts: 1 });
  return added;
}

// ---------- bank balance from a statement ----------
function applyBank(r, meta, applied) {
  const asOf = r.asOf || meta.date || today();
  const cur = findBankAccount(r.bank, r.account)
    || store.all('holdings').find((h) => h.kind === 'bank' && lc(h.bank) === lc(r.bank) && (h.account || null) === (r.account || null));
  // A text newer than the statement already has a later balance: keep it.
  const newer = cur && cur.asOf && cur.asOf > asOf && cur.value != null;
  // The statement shows more of the number than a text ("XX791"): keep the longer ending, and rename an
  // account Kosh named itself.
  const longer = cur && r.account && digits(r.account).length > digits(cur.account).length && sameEnding(cur.account, r.account);
  const account = longer ? r.account : cur?.account || r.account;
  const autoName = cur && cur.source === 'sms' && cur.name === accountLabel(cur.bank, cur.account);
  const fields = clean({
    kind: 'bank', name: cur && !(longer && autoName) ? cur.name : accountLabel(cur?.bank || r.bank, account), bank: cur?.bank || r.bank,
    account, value: newer ? cur.value : r.closing, asOf: newer ? cur.asOf : asOf,
    balFrom: newer ? cur.balFrom : 'statement', source: cur?.source || 'statement',
  });
  const o = cur ? store.put('holdings', { ...cur, ...fields }) : store.put('holdings', fields);
  applied.push(cur ? { col: 'holdings', id: o.id, created: false, prev: { value: cur.value, asOf: cur.asOf, balFrom: cur.balFrom, account: cur.account, name: cur.name } } : { col: 'holdings', id: o.id, created: true });
  const rows = statementRows(r, o, meta, applied);
  return `${o.name}: ${inr(r.closing)}${newer ? ` (a bank text from ${fmtDate(cur.asOf)} is newer, so its ${inr(cur.value)} stays)` : ''}${rows}`;
}

// The statement's transactions go into the account like texts do, but they never move its balance (the
// statement's own balance is set above). A row that a text or alert e-mail already brought in is that same
// payment, matched as findTwin says, so it is counted once; importing the same statement again adds nothing.
function statementRows(r, acc, meta, applied) {
  if (!r.txns?.length) return '';
  const k = bankKey(acc.bank);
  let added = 0, same = 0;
  const sm = { ...meta, source: 'statement' };
  for (const x of r.txns) {
    const row = {
      key: 'st' + smsKey(`${k}|${acc.account}|${x.date}|${x.cr ? 'in' : 'out'}|${x.amount}|${x.balance}|${x.ref || ''}`),
      date: x.date, amount: x.amount, desc: x.desc, cat: x.cat, cr: !!x.cr, via: x.via, bank: acc.bank, last4: acc.account, ref: x.ref,
    };
    if (store.all('spends').some((y) => y.key === row.key || (y.twinKeys || []).includes(row.key))) { same++; continue; }
    const twin = findTwin(row, row.date, sm, row.cr);
    if (twin) { mergeTwin(twin, row, sm, applied); same++; continue; }
    upsert('spends', (y) => y.key === row.key, { ...row, source: 'statement', docId: meta.docId }, applied);
    added++;
  }
  return `; ${added} transaction${added === 1 ? '' : 's'} added${same ? `, ${same} already saved` : ''}`;
}

const accName = (r) => (r.last4 ? `${r.bank || 'account'} ••${r.last4}` : r.bank || '');
const balNote = (acc, date) => (acc?.value != null && acc.asOf === date && acc.balFrom === 'text' ? `; balance ${inr(acc.value, { dec: true })}` : '');

// ---------- the same payment from two places ----------
// A payment often reaches Kosh twice: as a bank text and as the bank's alert e-mail (and a card spend a third
// time, as a line in the card's statement; insights.txnsAll counts those once). The text and the e-mail are
// worded differently, so they are matched on what they share: money in or out, the amount, the day (one day
// apart at most), the account or card ending and the bank where both say, and the bank's reference number
// where both have one. Only a record from another source matches, and each record matches one from each
// other source at most, so two equal payments on one day stay two. Two texts never match each other.
const GENERIC = new Set(['upi payment', 'card spend', 'money in', 'cash withdrawal']);
const generic = (d) => !d || GENERIC.has(lc(d));
function endingsFit(a, b) {
  if (!a || !b) return true;
  return sameEnding(a, b);
}
// A record that already took this text, e-mail or statement row in (its key is kept on the record it joined).
const joined = (key) => (key ? store.all('spends').find((x) => (x.twinKeys || []).includes(key)) : null);
function findTwin(r, date, meta, cr) {
  const done = joined(r.key);
  if (done) return done;
  if (!meta.source) return null;
  const k = bankKey(r.bank);
  const fit = store.all('spends').filter((x) => !!x.cr === cr && x.key !== r.key && x.source && x.source !== meta.source
    && !(x.twinFrom || []).includes(meta.source)
    && x.amount === r.amount && Math.abs(diffDays(x.date, date) ?? 99) <= 1
    && endingsFit(x.last4, r.last4) && (x.last4 || r.last4 || (k && bankKey(x.bank) === k))
    && (!k || !bankKey(x.bank) || bankKey(x.bank) === k)
    && (!x.ref || !r.ref || x.ref === r.ref));
  if (fit.length <= 1) return fit[0] || null;
  // More than one could be it: the same reference, then the same day, then the same payee.
  return fit.find((x) => x.ref && x.ref === r.ref) || fit.find((x) => x.date === date && squash(x.desc) === squash(r.desc))
    || fit.find((x) => x.date === date) || fit[0];
}
// Keep one record, with the most each source told: a payee's name over "UPI payment", the longer ending,
// the bank, the reference. Undo puts the record back as it was.
function mergeTwin(twin, r, meta, applied) {
  if ((twin.twinKeys || []).includes(r.key)) return twin; // the same one again: nothing new
  const part = { twinFrom: [...new Set([...(twin.twinFrom || []), meta.source])], twinKeys: r.key ? [...(twin.twinKeys || []), r.key] : twin.twinKeys };
  if (generic(twin.desc) && !generic(r.desc)) { part.desc = r.desc; if (!twin.cr && twin.cat !== 'transfer' && r.cat) part.cat = r.cat; }
  // A statement cuts names short ("RAVI KUMA"): the full name from a text or e-mail wins.
  else if (!generic(r.desc) && squash(r.desc).length > squash(twin.desc).length && squash(r.desc).startsWith(squash(twin.desc))) part.desc = r.desc;
  if (r.last4 && (!twin.last4 || (digits(r.last4).length > digits(twin.last4).length && sameEnding(twin.last4, r.last4)))) part.last4 = r.last4;
  if (!twin.bank && r.bank) { part.bank = r.bank; part.issuerId = r.issuerId; }
  if (!twin.ref && r.ref) part.ref = r.ref;
  const prev = Object.fromEntries(Object.keys(part).map((k) => [k, twin[k]]));
  const o = store.put('spends', { ...twin, ...part });
  applied.push({ col: 'spends', id: o.id, created: false, prev });
  // A balance only one of them gave still brings the account up to date (the amount is not moved twice).
  if (r.balance != null && !o.cardId) moveBalance({ ...r, last4: o.last4, bank: o.bank, date: r.date || o.date }, meta, applied, 0);
  return o;
}

// ---------- one spend from a bank or card alert (SMS) ----------
function applySpend(r, meta, applied) {
  const cardId = r.via === 'card' ? matchCard(r.issuerId, r.last4)?.id : undefined;
  const date = r.date || meta.date || today();
  const twin = findTwin(r, date, meta, false);
  if (twin) {
    const o = mergeTwin(twin, r, meta, applied);
    return `${inr(o.amount, { dec: true })} at ${o.desc} was already saved`;
  }
  const [o] = upsert('spends', (x) => x.key === r.key, {
    key: r.key, date, amount: r.amount, desc: r.desc, cat: r.cat || 'other', cr: false, upi: r.upi,
    via: r.via, issuerId: r.issuerId, bank: r.bank, last4: r.last4, cardId, available: r.available, ref: r.ref, source: meta.source, docId: meta.docId,
  }, applied);
  const acc = cardId ? null : moveBalance({ ...r, date }, meta, applied, -r.amount);
  const where = cardId ? `card ••${r.last4}` : accName(r);
  return `${inr(o.amount, { dec: true })} at ${o.desc}${where ? ' · ' + where : ''}, ${fmtDate(o.date)}${balNote(acc, date)}`;
}

// ---------- money into a bank account (SMS) ----------
function applyCredit(r, meta, applied) {
  const date = r.date || meta.date || today();
  const twin = findTwin(r, date, meta, true);
  if (twin) {
    const o = mergeTwin(twin, r, meta, applied);
    return `${inr(o.amount, { dec: true })} from ${o.desc} was already saved`;
  }
  const [o] = upsert('spends', (x) => x.key === r.key, {
    key: r.key, date, amount: r.amount, desc: r.desc, cat: 'income', cr: true, via: r.via, issuerId: r.issuerId, bank: r.bank,
    last4: r.last4, ref: r.ref, source: meta.source, docId: meta.docId,
  }, applied);
  const acc = moveBalance({ ...r, date }, meta, applied, r.amount);
  return `${inr(o.amount, { dec: true })} in from ${o.desc}${r.last4 ? ' · ' + accName(r) : ''}, ${fmtDate(o.date)}${balNote(acc, date)}`;
}

// ---------- a balance-only text ----------
function applyBalanceText(r, meta, applied) {
  const acc = moveBalance({ ...r, date: r.date || meta.date || today() }, meta, applied, 0);
  if (!acc) return `${accName(r)} balance ${inr(r.balance, { dec: true })}; add the account in Investments to keep it`;
  return `${acc.name}: ${inr(acc.value, { dec: true })}`;
}

// ---------- transfers between your own accounts ----------
// Money out of one of your accounts and the same amount into another of yours within a day is one transfer,
// not spending and not income. Both texts reached your phone, so both accounts are yours. Pairs are made only
// when each side has exactly one match, so two equal payments on one day stay as they are.
const OWN = new Set(['account', 'upi']);
const isOut = (x) => !x.cr && !x.cardId && OWN.has(x.via) && x.last4;
const isIn = (x) => x.cr && x.last4;
const otherAccount = (a, b) => !sameEnding(a.last4, b.last4) || (bankKey(a.bank) && bankKey(b.bank) && bankKey(a.bank) !== bankKey(b.bank));
const near = (a, b) => a.amount === b.amount && Math.abs(diffDays(a.date, b.date) ?? 99) <= 1 && otherAccount(a, b);

export function pairTransfers() {
  const spends = store.all('spends');
  const byId = new Map(spends.map((x) => [x.id, x]));
  let unpaired = 0, paired = 0;
  // A pair whose other half was deleted or undone goes back to what it was.
  for (const x of spends) {
    if (x.transferWith && !byId.has(x.transferWith)) {
      byId.set(x.id, store.put('spends', { ...x, cat: x.catWas || (x.cr ? 'income' : 'other'), transferWith: undefined, catWas: undefined }));
      unpaired++;
    }
  }
  const free = () => [...byId.values()].filter((x) => !x.transferWith);
  const ins = free().filter(isIn);
  for (const c of ins) {
    const outs = free().filter((d) => isOut(d) && near(d, c));
    if (outs.length !== 1) continue;
    const d = outs[0];
    if (free().filter((x) => isIn(x) && near(d, x)).length !== 1) continue;
    byId.set(d.id, store.put('spends', { ...d, catWas: d.cat, cat: 'transfer', transferWith: c.id }));
    byId.set(c.id, store.put('spends', { ...c, catWas: c.cat, cat: 'transfer', transferWith: d.id }));
    paired++;
  }
  return { paired, unpaired };
}

const APPLY = { spend: applySpend, credit: applyCredit, balance: applyBalanceText, cc: applyCC, cas: applyCAS, epf: applyEPF, insurance: applyInsurance, loan: applyLoan, sub: applySub, offer: applyOffer, bank: applyBank };
export const canApply = (r) => !!(r && APPLY[r.kind]);

// Returns {summary, applied:[{col, id, created}]}
export function applyParsed(r, meta = {}) {
  if (!canApply(r)) throw new Error('Nothing to save from this document');
  const applied = [];
  let summary = APPLY[r.kind](r, meta, applied);
  if (r.kind === 'spend' || r.kind === 'credit' || (r.kind === 'bank' && r.txns?.length)) {
    pairTransfers();
    if (r.kind !== 'bank' && applied.some((a) => a.col === 'spends' && store.get('spends', a.id)?.transferWith)) summary += ' (a transfer between your own accounts)';
  }
  return { summary, applied };
}

// Remove what an import created (records it only updated stay as they are).
// Records it updated get back what the import changed where it noted that (bank balances).
export function undoApplied(applied = []) {
  let n = 0;
  for (const a of [...applied].reverse()) {
    if (a.created && store.get(a.col, a.id)) { store.del(a.col, a.id); n++; }
    else if (!a.created && a.prev && store.get(a.col, a.id)) store.patch(a.col, a.id, a.prev);
  }
  if (applied.some((a) => a.col === 'spends')) pairTransfers();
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
  if (r.kind === 'spend' || r.kind === 'credit') return r.amount != null && !!r.key;
  if (r.kind === 'balance') return r.balance != null && !!r.last4;
  if (r.kind === 'offer') return !!r.value;
  return (r.confidence || 0) >= 0.75;
}
