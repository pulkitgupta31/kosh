// Credit card statements (PDF text or e-mail body). Works across issuers by labels, not layouts.
import { valueAfter, tableValue, allDates, amounts, cardLast4, norm } from './text.js';
import { issuerFromText, guessCatalog } from '../data/catalog.js';
import { categorize } from '../data/categories.js';
import { round2 } from '../util.js';

const L = {
  total: /total\s*(?:amount\s*)?(?:due|dues|payable)\b|total\s*payment\s*due|statement\s*balance|total\s*outstanding|current\s*outstanding|new\s*balance|closing\s*balance|amount\s*payable/i,
  min: /min(?:imum)?\.?\s*(?:amount\s*)?(?:payment\s*)?(?:due|payable)/i,
  due: /(?:payment\s*)?due\s*date|pay(?:ment)?\s*by(?:\s*date)?|due\s*by|due\s*on/i,
  stmt: /statement\s*(?:generation\s*)?date|date\s*of\s*statement|bill(?:ing)?\s*date|statement\s*as\s*on/i,
  period: /statement\s*period|billing\s*(?:period|cycle)|period\s*from/i,
  limit: /(?<!available\s)(?<!cash\s)(?:total\s*)?credit\s*limit|card\s*limit/i,
  avail: /available\s*(?:credit\s*)?limit/i,
  points: /(?:closing|total|available)?\s*(?:reward|cash|neu|edge)\s*(?:points?|coins?|rewards?)(?:\s*balance)?|points?\s*(?:balance|available)/i,
};
const SKIP_DESC = /opening balance|closing balance|total|previous balance|minimum amount|payment due|statement date|credit limit|^balance|reward points? summary/i;
const CREDIT_HINT = /payment received|thank you|refund|reversal|cashback|credit adj|neft|autopay|bbps|imps/i;

export function parseCC(lines, meta = {}) {
  const text = lines.join('\n');
  const issuer = issuerFromText(text, meta.from || '');
  const out = { kind: 'cc', issuer: issuer?.name || null, issuerId: issuer?.id || null };
  out.last4 = cardLast4(text);
  out.totalDue = valueAfter(lines, L.total, 'amount', { skip: /previous|last statement|opening/i });
  out.minDue = valueAfter(lines, L.min, 'amount');
  out.dueDate = valueAfter(lines, L.due, 'date');
  out.statementDate = valueAfter(lines, L.stmt, 'date');
  out.creditLimit = valueAfter(lines, L.limit, 'amount');
  out.availableLimit = valueAfter(lines, L.avail, 'amount');
  out.rewardPoints = valueAfter(lines, L.points, 'int', { look: 1 }) ?? rewardTable(lines);

  // statement period "01/11/2025 to 30/11/2025"
  for (const ln of lines) {
    if (L.period.test(ln)) {
      const ds = allDates(ln);
      if (ds.length >= 2) { out.periodFrom = ds[0].d; out.periodTo = ds[1].d; break; }
    }
  }
  if (!out.statementDate && out.periodTo) out.statementDate = out.periodTo;

  out.txns = parseTxns(lines);
  if (!out.statementDate && out.txns.length) out.statementDate = out.txns.map((t) => t.date).sort().pop();
  if (out.dueDate && out.statementDate && out.dueDate < out.statementDate) {
    // label picked an older date (e.g. last payment date); prefer the later of the two
    const later = allDates(text).map((d) => d.d).filter((d) => d > out.statementDate).sort()[0];
    if (later) out.dueDate = later;
  }
  if (out.totalDue != null && out.minDue != null && out.minDue > out.totalDue) {
    [out.minDue, out.totalDue] = [out.totalDue, out.minDue];
  }
  const cat = issuer ? guessCatalog(issuer.id, text) : null;
  out.catalogId = cat?.id || null;
  out.cardName = cat?.name || null;
  const got = ['totalDue', 'dueDate', 'last4', 'statementDate'].filter((k) => out[k] != null && out[k] !== '').length;
  out.confidence = got / 4;
  return out;
}

// "Reward Points Summary" heading, then "Opening  Earned  Redeemed  Closing Balance" with values below.
function rewardTable(lines) {
  for (let i = 0; i < lines.length; i++) {
    if (!/reward|points|neucoins|cashpoints/i.test(lines[i])) continue;
    for (let j = i; j <= i + 3 && j < lines.length; j++) {
      const at = lines[j].search(/closing\s*(?:balance|points)?|balance\s*points|available\s*points/i);
      if (at < 0 || lines[j].split(/\s{2,}/).length < 2) continue;
      const v = tableValue(lines, j, at, 'int');
      if (v != null) return v;
    }
  }
  return null;
}

export function parseTxns(lines) {
  const txns = [];
  for (const raw of lines) {
    const line = raw.trim();
    const ds = allDates(line);
    if (!ds.length || ds[0].i > 3) continue;
    let rest = line.slice(ds[0].i + ds[0].len);
    // drop a second (posting) date and a time
    rest = rest.replace(/^\s*[|,]?\s*/, '');
    const d2 = allDates(rest);
    if (d2.length && d2[0].i < 3) rest = rest.slice(d2[0].i + d2[0].len);
    rest = rest.replace(/^\s*\|?\s*\d{1,2}:\d{2}(?::\d{2})?\s*(am|pm)?/i, ' ');
    const am = amounts(rest, { requireDecimal: true });
    if (!am.length) continue;
    const a = am[am.length - 1];
    let desc = rest.slice(0, a.i);
    const tail = rest.slice(a.i);
    let cr = a.cr || /\b(cr|c)\s*$/i.test(tail.trim()) || /\+\s*(₹|rs\.?|inr)?\s*$/i.test(desc);
    desc = norm(desc.replace(/\+\s*(₹|rs\.?|inr)?\s*$/i, '').replace(/(₹|rs\.?|inr|`)\s*$/i, ''));
    desc = desc.replace(/\s+\d{1,5}$/, '').replace(/^\d{8,}\s*/, '').replace(/\s*\|\s*/g, ' ').trim();
    if (!desc || !/[a-z]{2}/i.test(desc) || SKIP_DESC.test(desc)) continue;
    if (!cr && CREDIT_HINT.test(desc)) cr = true;
    const amount = round2(a.v);
    if (!amount) continue;
    txns.push({ date: ds[0].d, desc: desc.slice(0, 80), amount, cr, cat: cr && /payment|thank you|autopay|bbps/i.test(desc) ? 'payment' : categorize(desc) });
  }
  return txns;
}
