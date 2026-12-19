// Numbers derived from saved records, shared by every page: card dues, net worth, spending, recurring charges, alerts.
import * as store from './store.js';
import { loanStatus, fdValue } from './fin.js';
import { today, addMonths, addDays, rollForward, perMonth, sum, by, diffDays } from './util.js';
import { subMerchant } from './data/categories.js';
import { issuerById } from './data/catalog.js';

// ---------- cards ----------
export const stmtsFor = (cardId) => store.all('stmts').filter((s) => s.cardId === cardId).sort(by((s) => s.statementDate || '', -1));
export const latestStmt = (cardId) => stmtsFor(cardId)[0] || null;
export const openCards = () => store.all('cards').filter((c) => !c.closed).sort(by((c) => c.createdAt || 0));

export function cardInfo(card, t = today()) {
  const st = latestStmt(card.id);
  const limit = Number(card.limit || st?.creditLimit) || null;
  const total = st ? Number(st.totalDue) || 0 : 0;
  const dueDate = st?.dueDate || null;
  const daysLeft = dueDate ? diffDays(t, dueDate) : null;
  // A bill long past its due date with no newer statement was most likely paid; the next statement settles it.
  const stale = !!st && !st.paid && daysLeft != null && daysLeft < -45;
  const due = st && !st.paid && !stale ? Math.max(0, total) : 0;
  const used = st && limit && st.availableLimit != null ? Math.max(0, limit - Number(st.availableLimit)) : stale ? 0 : total;
  const util = limit && !stale ? (Math.max(0, used) / limit) * 100 : null;
  const state = !st ? 'none' : st.paid || total <= 0 ? 'paid' : stale ? 'stale' : daysLeft == null ? 'open' : daysLeft < 0 ? 'overdue' : daysLeft <= 5 ? 'soon' : 'open';
  return { st, limit, total, due, used, util, dueDate, daysLeft, state, color: card.color || issuerById(card.issuerId).color };
}

// ---------- holdings & net worth ----------
export const HOLDING_KINDS = [
  { value: 'mf', label: 'Mutual fund' }, { value: 'stock', label: 'Stock or ETF' }, { value: 'fd', label: 'Fixed deposit' },
  { value: 'bond', label: 'Bond' }, { value: 'ppf', label: 'PPF' }, { value: 'nps', label: 'NPS' }, { value: 'gold', label: 'Gold' },
  { value: 'bank', label: 'Savings account' }, { value: 'cash', label: 'Cash' }, { value: 'property', label: 'Property' }, { value: 'other', label: 'Other' },
];
export const kindLabel = (k) => (HOLDING_KINDS.find((x) => x.value === k) || { label: 'Other' }).label;

export function holdingValue(h, t = today()) {
  if (h.kind === 'fd' && h.principal) return fdValue(h, t);
  if (h.units != null && h.nav != null && (h.kind === 'mf' || h.kind === 'stock')) return Number(h.units) * Number(h.nav);
  return Number(h.value) || 0;
}

// Six fixed groups so the allocation bar always uses the same colour for the same thing.
export const GROUPS = [
  { id: 'mf', label: 'Mutual funds', color: 'var(--c1)' },
  { id: 'stock', label: 'Stocks', color: 'var(--c2)' },
  { id: 'fixed', label: 'Deposits & bonds', color: 'var(--c3)' },
  { id: 'retire', label: 'EPF, PPF & NPS', color: 'var(--c4)', ink: '#0b0b0b' },
  { id: 'bank', label: 'Bank & cash', color: 'var(--c5)' },
  { id: 'other', label: 'Property, gold & other', color: 'var(--c6)' },
];
export const groupOf = (kind) =>
  kind === 'mf' ? 'mf' : kind === 'stock' ? 'stock' : kind === 'fd' || kind === 'bond' ? 'fixed'
    : kind === 'ppf' || kind === 'nps' ? 'retire' : kind === 'bank' || kind === 'cash' ? 'bank' : 'other';

// Investments in the everyday sense: not savings accounts, cash or a home.
export const isInvestment = (h) => !['bank', 'cash', 'property'].includes(h.kind);

export function epfBalance(e) {
  const pass = (Number(e.employee) || 0) + (Number(e.employer) || 0);
  if (e.total != null && (!e.asOf || (e.totalAsOf && e.totalAsOf >= e.asOf))) return { value: Number(e.total), asOf: e.totalAsOf || null };
  return { value: pass, asOf: e.asOf || null };
}
export function epfTotal() {
  const list = store.all('epf');
  return { value: sum(list, (e) => epfBalance(e).value), pension: sum(list, (e) => e.pension), count: list.length };
}

export function netWorth(t = today()) {
  const g = Object.fromEntries(GROUPS.map((x) => [x.id, 0]));
  for (const h of store.all('holdings')) g[groupOf(h.kind)] += holdingValue(h, t);
  g.retire += epfTotal().value;
  const loans = store.all('loans').filter((l) => !l.closed).map((l) => ({ loan: l, s: loanStatus(l, t) }));
  const loanOut = sum(loans, (x) => x.s.outstanding);
  const cardDue = sum(openCards(), (c) => cardInfo(c, t).due);
  const assets = sum(Object.values(g));
  return {
    groups: GROUPS.map((x) => ({ ...x, value: g[x.id] })), assets, loanOut, cardDue, owed: loanOut + cardDue,
    total: assets - loanOut - cardDue, loans,
  };
}

// ---------- spending (card statements and bank texts) ----------
const NOT_SPEND = new Set(['payment', 'transfer', 'investment', 'income']);
// The last day each card's imported statements cover: spends from bank texts up to then are already in them.
function coveredTill() {
  const m = new Map();
  for (const s of store.all('stmts')) {
    if (!s.txns || !s.txns.length) continue;
    const d = s.periodTo || s.statementDate;
    if (d && (!m.get(s.cardId) || d > m.get(s.cardId))) m.set(s.cardId, d);
  }
  return m;
}
// The saved card a card spend was made on: same ending, and the same bank where both say.
export function matchCard(issuerId, last4) {
  if (!last4) return null;
  const cards = store.all('cards').filter((c) => c.last4 && String(c.last4).slice(-4) === String(last4).slice(-4));
  return cards.find((c) => !issuerId || !c.issuerId || c.issuerId === issuerId || c.issuerId === 'other') || null;
}
// A card spend saved before its card was added has no card yet: find it now, so the card's statement covers it.
const cardOf = (x) => x.cardId || (x.via === 'card' && x.last4 ? matchCard(x.issuerId, x.last4)?.id : undefined);

// Every transaction once: card statement lines, plus spends and money-in from texts and alert e-mails that no
// imported statement covers yet. The same spend as a text and as an alert e-mail is saved once (see ingest).
export function txnsAll() {
  const out = [];
  for (const s of store.all('stmts')) for (const x of s.txns || []) if (x && x.date) out.push({ ...x, cardId: s.cardId, stmtId: s.id });
  const till = coveredTill();
  for (const x of store.all('spends')) {
    const cardId = cardOf(x);
    if (!x.date || (cardId && till.has(cardId) && x.date <= till.get(cardId))) continue;
    out.push({ ...x, cardId, fromSms: true });
  }
  return out;
}
// Spends on a card that bank texts reported after its last imported statement.
export function cardSpendsSinceBill(cardId) {
  const till = coveredTill().get(cardId);
  return store.all('spends').filter((x) => cardOf(x) === cardId && x.date && (!till || x.date > till)).sort(by((x) => x.date, -1));
}
const spendValue = (x) => (NOT_SPEND.has(x.cat) ? 0 : x.cr ? -x.amount : x.amount);

export function spendByMonth(months = 6, t = today()) {
  const first = t.slice(0, 7) + '-01';
  const keys = [];
  for (let i = months - 1; i >= 0; i--) keys.push(addMonths(first, -i).slice(0, 7));
  const m = new Map(keys.map((k) => [k, 0]));
  for (const x of txnsAll()) {
    const k = x.date.slice(0, 7);
    if (m.has(k)) m.set(k, m.get(k) + spendValue(x));
  }
  return keys.map((k) => ({ month: k, value: Math.max(0, m.get(k)) }));
}

export function spendByCat(from, to = today(), cardId = null) {
  const m = new Map();
  for (const x of txnsAll()) {
    if (x.date < from || x.date > to || (cardId && x.cardId !== cardId)) continue;
    const v = spendValue(x);
    if (!v) continue;
    m.set(x.cat || 'other', (m.get(x.cat || 'other') || 0) + v);
  }
  return [...m.entries()].filter(([, v]) => v > 0).map(([cat, value]) => ({ cat, value })).sort(by((r) => r.value, -1));
}

// ---------- subscriptions ----------
export const activeSubs = () => store.all('subs').filter((s) => s.active !== false);
export const subsMonthly = () => sum(activeSubs(), (s) => perMonth(s.amount, s.cycle));
export const nextRenewal = (s, t = today()) => (s.nextRenewal ? rollForward(s.nextRenewal, s.cycle || 'monthly', t) : null);

// Merchants that look like subscriptions in card statements but are not tracked yet.
export function recurring() {
  const have = new Set(store.all('subs').map((s) => String(s.name || '').toLowerCase()));
  const m = new Map();
  for (const x of txnsAll()) {
    if (x.cr) continue;
    const sm = subMerchant(x.desc);
    if (!sm || have.has(sm.name.toLowerCase())) continue;
    const e = m.get(sm.name) || { name: sm.name, cycle: sm.cycle, count: 0, last: null, amount: 0, cardId: null };
    e.count++;
    if (!e.last || x.date > e.last) { e.last = x.date; e.amount = x.amount; e.cardId = x.cardId; }
    m.set(sm.name, e);
  }
  return [...m.values()].sort(by((e) => e.last, -1));
}

// ---------- insurance ----------
const FREQ_CYCLE = { yearly: 'yearly', halfyearly: 'halfyearly', quarterly: 'quarterly', monthly: 'monthly' };
export function policyNext(p, t = today()) {
  const d = p.nextDue || p.end;
  if (!d) return null;
  if (d >= t || !FREQ_CYCLE[p.frequency]) return d;
  // a renewal date in the past: roll forward only while the policy is still running
  const next = rollForward(d, FREQ_CYCLE[p.frequency], t);
  return p.end && p.end < t && p.type !== 'term' && p.type !== 'life' ? d : next;
}

// ---------- alerts ----------
export function alerts(t = today()) {
  const out = [];
  for (const c of openCards()) {
    const i = cardInfo(c, t);
    const name = `${c.issuer || ''} ${c.name || 'card'}`.trim();
    if (i.state === 'overdue') out.push({ tone: 'bad', icon: 'alert', text: `${name} bill was due ${-i.daysLeft} days ago`, href: `#card-${c.id}` });
    if (i.util != null && i.util >= 30 && i.state !== 'paid') {
      out.push({ tone: i.util >= 60 ? 'serious' : 'warn', icon: 'percent', text: `${name} is ${Math.round(i.util)}% used. Under 30% helps your credit score.`, href: `#card-${c.id}` });
    }
  }
  for (const p of store.all('policies')) {
    const d = policyNext(p, t);
    if (!d) continue;
    const n = diffDays(t, d);
    const name = p.plan || `${p.insurer || ''} ${p.type || ''} policy`.trim();
    if (n < 0 && n > -60) out.push({ tone: 'bad', icon: 'shield', text: `${name} renewal date passed. Check it has not lapsed.`, href: '#insurance' });
    else if (n >= 0 && n <= 30) out.push({ tone: 'warn', icon: 'shield', text: `${name} renews in ${n} days`, href: '#insurance' });
  }
  const epf = store.all('epf');
  if (epf.length) {
    const newest = epf.map((e) => epfBalance(e).asOf).filter(Boolean).sort().pop();
    if (newest && diffDays(newest, t) > 400) out.push({ tone: 'info', icon: 'landmark', text: 'Your EPF balance is over a year old. Import a fresh passbook.', href: '#epf' });
  }
  const cas = store.all('holdings').filter((h) => h.source === 'cas').map((h) => h.asOf).filter(Boolean).sort().pop();
  if (cas && diffDays(cas, t) > 100) out.push({ tone: 'info', icon: 'trend', text: 'Your mutual fund statement is over 3 months old.', href: '#invest' });
  return out;
}

export const soon = (d, days = 30, t = today()) => d && d >= t && d <= addDays(t, days);
