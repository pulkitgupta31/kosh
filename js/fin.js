// Finance maths: EMI and amortisation, fixed deposits, EPF projection.
import { addMonths, today, toDate, diffDays, monthsBetween, round2 } from './util.js';

export function emi(P, annualRate, n) {
  P = Number(P) || 0; n = Number(n) || 0;
  const r = (Number(annualRate) || 0) / 1200;
  if (!P || !n) return 0;
  if (!r) return P / n;
  const f = Math.pow(1 + r, n);
  return (P * r * f) / (f - 1);
}

// Fill in a loan's start date when a statement gave only the balance. Returns a loan to schedule from.
//  - principal + rate + tenure + outstanding known: count EMIs already paid and back-date the start.
//  - only outstanding + rate + EMI known: schedule the remaining balance from the next due date.
export function loanBasis(loan) {
  if (loan.start || !loan.rate) return loan;
  const r = Number(loan.rate) / 1200;
  const B = Number(loan.outstanding);
  const next = loan.nextDue || addMonths(loan.outstandingAsOf || today(), 1);
  const P = Number(loan.principal) || 0, n = Number(loan.tenure) || 0;
  if (P && n && B >= 0 && B <= P) {
    const E = Number(loan.emi) || emi(P, loan.rate, n);
    const k = Math.round(Math.log((E - r * B) / (E - r * P)) / Math.log(1 + r));
    if (isFinite(k) && k >= 0 && k < n) return { ...loan, emi: E, start: addMonths(next, -k) };
  }
  const E = Number(loan.emi);
  if (B > 0 && E > r * B) {
    const left = Math.ceil(-Math.log(1 - (r * B) / E) / Math.log(1 + r));
    return { ...loan, principal: B, tenure: left, start: next, partial: true, originalPrincipal: P || null };
  }
  return { ...loan, start: next };
}

// Month-by-month schedule. prepayments: [{date, amount}] reduce principal (tenure shrinks, EMI stays).
export function amortize(loan0, { extra = null } = {}) {
  const loan = loanBasis(loan0);
  const P = Number(loan.principal) || 0;
  const rate = Number(loan.rate) || 0;
  const n = Number(loan.tenure) || 0;
  const start = loan.start || today();
  const pay = Number(loan.emi) || emi(P, rate, n);
  const r = rate / 1200;
  const pre = [...(loan.prepayments || []), ...(extra ? [extra] : [])]
    .filter((p) => p && p.amount > 0 && p.date)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const rows = [];
  let bal = P, k = 0, totalInterest = 0;
  while (bal > 0.5 && k < 720) {
    const date = addMonths(start, k);
    const interest = bal * r;
    let principal = Math.min(pay - interest, bal);
    if (principal <= 0) principal = Math.min(bal, pay); // degenerate input: avoid infinite loop
    bal -= principal;
    totalInterest += interest;
    let prepay = 0;
    while (pre.length && pre[0].date <= date) {
      const p = pre.shift();
      const amt = Math.min(bal, Number(p.amount) || 0);
      bal -= amt;
      prepay += amt;
    }
    rows.push({ n: k + 1, date, emi: principal + interest, interest, principal, prepay, balance: Math.max(bal, 0) });
    k++;
  }
  return { rows, totalInterest, emi: pay, end: rows.length ? rows[rows.length - 1].date : start };
}

export function loanStatus(loan0, asOf = today()) {
  const loan = loanBasis(loan0);
  const sch = amortize(loan);
  const past = sch.rows.filter((r) => r.date <= asOf);
  const lastRow = past[past.length - 1];
  let outstanding = lastRow ? lastRow.balance : Number(loan.principal) || 0;
  if (loan.outstanding != null && loan.outstandingAsOf && loan.outstandingAsOf >= (lastRow?.date || '')) {
    outstanding = Number(loan.outstanding);
  }
  const interestPaid = past.reduce((a, r) => a + r.interest, 0);
  const next = sch.rows.find((r) => r.date > asOf);
  const remaining = sch.rows.length - past.length;
  const interestLeft = sch.totalInterest - interestPaid;
  const P = Number(loan.partial ? loan.originalPrincipal : loan.principal) || 0;
  return {
    partial: !!loan.partial,
    emi: sch.emi,
    outstanding: Math.max(0, outstanding),
    interestPaid,
    interestLeft: Math.max(0, interestLeft),
    totalInterest: sch.totalInterest,
    paidCount: past.length,
    remaining,
    nextDate: next?.date || null,
    end: sch.end,
    repaidPct: P ? Math.max(0, ((P - outstanding) / P) * 100) : 0,
    closed: remaining === 0 && sch.rows.length > 0,
    schedule: sch.rows,
  };
}

// What a one-time prepayment today would save.
export function prepayImpact(loan, amount, asOf = today()) {
  const base = amortize(loan);
  const withPre = amortize(loan, { extra: { date: asOf, amount: Number(amount) || 0 } });
  return {
    interestSaved: Math.max(0, base.totalInterest - withPre.totalInterest),
    monthsSaved: Math.max(0, base.rows.length - withPre.rows.length),
    newEnd: withPre.end,
  };
}

export function yearlySplit(schedule) {
  const m = new Map();
  for (const r of schedule) {
    const y = r.date.slice(0, 4);
    const e = m.get(y) || { year: y, principal: 0, interest: 0 };
    e.principal += r.principal + (r.prepay || 0);
    e.interest += r.interest;
    m.set(y, e);
  }
  return [...m.values()];
}

// Cumulative FD value with quarterly compounding (Indian bank default), capped at maturity.
export function fdValue({ principal, rate, start, maturity, compounding = 4 }, asOf = today()) {
  const P = Number(principal) || 0;
  if (!P || !start) return P;
  const end = maturity && maturity < asOf ? maturity : asOf;
  const days = Math.max(0, diffDays(start, end) || 0);
  const t = days / 365;
  return round2(P * Math.pow(1 + (Number(rate) || 0) / 100 / compounding, compounding * t));
}

// EPF: wage ceiling ₹15,000 for EPS. Employee 12% to EPF; employer 12% split 8.33% EPS (max ₹1,250) + rest to EPF.
export function epfMonthly(basic) {
  basic = Number(basic) || 0;
  const employee = Math.round(basic * 0.12);
  const eps = Math.round(Math.min(basic, 15000) * 0.0833);
  const employer = Math.max(0, Math.round(basic * 0.12) - eps);
  return { employee, employer, eps };
}

// Project an EPF balance from its as-of date to today: monthly contributions + interest at `rate`.
export function epfProject({ balance, asOf, basic, rate = 8.25 }, to = today()) {
  const B = Number(balance) || 0;
  if (!asOf) return { projected: B, months: 0, interest: 0, contributions: 0 };
  const months = Math.max(0, monthsBetween(asOf, to));
  const { employee, employer } = epfMonthly(basic);
  const r = (Number(rate) || 0) / 1200;
  let bal = B, interest = 0, contributions = 0;
  for (let i = 0; i < months; i++) {
    const it = bal * r;
    interest += it;
    bal += employee + employer;
    contributions += employee + employer;
  }
  // EPFO credits interest yearly; show it as accrued but not yet credited.
  return { projected: bal + interest, months, interest, contributions };
}

export function age(dob, at = today()) {
  const d = toDate(dob), t = toDate(at);
  if (!d || !t) return null;
  let a = t.getFullYear() - d.getFullYear();
  if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) a--;
  return a;
}
