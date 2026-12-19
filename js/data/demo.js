// Sample data for "Explore with sample data". Fictional person, shown with a banner, never saved.
import { today, addDays, addMonths, round2, toDate } from '../util.js';
import { categorize } from './categories.js';
import { emi } from '../fin.js';

// Small deterministic random generator so the sample looks the same on every visit.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const MERCHANTS = [
  ['SWIGGY BANGALORE', 180, 900], ['ZOMATO LTD', 200, 850], ['BIGBASKET', 600, 3200], ['BLINKIT', 150, 1200],
  ['AMAZON PAY INDIA', 300, 6000], ['FLIPKART INTERNET', 400, 5000], ['MYNTRA DESIGNS', 700, 3500], ['UBER INDIA', 120, 650],
  ['OLA CABS', 110, 500], ['HP PETROL PUMP', 1500, 3500], ['BESCOM ELECTRICITY', 900, 2600], ['AIRTEL PREPAID', 299, 999],
  ['APOLLO PHARMACY', 150, 1800], ['BOOKMYSHOW', 300, 1400], ['STARBUCKS COFFEE', 250, 700], ['MAKEMYTRIP', 3000, 14000],
  ['DECATHLON SPORTS', 800, 4000], ['CULT.FIT', 999, 1999],
];
const pick = (r, a) => a[Math.floor(r() * a.length)];
const amt = (r, lo, hi) => round2(lo + r() * (hi - lo));

function statements(card, r, t, months = 6) {
  const out = [];
  const bill = card.billDay;
  // the most recent statement date on/before today
  let d = toDate(t);
  if (d.getDate() < bill) d.setMonth(d.getMonth() - 1);
  d.setDate(bill);
  let last = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(bill).padStart(2, '0')}`;
  let prevTotal = 0;
  for (let k = 0; k < months; k++) {
    const sd = addMonths(last, -k);
    const from = addDays(addMonths(sd, -1), 1);
    const txns = [];
    const n = 9 + Math.floor(r() * 7);
    for (let i = 0; i < n; i++) {
      const [desc, lo, hi] = pick(r, card.mix || MERCHANTS);
      const day = addDays(from, Math.floor(r() * 29));
      txns.push({ date: day > sd ? sd : day, desc, amount: amt(r, lo, hi), cr: false, cat: categorize(desc) });
    }
    for (const s of card.subs || []) txns.push({ date: addDays(from, s[2]), desc: s[0], amount: s[1], cr: false, cat: categorize(s[0]) });
    txns.sort((a, b) => (a.date < b.date ? -1 : 1));
    out.push({ sd, from, txns });
  }
  // payments of the previous bill appear in the next statement
  const res = [];
  for (let k = out.length - 1; k >= 0; k--) {
    const s = out[k];
    if (prevTotal) s.txns.unshift({ date: addDays(s.from, 8), desc: 'PAYMENT RECEIVED - THANK YOU', amount: prevTotal, cr: true, cat: 'payment' });
    const total = round2(s.txns.filter((x) => !x.cr).reduce((a, x) => a + x.amount, 0));
    const due = addDays(s.sd, card.dueGap);
    res.push({
      id: `s-${card.id}-${s.sd}`, cardId: card.id, statementDate: s.sd, periodFrom: s.from, periodTo: s.sd, dueDate: due,
      totalDue: total, minDue: round2(Math.max(200, total * 0.05)), creditLimit: card.limit, availableLimit: round2(card.limit - total),
      txns: s.txns, paid: k > 0 || (card.paidLatest ?? false), source: 'sample',
    });
    prevTotal = total;
  }
  return res;
}

export function demoData(t = today()) {
  const r = rng(20261219);
  const cards = [
    { id: 'c1', issuerId: 'hdfc', issuer: 'HDFC Bank', name: 'Millennia', catalogId: 'hdfc-millennia', network: 'Visa', last4: '4821', limit: 250000, billDay: 18, dueGap: 20, subs: [['NETFLIX.COM', 649, 3]] },
    { id: 'c2', issuerId: 'sbi', issuer: 'SBI Card', name: 'Cashback', catalogId: 'sbi-cashback', network: 'Visa', last4: '7310', limit: 180000, billDay: 2, dueGap: 20, paidLatest: false, subs: [['SPOTIFY INDIA', 119, 10], ['YOUTUBE PREMIUM GOOGLE', 149, 14]] },
    { id: 'c3', issuerId: 'axis', issuer: 'Axis Bank', name: 'ACE', catalogId: 'axis-ace', network: 'Visa', last4: '0937', limit: 120000, billDay: 25, dueGap: 18, paidLatest: true },
  ];
  const stmts = cards.flatMap((c) => statements(c, r, t));
  for (const c of cards) {
    const last = stmts.filter((s) => s.cardId === c.id).sort((a, b) => (a.statementDate < b.statementDate ? 1 : -1))[0];
    c.dueDay = toDate(last.dueDate).getDate();
    delete c.subs; delete c.dueGap; delete c.paidLatest;
  }
  const home = { id: 'l1', type: 'home', lender: 'HDFC Bank', account: '9876', principal: 4500000, rate: 8.5, tenure: 240, start: addMonths(t, -44).slice(0, 8) + '05', prepayments: [] };
  home.emi = round2(emi(home.principal, home.rate, home.tenure));
  const car = { id: 'l2', type: 'car', lender: 'ICICI Bank', account: '2231', principal: 600000, rate: 9.2, tenure: 60, start: addMonths(t, -16).slice(0, 8) + '10', prepayments: [] };
  car.emi = round2(emi(car.principal, car.rate, car.tenure));
  const navDate = addDays(t, -2);
  return {
    settings: {},
    cards,
    stmts,
    subs: [
      { id: 'u1', name: 'Netflix', amount: 649, cycle: 'monthly', nextRenewal: addDays(t, 6), cardId: 'c1', active: true },
      { id: 'u2', name: 'Spotify', amount: 119, cycle: 'monthly', nextRenewal: addDays(t, 13), cardId: 'c2', active: true },
      { id: 'u3', name: 'Amazon Prime', amount: 1499, cycle: 'yearly', nextRenewal: addDays(t, 71), active: true },
      { id: 'u4', name: 'iCloud+', amount: 75, cycle: 'monthly', nextRenewal: addDays(t, 2), active: true },
    ],
    policies: [
      { id: 'p1', insurer: 'HDFC Life', type: 'term', plan: 'Term plan', policyNo: 'SAMPLE-T-1001', sumInsured: 15000000, premium: 18420, frequency: 'yearly', start: addMonths(t, -30), end: addMonths(t, 360), nextDue: addDays(t, 24), nominee: 'Spouse' },
      { id: 'p2', insurer: 'Star Health', type: 'health', plan: 'Family floater', policyNo: 'SAMPLE-H-2002', sumInsured: 1000000, premium: 24312, frequency: 'yearly', start: addMonths(t, -9), end: addMonths(t, 3), nextDue: addMonths(t, 3) },
      { id: 'p3', insurer: 'ICICI Lombard', type: 'motor', plan: 'Car insurance', policyNo: 'SAMPLE-M-3003', sumInsured: 640000, premium: 13850, frequency: 'yearly', start: addMonths(t, -7), end: addMonths(t, 5), nextDue: addMonths(t, 5) },
    ],
    holdings: [
      { id: 'h1', kind: 'mf', name: 'Parag Parikh Flexi Cap Fund - Direct Growth', isin: 'INF879O01027', folio: '12345678', units: 2345.678, nav: 92.45, navDate, cost: 150000, source: 'cas', asOf: navDate },
      { id: 'h2', kind: 'mf', name: 'UTI Nifty 50 Index Fund - Direct Growth', isin: 'INF789F01XA0', folio: '55667788', units: 3120.4, nav: 171.32, navDate, cost: 420000, source: 'cas', asOf: navDate },
      { id: 'h3', kind: 'mf', name: 'HDFC Short Term Debt Fund - Direct Growth', isin: 'INF179K01VY8', folio: '99001122', units: 4100.0, nav: 33.18, navDate, cost: 120000, source: 'cas', asOf: navDate },
      { id: 'h4', kind: 'stock', name: 'Infosys', units: 40, nav: 1612.5, cost: 52000, source: 'manual' },
      { id: 'h5', kind: 'fd', name: 'SBI fixed deposit', principal: 200000, rate: 7.1, start: addMonths(t, -8), maturity: addMonths(t, 16), source: 'manual' },
      { id: 'h6', kind: 'ppf', name: 'PPF', value: 340000, asOf: addMonths(t, -1), source: 'manual' },
      { id: 'h7', kind: 'nps', name: 'NPS Tier I', value: 185000, asOf: addMonths(t, -1), source: 'manual' },
      { id: 'h8', kind: 'bank', name: 'HDFC Bank savings ••1122', bank: 'HDFC Bank', account: '1122', value: 86500, asOf: addDays(t, -3), source: 'manual' },
      { id: 'h9', kind: 'property', name: 'Flat in Pune (your estimate)', value: 7200000, cost: 5600000, asOf: addMonths(t, -2), source: 'manual' },
    ],
    epf: [
      {
        id: 'e1', uan: '100000000000', memberId: 'SAMPLE00000000000000', establishment: 'Sample Technologies Pvt Ltd', employee: 263600, employer: 94460, pension: 99750,
        asOf: addMonths(t, -1).slice(0, 8) + '15', basic: 50000,
        rows: Array.from({ length: 6 }, (_, i) => ({ month: addMonths(t, -6 + i).slice(0, 7), date: addMonths(t, -5 + i).slice(0, 8) + '15', wages: 50000, employee: 6000, employer: 4750, pension: 1250, dr: false })),
      },
    ],
    loans: [home, car],
    offers: [
      { id: 'o1', issuer: 'HDFC Bank', issuerId: 'hdfc', title: '10% off on Swiggy orders above ₹500 (sample)', value: '10% off', validTill: addDays(t, 12), category: 'food', source: 'sample' },
      { id: 'o2', issuer: 'Axis Bank', issuerId: 'axis', title: 'Flat ₹1,000 off on flights (sample)', value: 'Flat ₹1,000 off', validTill: addDays(t, 20), category: 'travel', source: 'sample' },
      { id: 'o3', issuer: 'SBI Card', issuerId: 'sbi', title: '5% cashback on electronics (sample)', value: '5% cashback', validTill: addDays(t, 5), category: 'online', source: 'sample' },
    ],
    docs: [],
    mail: [],
  };
}
