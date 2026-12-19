// What to look for in a mailbox. Gmail search syntax (q), the Outlook equivalent (kql) and an IMAP search
// for the mail bridge (imap). IMAP matches words anywhere inside a field, so 'statement' also finds e-statement.
import { ISSUERS } from '../data/catalog.js';

const BANK_DOMAINS = [...new Set(ISSUERS.flatMap((i) => i.domains))];
const CAS_DOMAINS = ['camsonline.com', 'kfintech.com', 'mfcentral.com', 'nsdl.co.in', 'cdslindia.com', 'cdslstatement.com'];
const orFrom = (list) => list.map((d) => `from:${d}`).join(' OR ');

// Senders for card alerts and bill notices: the banks of the cards you added (all card issuers if none yet).
const issuerDomains = (ids = []) => {
  const mine = ISSUERS.filter((i) => ids.includes(i.id)).flatMap((i) => i.domains);
  return mine.length ? [...new Set(mine)] : BANK_DOMAINS;
};

// since: 'YYYY-MM-DD' of the last sync (a few days of overlap are added by the caller)
// issuers: ids of the banks whose cards you keep in Kosh
export function mailQueries(since, { issuers = [] } = {}) {
  const doms = issuerDomains(issuers);
  const g = (window) => (since ? `after:${since.replace(/-/g, '/')}` : `newer_than:${window}`);
  const k = (days) => {
    const d = since ? new Date(since) : new Date(Date.now() - days * 864e5);
    return `received>=${d.toISOString().slice(0, 10)}`;
  };
  const i = (days, query, pdfOnly = false) => {
    const d = since ? new Date(since) : new Date(Date.now() - days * 864e5);
    return { query: { since: d.toISOString().slice(0, 10), ...query }, pdfOnly };
  };
  const anyOf = (key, words) => ({ or: words.map((w) => ({ [key]: w })) });
  return [
    { id: 'statements', label: 'Statements', max: 120, attachments: true,
      q: `subject:(statement OR "e-statement" OR estatement) has:attachment filename:pdf ${g('1y')}`,
      kql: `subject:statement AND hasattachments:true AND ${k(365)}`,
      imap: i(365, { subject: 'statement' }, true) },
    // Some banks e-mail only a notice that the bill is ready, with the amounts in the mail and no PDF
    // (American Express India does this). Mail that also has the PDF is read by the query above first.
    { id: 'cardbills', label: 'Card bill notices', max: 40, body: true,
      q: `from:(${doms.join(' OR ')}) subject:(statement OR bill OR "payment due" OR "amount due") -has:attachment ${g('6m')}`,
      kql: `(${orFrom(doms.slice(0, 20))}) AND (subject:statement OR subject:bill OR subject:due) AND hasattachments:false AND ${k(180)}`,
      imap: i(180, { all: [anyOf('from', doms), anyOf('subject', ['statement', 'bill', 'due'])] }) },
    // Card spend alerts by e-mail. HDFC Bank and ICICI Bank stop texting for payments of ₹500 or less in January
    // 2027 and keep e-mailing them, so these fill the gaps the texts leave. A spend that came as a text too is kept once.
    { id: 'alerts', label: 'Card alerts', max: 200, body: true, kind: 'spend',
      q: `from:(${doms.join(' OR ')}) subject:(alert OR transaction OR txn OR spent OR debited OR charge OR used) ${g('45d')}`,
      kql: `(${orFrom(doms.slice(0, 20))}) AND (subject:alert OR subject:transaction OR subject:txn OR subject:spent OR subject:debited OR subject:charge) AND ${k(45)}`,
      imap: i(45, { all: [anyOf('from', doms), anyOf('subject', ['alert', 'transaction', 'txn', 'spent', 'debited', 'charge'])] }) },
    { id: 'cas', label: 'Mutual fund statements', max: 20, attachments: true,
      q: `from:(${CAS_DOMAINS.join(' OR ')}) has:attachment ${g('1y')}`,
      kql: `(${orFrom(CAS_DOMAINS)}) AND hasattachments:true AND ${k(365)}`,
      imap: i(365, anyOf('from', CAS_DOMAINS), true) },
    { id: 'insurance', label: 'Insurance', max: 40, attachments: true,
      q: `subject:(policy OR premium OR renewal) has:attachment filename:pdf ${g('2y')}`,
      kql: `(subject:policy OR subject:premium OR subject:renewal) AND hasattachments:true AND ${k(730)}`,
      imap: i(730, anyOf('subject', ['policy', 'premium', 'renewal']), true) },
    { id: 'loans', label: 'Loans', max: 30, attachments: true,
      q: `subject:(loan OR EMI) has:attachment filename:pdf ${g('1y')}`,
      kql: `(subject:loan OR subject:EMI) AND hasattachments:true AND ${k(365)}`,
      imap: i(365, anyOf('subject', ['loan', 'EMI']), true) },
    { id: 'epf', label: 'EPF', max: 20, attachments: true, body: true,
      q: `(from:epfindia.gov.in OR subject:(EPF OR "provident fund" OR passbook)) ${g('2y')}`,
      kql: `(from:epfindia.gov.in OR subject:EPF OR subject:"provident fund" OR subject:passbook) AND ${k(730)}`,
      imap: i(730, { or: [{ from: 'epfindia.gov.in' }, ...anyOf('subject', ['EPF', 'provident fund', 'passbook']).or] }) },
    { id: 'subs', label: 'Subscriptions', max: 60, body: true, kind: 'sub', prefilter: 'sub',
      q: `subject:(receipt OR invoice OR renewal OR renewed OR subscription OR membership OR "payment successful") ${g('6m')}`,
      kql: `(subject:receipt OR subject:invoice OR subject:renewal OR subject:subscription OR subject:membership) AND ${k(180)}`,
      imap: i(180, anyOf('subject', ['receipt', 'invoice', 'renewal', 'renewed', 'subscription', 'membership', 'payment successful'])) },
    { id: 'offers', label: 'Card offers', max: 40, body: true, kind: 'offer',
      q: `from:(${BANK_DOMAINS.join(' OR ')}) (offer OR cashback OR discount OR "% off") ${g('45d')}`,
      kql: `(${orFrom(BANK_DOMAINS.slice(0, 20))}) AND (offer OR cashback OR discount) AND ${k(45)}`,
      imap: i(45, { all: [anyOf('from', BANK_DOMAINS), anyOf('text', ['offer', 'cashback', 'discount', '% off'])] }) },
  ];
}
