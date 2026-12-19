// Everything with a date and an amount: card bills, EMIs, premiums, renewals, deposits maturing.
import * as store from './store.js';
import { loanStatus, amortize } from './fin.js';
import { today, addDays, addMonths, nextOnDay, diffDays, by, CYCLES } from './util.js';
import { openCards, cardInfo, activeSubs, nextRenewal, policyNext } from './insights.js';

const LOAN_LABEL = { home: 'home loan', car: 'car loan', personal: 'personal loan', education: 'education loan', gold: 'gold loan', other: 'loan' };
export const loanName = (l) => `${l.lender || 'Loan'} ${LOAN_LABEL[l.type] || 'loan'}`.trim();
export const cardName = (c) => `${c.issuer && c.issuer !== 'Other' ? c.issuer + ' ' : ''}${c.name || 'card'}`.trim();
export const policyName = (p) => p.plan || `${p.insurer || ''} ${p.type || ''} policy`.trim();

// Upcoming (and recently missed) items within `days`.
export function agenda({ days = 45, back = 30, t = today() } = {}) {
  const to = addDays(t, days), from = addDays(t, -back);
  const out = [];
  const add = (x) => {
    if (!x.date || x.date < from || x.date > to) return;
    const n = diffDays(t, x.date);
    out.push({ ...x, days: n, state: x.done ? 'done' : n < 0 ? 'overdue' : n === 0 ? 'today' : n <= 5 ? 'soon' : 'later' });
  };
  for (const c of openCards()) {
    const i = cardInfo(c, t);
    if (i.st && !i.st.paid && i.total > 0 && i.dueDate && i.state !== 'stale') {
      add({ key: 'card-' + c.id, kind: 'card', icon: 'card', date: i.dueDate, amount: i.total, min: i.st.minDue, title: `${cardName(c)} bill`, href: `#card-${c.id}`, ref: { col: 'stmts', id: i.st.id } });
    } else if (c.dueDay && (!i.st || diffDays(i.st.statementDate, t) > 35)) {
      add({ key: 'card-' + c.id, kind: 'card', icon: 'card', date: nextOnDay(c.dueDay, t), amount: null, estimate: true, title: `${cardName(c)} bill`, href: `#card-${c.id}` });
    }
  }
  for (const l of store.all('loans')) {
    if (l.closed) continue;
    const s = loanStatus(l, addDays(t, -1));
    if (s.nextDate) add({ key: 'loan-' + l.id, kind: 'emi', icon: 'landmark', date: s.nextDate, amount: s.emi, title: `${loanName(l)} EMI`, href: `#loan-${l.id}` });
  }
  for (const p of store.all('policies')) {
    const d = policyNext(p, t);
    if (d) add({ key: 'pol-' + p.id, kind: 'premium', icon: 'shield', date: d, amount: p.premium, title: `${policyName(p)} ${p.frequency === 'single' ? 'ends' : 'renewal'}`, href: '#insurance' });
  }
  for (const s of activeSubs()) {
    const d = nextRenewal(s, t);
    if (d) add({ key: 'sub-' + s.id, kind: 'sub', icon: 'repeat', date: d, amount: s.amount, title: `${s.name} renews`, href: '#subs' });
  }
  for (const h of store.all('holdings')) {
    if (h.kind === 'fd' && h.maturity) add({ key: 'fd-' + h.id, kind: 'fd', icon: 'building', date: h.maturity, amount: null, title: `${h.name || 'Fixed deposit'} matures`, href: '#invest' });
  }
  return out.sort(by((x) => x.date));
}

// Every occurrence over the next `months`, for the calendar file.
export function occurrences({ months = 12, t = today() } = {}) {
  const end = addMonths(t, months);
  const out = [];
  const push = (x) => { if (x.date && x.date >= t && x.date <= end) out.push(x); };
  for (const c of openCards()) {
    const i = cardInfo(c, t);
    const first = i.st && !i.st.paid && i.dueDate && i.dueDate >= t ? i.dueDate : null;
    if (first) push({ uid: `card-${c.id}-${first}`, date: first, title: `Pay ${cardName(c)} bill`, amount: i.total });
    if (c.dueDay) {
      for (let k = 0, d = nextOnDay(c.dueDay, first ? addDays(first, 20) : t); d && d <= end && k < 14; k++, d = nextOnDay(c.dueDay, addDays(d, 20))) {
        push({ uid: `card-${c.id}-${d}`, date: d, title: `Pay ${cardName(c)} bill`, amount: null });
      }
    }
  }
  for (const l of store.all('loans')) {
    if (l.closed) continue;
    const e = loanStatus(l, t).emi;
    for (const r of amortize(l).rows) if (r.date >= t && r.date <= end) push({ uid: `loan-${l.id}-${r.date}`, date: r.date, title: `${loanName(l)} EMI`, amount: e });
  }
  for (const p of store.all('policies')) {
    let d = policyNext(p, t);
    const step = CYCLES[p.frequency];
    for (let k = 0; d && d <= end && k < 14; k++) {
      push({ uid: `pol-${p.id}-${d}`, date: d, title: `${policyName(p)} premium`, amount: p.premium });
      if (!step || p.frequency === 'single') break;
      d = addMonths(d, step);
    }
  }
  for (const s of activeSubs()) {
    let d = nextRenewal(s, t);
    for (let k = 0; d && d <= end && k < 60; k++) {
      push({ uid: `sub-${s.id}-${d}`, date: d, title: `${s.name} renews`, amount: s.amount });
      d = s.cycle === 'weekly' ? addDays(d, 7) : addMonths(d, CYCLES[s.cycle] || 1);
    }
  }
  for (const h of store.all('holdings')) if (h.kind === 'fd' && h.maturity) push({ uid: `fd-${h.id}`, date: h.maturity, title: `${h.name || 'Fixed deposit'} matures`, amount: null });
  return out.sort(by((x) => x.date));
}
