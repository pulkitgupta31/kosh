// What kind of document is this? Scores signals from the text, subject, sender and file name.
export const KIND_LABEL = {
  cc: 'Card statement', cas: 'Investments (CAS)', epf: 'EPF passbook', insurance: 'Insurance', loan: 'Loan',
  sub: 'Subscription', offer: 'Card offer', bank: 'Bank statement', spend: 'Spend from a bank text', credit: 'Money in from a bank text', balance: 'Balance from a bank text', unknown: 'Unrecognised',
};

export function detectKind({ text = '', subject = '', from = '', filename = '' }) {
  const t = `${subject}\n${filename}\n${text}`.toLowerCase();
  const f = String(from).toLowerCase();
  const s = { cc: 0, cas: 0, epf: 0, insurance: 0, loan: 0, bank: 0 };
  if (/consolidated account statement|\bcas\b/.test(t)) s.cas += 3;
  if (/camsonline|kfintech|karvy|nsdl|cdsl/.test(t + f)) s.cas += 2;
  if (/folio\s*no|closing unit balance|isin/.test(t)) s.cas += 2;
  if (/provident fund|epfo|member passbook|employee share|employer share|pension contribution/.test(t)) s.epf += 4;
  if (/\buan\b/.test(t)) s.epf += 1;
  if (/credit card/.test(t)) s.cc += 2;
  if (/minimum (amount )?(payment )?due|total (amount )?due|total dues|payment due date/.test(t)) s.cc += 3;
  if (/credit limit|available credit/.test(t)) s.cc += 1;
  if (/sum (insured|assured)|policy (no|number)|premium/.test(t)) s.insurance += 3;
  if (/insurance|insured|nominee|policy schedule/.test(t)) s.insurance += 1;
  if (/loan account|\bemi\b|outstanding principal|principal outstanding|repayment schedule|rate of interest/.test(t)) s.loan += 3;
  if (/home loan|car loan|personal loan|education loan/.test(t)) s.loan += 1;
  if (/savings account|current account|account statement|statement of account/.test(t) && /opening balance|closing balance/.test(t)) s.bank += 3;
  // A bank account's transaction history: its columns say so, whatever its legend lists (loan EMIs, cards).
  if (/statement of transactions|transaction history|account statement|statement of account/.test(t) && /withdrawal|debit/.test(t) && /deposit|credit/.test(t) && /balance/.test(t)) s.bank += 4;
  if (/withdrawal\s*(?:amt|amount)|deposit\s*(?:amt|amount)|transaction remarks|value date/.test(t)) s.bank += 2;
  if (s.cc >= 3 && /credit card/.test(t)) s.bank -= 2;
  if (/\bloan\b/.test(t) && s.loan >= 3) s.bank -= 1;
  let best = 'unknown', score = 2;
  for (const [k, v] of Object.entries(s)) if (v > score) { best = k; score = v; }
  return best;
}
