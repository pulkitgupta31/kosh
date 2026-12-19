// Insurance policies, loans, subscription receipts, bank offers and bank account statements.
import { bankTxns } from './bankstmt.js';
import { valueAfter, parseDate, allDates, amounts, norm, bigAmount, cardLast4 } from './text.js';
import { insurerFrom, subMerchant } from '../data/categories.js';
import { issuerFromText } from '../data/catalog.js';
import { addMonths, addDays, CYCLES } from '../util.js';

// ---------- insurance ----------
export function parseInsurance(lines, meta = {}) {
  const text = lines.join('\n');
  const all = text + '\n' + (meta.subject || '') + ' ' + (meta.from || '');
  const policyNo = (text.match(/policy\s*(?:no|number|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-]{5,24})/i) || [])[1] || null;
  const siLine = lines.find((l) => /sum\s*(insured|assured)|cover(age)?\s*amount|basic\s*sum/i.test(l));
  let sumInsured = null;
  if (siLine) {
    const after = siLine.slice(siLine.search(/sum\s*(insured|assured)|cover(age)?\s*amount|basic\s*sum/i));
    const m = after.match(/(?:₹|rs\.?|inr)?\s*[\d,]+(?:\.\d+)?\s*(?:crores?|cr\b|lakhs?|lacs?)?/i);
    sumInsured = m ? bigAmount(m[0]) : null;
  }
  const premium = valueAfter(lines, /total\s*premium|premium\s*(?:amount|payable|due)?\b|renewal\s*premium|installment\s*premium|instalment\s*premium/i, 'amount');
  const start = valueAfter(lines, /(?:policy\s*)?(?:start|commencement|inception)\s*date|risk\s*commencement|period\s*of\s*(?:insurance|cover)\s*from|policy\s*period\s*from/i, 'date');
  const end = valueAfter(lines, /(?:policy\s*)?(?:end|expiry|maturity)\s*date|valid\s*(?:till|upto|until)|policy\s*period\s*to/i, 'date');
  const nextDue = valueAfter(lines, /(?:next\s*)?(?:premium\s*)?due\s*date|renewal\s*(?:due\s*)?date|due\s*on/i, 'date');
  const freqM = all.match(/\b(half[\s-]?yearly|yearly|annual(?:ly)?|quarterly|monthly|single)\b/i);
  const freq = freqM ? ({ annual: 'yearly', annually: 'yearly', single: 'single' }[freqM[1].toLowerCase()] || freqM[1].toLowerCase().replace(/[\s-]/, '')) : 'yearly';
  const t = all.toLowerCase();
  const type = /health|mediclaim|hospitali[sz]ation|floater|optima|arogya/.test(t) ? 'health'
    : /motor|vehicle|two[\s-]?wheeler|private car|registration no|\bidv\b/.test(t) ? 'motor'
    : /travel/.test(t) ? 'travel'
    : /\bterm\b|protect|i\s?term|smart shield|sampoorna|saral jeevan/.test(t) ? 'term'
    : /home|householder|property/.test(t) ? 'home' : /life/.test(t) ? 'life' : 'other';
  const plan = norm((text.match(/(?:plan|product)\s*name\s*[:\-]?\s*([^\n]{3,60})/i) || [])[1] || '') || null;
  const nominee = norm((text.match(/nominee(?:\s*name)?\s*[:\-]?\s*([A-Za-z .]{3,40})/i) || [])[1] || '') || null;
  const insurer = insurerFrom(all);
  const got = [policyNo, premium, insurer, nextDue || end].filter(Boolean).length;
  return { kind: 'insurance', insurer, type, policyNo, plan, sumInsured, premium, frequency: freq, start, end, nextDue: nextDue || end, nominee, confidence: got / 4 };
}

// ---------- loans ----------
const LENDERS = /(hdfc bank|hdfc ltd|icici bank|state bank of india|\bsbi\b|axis bank|kotak|bajaj finance|bajaj housing|lic housing|pnb housing|tata capital|idfc first|aditya birla|fullerton|cholamandalam|mahindra finance|home credit|kreditbee|navi|moneyview|bank of baroda|canara bank|union bank|indusind|yes bank|federal bank|l&t finance|piramal|muthoot|manappuram|shriram)/i;
export function parseLoan(lines, meta = {}) {
  const text = lines.join('\n');
  const all = text + ' ' + (meta.subject || '') + ' ' + (meta.from || '');
  const t = all.toLowerCase();
  const type = /home loan|housing|mortgage|\blap\b/.test(t) ? 'home' : /car loan|auto loan|vehicle loan|two[\s-]?wheeler/.test(t) ? 'car'
    : /education loan|student/.test(t) ? 'education' : /gold loan/.test(t) ? 'gold' : /personal loan|insta|consumer/.test(t) ? 'personal' : 'other';
  const lender = (all.match(LENDERS) || [])[1] || null;
  const acc = (text.match(/loan\s*(?:account|a\/c|ac)\s*(?:no|number)?\.?\s*[:\-]?\s*([A-Z0-9X*]{6,})/i) || [])[1] || '';
  const principal = valueAfter(lines, /(?:sanctioned|disbursed|original|financed)\s*(?:loan\s*)?amount|loan\s*amount/i, 'amount');
  const outstanding = valueAfter(lines, /principal\s*outstanding|outstanding\s*principal|balance\s*principal|principal\s*balance|outstanding\s*(?:loan\s*)?amount|\bPOS\b/i, 'amount');
  const rateM = text.match(/(?:rate\s*of\s*interest|interest\s*rate|\broi\b)\s*(?:\([^)]*\))?\s*[:\-]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i);
  const emi = valueAfter(lines, /\bemi\b\s*(?:amount)?|instal?ment\s*amount|monthly\s*instal?ment/i, 'amount');
  const tenM = text.match(/(?:tenure|loan\s*term|term)\s*(?:\([^)]*\))?\s*[:\-]?\s*(\d{1,3})\s*(months?|m\b|years?|yrs?)/i);
  const tenure = tenM ? (/^y/i.test(tenM[2]) ? +tenM[1] * 12 : +tenM[1]) : null;
  const nextDue = valueAfter(lines, /(?:next\s*)?(?:emi\s*)?due\s*date|next\s*instal?ment/i, 'date');
  const start = valueAfter(lines, /(?:first\s*emi|emi\s*start|emi\s*commencement|disbursal|disbursement)\s*date/i, 'date');
  const got = [lender, outstanding || principal, rateM, emi].filter(Boolean).length;
  return {
    kind: 'loan', type, lender: lenderName(lender, all), account: acc.slice(-4),
    principal, outstanding, rate: rateM ? Number(rateM[1]) : null, emi, tenure, nextDue, start, confidence: got / 4,
  };
}

function lenderName(raw, all) {
  if (!raw) return null;
  if (/\bsbi\b|state bank/i.test(raw)) return 'State Bank of India';
  if (/bank of baroda/i.test(raw)) return 'Bank of Baroda';
  const bank = issuerFromText(raw) || null;
  if (bank && bank.id !== 'other' && /bank/i.test(raw)) return bank.name;
  return raw.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(Hdfc|Icici|Sbi|Idfc|Lic|Pnb|L&t)\b/g, (s) => s.toUpperCase());
}

// ---------- subscription receipt (e-mail) ----------
export function parseSubscription(body, meta = {}) {
  const all = `${meta.from || ''} ${meta.subject || ''} ${body || ''}`;
  const m = subMerchant(all);
  if (!m) return null;
  if (!/receipt|invoice|renew|subscription|membership|payment|charged|billed|order|plan/i.test(all)) return null;
  const lines = String(body || '').split(/\n+/);
  let amount = valueAfter(lines, /\b(total|amount\s*(paid|charged)?|grand\s*total|price|you\s*paid|charged|billed)\b/i, 'amount', { look: 1 });
  if (amount == null) {
    const strong = amounts(all).filter((a) => a.strong && /₹|rs|inr/i.test(all.slice(Math.max(0, a.i - 6), a.i + 4)));
    amount = strong.length ? Math.max(...strong.map((a) => a.v)) : null;
  }
  const lc = all.toLowerCase();
  const cycle = /per\s*year|\/\s*year|yearly|annual|12\s*months/.test(lc) ? 'yearly' : /quarter|3\s*months/.test(lc) ? 'quarterly'
    : /6\s*months|half[\s-]?year/.test(lc) ? 'halfyearly' : /per\s*month|\/\s*month|monthly|1\s*month/.test(lc) ? 'monthly' : m.cycle;
  const date = meta.date || parseDate(body) || null;
  const renewLine = lines.find((l) => /renew|next\s*(billing|payment|charge)|valid\s*(till|until)|expires?/i.test(l));
  const nextRenewal = (renewLine && parseDate(renewLine)) || (date ? (cycle === 'weekly' ? addDays(date, 7) : addMonths(date, CYCLES[cycle] || 1)) : null);
  return { kind: 'sub', name: m.name, amount, cycle, date, nextRenewal, confidence: amount ? 0.85 : 0.5 };
}

// ---------- offers from bank promo mails ----------
const OFFER_CATS = [
  ['dining', /dining|restaurant|eazydiner|dineout|swiggy dineout/i], ['food', /swiggy|zomato|food/i], ['travel', /flight|hotel|travel|makemytrip|cleartrip|yatra|ixigo|goibibo/i],
  ['amazon', /amazon/i], ['flipkart', /flipkart|myntra/i], ['grocery', /grocery|bigbasket|blinkit|zepto|instamart/i], ['fuel', /fuel|petrol/i],
  ['movies', /movie|bookmyshow|pvr|inox/i], ['bills', /bill|recharge|utility/i], ['online', /shopping|electronics|fashion|online/i],
];
export function parseOffer(body, meta = {}) {
  const issuer = issuerFromText(`${meta.subject} ${body}`, meta.from || '');
  const all = `${meta.subject || ''}\n${body || ''}`;
  if (!/offer|cashback|discount|% off|flat ₹|instant|save/i.test(all)) return null;
  const val = (all.match(/(?:up\s*to\s*)?\d{1,2}(?:\.\d)?\s*%\s*(?:instant\s*)?(?:discount|cashback|off|savings?)|flat\s*(?:₹|rs\.?|inr)\s*[\d,]+\s*(?:off|cashback|discount)?|(?:₹|rs\.?|inr)\s*[\d,]+\s*(?:cashback|off|discount)/i) || [])[0] || null;
  let validTill = null;
  const vl = all.split(/\n/).find((l) => /valid\s*(till|until|upto|up to|thru|through|on)|offer\s*(ends|valid|period)|till|until|ends?\s*on|last\s*date/i.test(l));
  if (vl) { const ds = allDates(vl); validTill = ds.length ? ds[ds.length - 1].d : null; }
  const cat = (OFFER_CATS.find(([, re]) => re.test(all)) || [])[0] || null;
  const title = norm(String(meta.subject || '').replace(/^(re|fw|fwd):\s*/i, '').replace(/dear\s+(customer|cardmember|cardholder)[,!]?/i, '')).slice(0, 120);
  return { kind: 'offer', issuer: issuer?.name || null, title: title || val || 'Card offer', value: val, validTill, category: cat, confidence: val ? 0.8 : 0.5 };
}

// ---------- bank account statement: balance and transactions ----------
// The bank is read from the statement's own top and bottom, not from the transactions (a UPI remark names the
// other person's bank). Only the account number's last four digits are kept.
export function parseBank(lines, meta = {}) {
  const text = lines.join('\n');
  const edges = [...lines.slice(0, 15), ...lines.slice(-40)].join('\n');
  const bank = issuerFromText(edges, meta.from || '') || issuerFromText(text, meta.from || '');
  const acc = (text.match(/(?:a\/c|account)\s*(?:no|number)\.?\s*[:\-]?\s*([X*\dx]{6,})/i) || [])[1] || cardLast4(text);
  let closing = valueAfter(lines, /closing\s*balance|balance\s*as\s*on|available\s*balance|ledger\s*balance/i, 'amount');
  let opening = valueAfter(lines, /opening\s*balance/i, 'amount');
  let periodTo = null;
  for (const ln of lines) {
    if (/statement\s*(period|from)|period\s*:|for the period|from\s*.*\bto\b/i.test(ln)) {
      const ds = allDates(ln);
      if (ds.length >= 2) { periodTo = ds[1].d; break; }
    }
  }
  const t = bankTxns(lines, meta.cells);
  if (t) {
    if (closing == null) closing = t.closing;
    if (opening == null) opening = t.opening;
  }
  const account = String(acc || '').replace(/[^\dx*]/gi, '').slice(-4);
  return {
    kind: 'bank', bank: bank?.name || null, account, closing, opening, asOf: periodTo || t?.to || meta.date || null,
    txns: t ? t.txns : undefined, confidence: closing != null ? (t ? 0.85 : 0.8) : 0.2,
  };
}
