// "Read with Claude": structured extraction through the artifact's sample capability.
import { use } from '../platform.js';
import { parseDate } from './text.js';
import { toNum, round2 } from '../util.js';
import { categorize } from '../data/categories.js';

const SCHEMAS = {
  cc: '{"kind":"cc","issuer":string,"cardName":string|null,"last4":"4 digits","statementDate":"YYYY-MM-DD","dueDate":"YYYY-MM-DD","totalDue":number,"minDue":number,"creditLimit":number|null,"availableLimit":number|null,"rewardPoints":number|null,"txns":[{"date":"YYYY-MM-DD","desc":string,"amount":number,"cr":boolean}]}',
  cas: '{"kind":"cas","source":"CAMS|KFintech|NSDL|CDSL","asOf":"YYYY-MM-DD","holdings":[{"kind":"mf|stock|bond|gold","name":string,"isin":string|null,"folio":string|null,"units":number,"nav":number|null,"value":number,"cost":number|null}]}',
  epf: '{"kind":"epf","uan":string|null,"memberId":string|null,"establishment":string|null,"employee":number,"employer":number,"pension":number,"asOf":"YYYY-MM-DD","basic":number|null}',
  insurance: '{"kind":"insurance","insurer":string,"type":"term|health|life|motor|home|travel|other","policyNo":string|null,"plan":string|null,"sumInsured":number|null,"premium":number|null,"frequency":"yearly|halfyearly|quarterly|monthly|single","start":"YYYY-MM-DD"|null,"end":"YYYY-MM-DD"|null,"nextDue":"YYYY-MM-DD"|null,"nominee":string|null}',
  loan: '{"kind":"loan","type":"home|car|personal|education|gold|other","lender":string,"account":"last 4 characters"|null,"principal":number|null,"outstanding":number|null,"rate":number|null,"emi":number|null,"tenure":"months as number"|null,"start":"YYYY-MM-DD"|null,"nextDue":"YYYY-MM-DD"|null}',
  sub: '{"kind":"sub","name":string,"amount":number,"cycle":"weekly|monthly|quarterly|halfyearly|yearly","date":"YYYY-MM-DD","nextRenewal":"YYYY-MM-DD"|null}',
  offer: '{"kind":"offer","issuer":string|null,"title":string,"value":string|null,"validTill":"YYYY-MM-DD"|null,"category":"online|amazon|flipkart|food|grocery|dining|travel|cabs|fuel|bills|upi|movies|intl|other"|null}',
  bank: '{"kind":"bank","bank":string,"account":"last 4 digits","closing":number,"asOf":"YYYY-MM-DD"}',
};

export async function aiAvailable() {
  const s = await use('sample');
  return !!s;
}

export async function aiExtract(text, { kind, subject = '', from = '', filename = '', signal } = {}) {
  const sample = await use('sample');
  if (!sample) throw { code: 'unavailable', message: 'Claude is not available here' };
  const kinds = kind && SCHEMAS[kind] ? [kind] : Object.keys(SCHEMAS);
  const prompt = [
    'You read Indian personal-finance documents (credit card statements, mutual fund CAS, EPF passbooks, insurance policies, loan statements, subscription receipts, bank offers, bank statements) and return structured data.',
    kind ? `This document is most likely of kind "${kind}".` : 'First decide which kind it is.',
    'Reply with ONLY one JSON object matching one of these shapes (use null when a value is not in the document; amounts are plain numbers in rupees without commas; dates are YYYY-MM-DD; Indian dates are day-first):',
    ...kinds.map((k) => SCHEMAS[k]),
    'If it is none of these, reply {"kind":"unknown"}. Include at most 300 transactions.',
    '',
    `File or subject: ${filename || subject}`,
    from ? `Sender: ${from}` : '',
    '--- DOCUMENT TEXT ---',
    String(text).slice(0, 90000),
  ].join('\n');
  const out = await sample.json(prompt, { modelTier: 'default', signal });
  return clean(out);
}

const D = (v) => (v ? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : parseDate(String(v))) : null);
const N = (v) => (v == null ? null : toNum(v));

function clean(o) {
  if (!o || typeof o !== 'object' || !o.kind) return { kind: 'unknown' };
  const r = { ...o, ai: true, confidence: 0.9 };
  for (const k of ['statementDate', 'dueDate', 'asOf', 'start', 'end', 'nextDue', 'date', 'nextRenewal', 'validTill']) if (k in r) r[k] = D(r[k]);
  for (const k of ['totalDue', 'minDue', 'creditLimit', 'availableLimit', 'rewardPoints', 'employee', 'employer', 'pension', 'basic', 'sumInsured', 'premium', 'principal', 'outstanding', 'rate', 'emi', 'tenure', 'amount', 'closing']) if (k in r) r[k] = N(r[k]);
  if (r.last4) r.last4 = String(r.last4).replace(/\D/g, '').slice(-4);
  if (Array.isArray(r.txns)) {
    r.txns = r.txns.filter((t) => t && t.amount != null).slice(0, 400).map((t) => ({
      date: D(t.date), desc: String(t.desc || '').slice(0, 80), amount: round2(N(t.amount)), cr: !!t.cr,
      cat: t.cr && /payment|thank/i.test(t.desc || '') ? 'payment' : categorize(t.desc || ''),
    })).filter((t) => t.date && t.amount);
  }
  if (Array.isArray(r.holdings)) {
    r.holdings = r.holdings.filter((h) => h && h.name).map((h) => ({
      kind: ['mf', 'stock', 'bond', 'gold'].includes(h.kind) ? h.kind : 'mf', name: String(h.name).slice(0, 80), isin: h.isin || null, folio: h.folio || null,
      units: N(h.units), nav: N(h.nav), value: N(h.value), cost: N(h.cost),
    }));
  }
  return r;
}
