// Bank and card alert texts (SMS): spends on a card, UPI and other debits from a bank account, money coming
// into a bank account, balance-only texts, and "bill generated / due" alerts for credit cards. Also splits
// the file the iPhone Shortcut keeps (see README → Bank texts on iPhone) back into single messages.
//
// Everything here is a best guess from the wording banks use. Anything that is not clearly money going out,
// money coming into an account, an account balance or a card bill returns null: OTPs, offers, refunds and
// payments on a card, failed or declined payments, and payments that are only scheduled ("will be debited").
import { allDates } from './text.js';
import { issuerFromText, issuerById } from '../data/catalog.js';
import { categorize } from '../data/categories.js';
import { iso } from '../util.js';

const num = (s) => Number(String(s).replace(/,/g, ''));
const AMT = '(?:rs\\.?|inr|₹)\\s*([\\d,]+(?:\\.\\d{1,2})?)';
const amtRe = (pre = '', post = '') => new RegExp(pre + AMT + post, 'i');

// Banks that are not card issuers in Kosh's catalog, for account debits.
const BANKS = [
  ['SBI', /\bsbi\b|state bank/i], ['Bank of Baroda', /bank of baroda|\bbob\b/i], ['PNB', /\bpnb\b|punjab national/i],
  ['Canara Bank', /canara/i], ['Union Bank', /union bank/i], ['Bank of India', /bank of india|\bboi\b/i],
  ['IDBI Bank', /\bidbi\b/i], ['Paytm Payments Bank', /paytm/i], ['Airtel Payments Bank', /airtel payments/i],
];
// Bank SMS sender ids look like "VM-HDFCBK" or "AX-ICICIT-S": the middle part names the bank.
const SENDER = [
  ['hdfc', /hdfc/i], ['icici', /icici/i], ['sbi', /sbicrd|sbiinb|sbi/i], ['axis', /axis/i], ['kotak', /kotak|kotakb/i],
  ['amex', /amex|aexp/i], ['idfc', /idfc/i], ['hsbc', /hsbc/i], ['sc', /scbank|stanc/i], ['au', /aubank/i], ['rbl', /rbl/i],
  ['indusind', /indusb|indus/i], ['yes', /yesbnk|yesbk|yesbank|yescrd|gokiwi|kiwi/i], ['onecard', /onecrd|onecard/i], ['federal', /fedbnk|federal/i],
];

// A short, stable id for a message, so the same text is never imported twice.
export function smsKey(text) {
  const t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'sms' + (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

// ---------- the Shortcut's file ----------
// Each message the Shortcut saves starts with a line "=== Kosh SMS ===", then a date line, then
// (optionally) a "From: <sender>" line, then the text. A file without those lines (texts copied by hand)
// is split on blank lines.
const MARK = /^\s*={2,}\s*kosh\s*(?:sms|text)?\s*={2,}\s*$/im;

export function splitMessages(fileText) {
  const t = String(fileText || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  if (!MARK.test(t)) {
    return t.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean).map((text) => ({ text, date: null, from: null }));
  }
  const parts = t.split(new RegExp(MARK.source, 'gim')).slice(1);
  const out = [];
  for (const part of parts) {
    const lines = part.split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    let date = null, from = null;
    if (lines.length && headerDate(lines[0])) { date = headerDate(lines[0]); lines.shift(); }
    if (lines.length && /^\s*(?:from|sender)\s*:/i.test(lines[0])) { from = lines.shift().replace(/^\s*(?:from|sender)\s*:\s*/i, '').trim() || null; }
    const text = lines.join('\n').trim();
    if (text) out.push({ text, date, from });
  }
  return out;
}

// The Shortcut's date line: ISO 8601 if the Shortcut was set up as the README says, else whatever the
// phone's date format is ("19 Dec 2026 at 3:45 PM", "19/12/2026, 15:45").
export function headerDate(line) {
  const s = String(line || '').trim();
  if (!s || s.length > 60 || /[a-z]{4,}.*[a-z]{4,}.*[a-z]{4,}/i.test(s.replace(/\b(at|am|pm|ist)\b/gi, ''))) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s]|$)/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  // US-style "12/19/2026" is read as day/month first, like every Indian bank text; skip it when impossible.
  const d = allDates(s)[0]?.d || null;
  if (d) return d;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (us && +us[2] > 12) return iso(new Date(+us[3], +us[1] - 1, +us[2]));
  return null;
}

// ---------- one message ----------
const SKIP = /\botp\b|one[\s-]?time[\s-]?pass|verification code|\bdeclined\b|\bfailed\b|unsuccessful|not (?:been )?processed|reversed|reversal|refund|will be (?:debited|deducted|charged)|to be debited|scheduled|mandate|auto[\s-]?pay (?:set|request|registered)|pre-?approved|\beligible\b|apply now|offer\b.*\bt&c|request(?:ed)? (?:money|rs|inr|₹)|has requested|collect request/i;
const SPEND = /\bthank you for using\b|\bspent\b|\bdebited\b|\bsent\b|\bpaid\b|\bpurchase\b|\btransaction of\b|\btxn of\b|\bwithdrawn\b|\bwithdrawal\b|\bused for\b|\bcharged\b/i;
const BILL = /statement|bill\b|\bgenerated\b|\bis due\b|\bdue (?:on|by)\b|payment due|total (?:amount |amt\.? )?due|amount due|amt due|min(?:imum)?\.? ?(?:amount |amt\.? )?due/i;

// A bank's alert e-mail says the same as its text, inside a greeting and a long footer. Read the part around
// each amount, so the footer does not hide the alert. → a parse result or null
export function parseAlertMail(text, opts = {}) {
  const t = String(text || '');
  if (t.replace(/\s+/g, ' ').length <= 1200) return parseBankSms(t, opts);
  const seen = new Set();
  for (const m of t.matchAll(/(?:rs\.?|inr|₹)\s*[\d,]+/gi)) {
    const start = Math.max(0, t.lastIndexOf('\n\n', m.index) + 1, m.index - 300);
    const chunk = t.slice(start, m.index + 500);
    if (seen.has(chunk)) continue;
    seen.add(chunk);
    const r = parseBankSms(chunk, opts);
    if (r) return r;
  }
  return null;
}

// Money coming in: "credited to your A/c", "Money Received … in your … AC", "A/c … credited with".
const CREDIT = /\bcredited\b|\bcredit(?:ed)? alert\b|\breceived\b|\bdeposited\b|\bdeposit by\b/i;
const CREDIT_SKIP = /\botp\b|one[\s-]?time[\s-]?pass|verification code|\bdeclined\b|\bfailed\b|unsuccessful|not (?:been )?(?:processed|credited)|will be credited|to be credited|request(?:ed)? (?:money|rs|inr|₹)|has requested|collect request|pre-?approved|\beligible\b|apply now|\bcashback\b|reward points?|credit card|card (?:no\.?|number|ending|xx|\*)|\bon your card\b|\bto your card\b/i;
const OUT = /\bdebited\b|\bspent\b|\bsent\b|\bwithdrawn\b|\bpurchase\b|\bpaid\b|\bthank you for using\b/i;
// "Avl Bal Rs 10,000", "Avbl Bal: INR 5,000.00", "Available Balance is Rs. 2,000", "Bal: Rs 300". Not a card's limit.
const BAL = /(?:avl\.?|avbl\.?|available|a\/c|clear|closing|total)?\s*\bbal(?:ance)?\.?\s*(?:in (?:your )?(?:a\/c|ac|acc|acct|account)\s*[x*•]*\s*\d*\s*)?(?:is|:|-|of)?\s*(?:rs\.?|inr|₹)\s*(-?[\d,]+(?:\.\d{1,2})?)/i;
function balanceOf(t) {
  const m = t.match(BAL);
  return m ? num(m[1]) : null;
}

export function looksLikeBankSms(text) {
  return !!parseBankSms(text);
}

// → a parse result ({kind:'spend' | 'cc', …}) or null. date: when the phone got the text (fallback).
export function parseBankSms(text, { date = null, from = '' } = {}) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length < 20 || t.length > 1200) return null;
  if (!/(?:rs\.?|inr|₹)\s*[\d,]+|debited by [\d,]+/i.test(t)) return null;
  const issuer = issuerOf(t, from);
  const bill = parseBill(t, { date, issuer });
  if (bill) return bill;
  if (CREDIT.test(t) && !OUT.test(t)) return parseCredit(t, { date, issuer, raw: String(text) });
  if (SKIP.test(t) || !SPEND.test(t)) return parseBalance(t, { date, issuer, raw: String(text) });
  if (/payment (?:of .{0,30})?(?:has been )?received|received (?:a )?payment|thank you for (?:your )?payment/i.test(t)) return null;
  // A bank alert names the bank, the card or account, or UPI: a friend's "I sent you Rs 500" does not.
  if (!issuer && !last4Of(t) && !/\b(?:a\/c|acct|acc|account|card|upi|vpa|bank)\b/i.test(t)) return null;
  return parseSpend(t, { date, issuer, raw: String(text) });
}

function issuerOf(t, from) {
  const i = issuerFromText(t, '');
  if (i && i.id !== 'other') return { id: i.id, name: i.name };
  for (const [name, re] of BANKS) if (re.test(t)) return { id: name === 'SBI' ? 'sbi' : null, name: name === 'SBI' ? 'SBI' : name };
  const f = String(from || '');
  if (f) for (const [id, re] of SENDER) if (re.test(f)) return { id, name: issuerById(id)?.name || null };
  return null;
}

// HSBC India writes its 12-digit account numbers in three groups and hides the middle one: "071-XXXXXX-006",
// "XXX-XXX123-006". The ending is the digits after the last hidden one (here "006" and "3006").
const GROUPED = /(?:a\/c|acct|acc|ac|account)\s*(?:no\.?|number)?\s*[:\-]?\s*((?:[\dx*•#]{2,}-){1,3}[\dx*•#]*\d{2,})\b/i;
function groupedEnding(t) {
  const m = t.match(GROUPED);
  if (!m || !/[x*•#]/i.test(m[1])) return null;
  const tail = m[1].replace(/-/g, '').match(/(\d+)$/);
  return tail && tail[1].length >= 3 ? tail[1].slice(-4) : null;
}

function last4Of(t) {
  const grouped = groupedEnding(t);
  if (grouped) return grouped;
  const pats = [
    /(?:card|a\/c|acct|acc|ac|account)\s*(?:no\.?|number)?\s*(?:ending|ends)\s*(?:with|in)?\s*[:\-]?\s*[x*•#]*\s*(\d{3,6})\b/i,
    /(?:card|a\/c|acct|acc|ac|account)\s*(?:no\.?|number)?\s*[:\-]?\s*[x*•#]+\s*(\d{3,6})\b/i,
    /(?:card|a\/c|acct|acc|ac|account)\s*(?:no\.?|number)?\s*[:\-]?\s*(\d{4})\b(?!\s*(?:\.\d|,\d))/i,
    /\b(?:ending|ends)\s*(?:with|in)?\s*[:\-]?\s*[x*•#]*\s*(\d{4,5})\b/i,
    /[x*•]{2,}\s?(\d{3,5})\b/i,
  ];
  for (const p of pats) {
    const m = t.match(p);
    if (m) return m[1].slice(-4);
  }
  return null;
}

// Does the ending in the text belong to a bank account ("A/c XX1234", "Acct XX765", "AC X3344") rather than a card?
function onAccount(t, last4) {
  if (!last4) return false;
  const m = t.match(/\b(?:a\/c|a\/cx|acct|acc|ac|account)\b\s*(?:no\.?|number)?\s*(?:ending|ends)?\s*(?:with|in)?\s*[:\-]?\s*([x*•#]*\s*[\dx*•#]*\d{3,6})\b|a\/c\s*[x*•#]*\s*(\d{3,6})\b/i);
  return (!!m && (m[1] || m[2]).endsWith(last4)) || groupedEnding(t) === last4;
}

// The bank's reference for the payment (UPI ref, RRN, UTR, IMPS/NEFT ref): the same payment's text and alert
// e-mail carry the same one, and two payments never do.
export function refOf(t) {
  const m = String(t || '').match(/\b(?:upi\s*(?:ref(?:erence)?)?|ref(?:erence)?(?:no)?|rrn|utr|imps|neft|txn\s*id)\b(?:\s*(?:no|number|id)\b)?\.?(?:\s+is)?\s*[:#\-/]?\s*(\d{10,22})\b/i)
    || String(t || '').match(/\bupi\/(?:p2[ma]\/)?(\d{10,22})\b/i);
  return m ? m[1] : undefined;
}

// The date the bank wrote in the text, if it is a sensible one; else the date the phone got it.
function txnDate(t, fallback) {
  const cleaned = t.replace(/(\d{1,2})(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(\d{2,4})\b/gi, '$1 $2 $3');
  const base = fallback || iso(new Date());
  for (const { d } of allDates(cleaned)) {
    const diff = (new Date(d) - new Date(base)) / 864e5;
    if (diff <= 2 && diff >= -400) return d;
  }
  return fallback || null;
}

const isUpi = (t) => /\bupi\b|\bvpa\b|@[a-z]{2,}\b|(?:^|\s)@\s?[a-z]/i.test(t);

function medium(t) {
  // UPI paid from a RuPay credit card (Kiwi, or any bank's RuPay card) is a card spend, not an account debit.
  if (isUpi(t)) return /credit card/i.test(t) || (/\bcard\b/i.test(t) && !/debit card|a\/c|acct|\bacc\b|account/i.test(t)) ? 'card' : 'upi';
  if (/credit card|\bcc\b|avl\.? ?(?:credit )?limit|available (?:credit )?limit|\bamex\b|american express/i.test(t)) return 'card';
  if (/debit card|\bdc\b/i.test(t)) return 'debitcard';
  if (/\bcard\b/i.test(t) && !/a\/c|acct|\bacc\b|account/i.test(t)) return 'card';
  if (/\batm\b|withdrawn|withdrawal/i.test(t)) return 'atm';
  return 'account';
}

function amountOf(t) {
  const pats = [
    amtRe('(?:spent|debited(?: for| by| with)?|sent|paid|purchase of|transaction of|txn of|withdrawn|charged(?: for)?|used for)\\s*(?:a |an )?(?:amount of |amt\\.? )?'),
    amtRe('', '\\s*(?:has been |was |is )?(?:spent|debited|sent|paid|withdrawn|charged)'),
    /debited by\s*([\d,]+(?:\.\d{1,2})?)/i,
    amtRe(),
  ];
  for (const p of pats) {
    const m = t.match(p);
    if (m && num(m[1]) > 0) return num(m[1]);
  }
  return null;
}

const STOP = '(?:\\s+on\\b|\\s+via\\b|\\s+ref(?:no)?\\b|\\s+upi\\b|\\s+avl\\b|\\s+avbl\\b|\\s+bal\\b|\\s+not you|\\s+if not|\\s+info\\b|\\s+txn\\b|\\s+using\\b|\\s+from\\b|\\s+at\\s+\\d|\\s+\\d{1,2}[-/:]|\\s*\\(|\\s*\\.\\s|\\.$|;|$)';
const TAIL = /\b(?:not you|if not|not done by you|report (?:it|at|to)|call\b|sms block|to block|for dispute)/i;
function merchantOf(t, raw) {
  // Alerts laid out one item per line (Axis): the line that is only a name.
  const lines = String(raw || '').split(/\n/).map((s) => s.trim()).filter(Boolean);
  if (lines.length >= 3) {
    for (const ln of lines) {
      if (/^[A-Za-z0-9][A-Za-z0-9 &*.'_-]{2,40}$/.test(ln) && !/\d{2}[-/:]\d{2}|limit|\bbal\b|inr|rs\.?\s*\d|card|a\/c|\bist$|debited|spent|sent|not you|\bbank\b/i.test(ln)) {
        const c = cleanMerchant(ln);
        if (c) return c;
      }
    }
  }
  t = t.split(TAIL)[0];
  const pats = [
    new RegExp(`\\binfo\\s*[:\\-]\\s*(.+?)${STOP}`, 'i'),
    new RegExp(`(?:^|\\s)@\\s*(.+?)${STOP}`, 'i'),
    new RegExp(`\\bat\\s+(.+?)${STOP}`, 'i'),
    new RegExp(`\\btrf to\\s+(.+?)${STOP}`, 'i'),
    new RegExp(`\\bto\\s+(?:vpa\\s+)?(?!your\\b|a\\/c\\b|ac\\b|acc\\b|acct\\b|account\\b)(.+?)${STOP}`, 'i'),
    /;\s*(.+?)\s+credited\b/i,
    new RegExp(`\\bon\\s+(?!\\d)(?!(?:your|the|date)\\b)([A-Za-z][^.]{1,40}?)\\.\\s*(?:avl|avbl|bal)`, 'i'),
    new RegExp(`\\bfor\\s+(?!rs|inr|₹)([A-Za-z][^.;]{1,40}?)${STOP}`, 'i'),
  ];
  for (const p of pats) {
    const m = t.match(p);
    if (m) {
      const c = cleanMerchant(m[1]);
      if (c) return c;
    }
  }
  // "UPI/P2M/1234567/UBER INDIA": the last part names who was paid.
  const upi = t.match(/\bupi\/(?:p2[ma]\/)?\d+\/([^/\n]+?)(?:\/|\s+not you|\s+if not|$)/i);
  if (upi) { const c = cleanMerchant(upi[1]); if (c) return c; }
  return null;
}
function cleanMerchant(s) {
  let m = String(s || '').replace(/\s+/g, ' ').replace(/^[\s:,\-*]+|[\s:,.\-*]+$/g, '').replace(/^upi[_\-\s]+(?=\S)/i, '').trim();
  if (!m || m.length < 2) return null;
  if (/^(?:your|the|a\/c|ac|acc|acct|account|card|date|rs|inr|₹|\d[\d,.: ]*)$/i.test(m)) return null;
  if (/^(?:your|a\/c|acct|ac)\b/i.test(m)) return null;
  return m.slice(0, 48);
}

function parseSpend(t, { date, issuer, raw }) {
  const amount = amountOf(t);
  if (!amount || amount > 5e7) return null;
  const via = medium(t);
  const merchant = merchantOf(t, raw);
  const desc = merchant || (via === 'atm' ? 'Cash withdrawal' : via === 'upi' ? 'UPI payment' : 'Card spend');
  let cat = via === 'atm' ? 'cash' : categorize(desc);
  // A UPI or account payment to a person or shop is spending, not a transfer between your own accounts.
  if (cat === 'transfer' && merchant) cat = 'other';
  const balance = via === 'card' ? null : balanceOf(t);
  const last4 = last4Of(t);
  const balM = t.match(/(?:avl\.?|avbl\.?|available)\s*(?:bal(?:ance)?|lmt|limit|credit limit)\s*(?:is|:|-)?\s*(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
  return {
    kind: 'spend', fromSms: true, key: smsKey(raw || t), date: txnDate(t, date), amount, desc, cat, via, upi: via === 'card' && isUpi(t) ? true : undefined,
    issuerId: issuer?.id || null, bank: issuer?.name || null, last4, acct: via !== 'card' && onAccount(t, last4) ? true : undefined,
    available: balM ? num(balM[1]) : null, balance: balance ?? undefined, ref: refOf(t), confidence: merchant ? 0.9 : 0.8,
  };
}

// Who sent the money: "from ACME PVT LTD", "by NEFT from X", "from VPA x@okaxis", "UPI/P2A/123/NAME".
function payerOf(t) {
  t = t.split(TAIL)[0];
  const upi = t.match(/\bupi\/(?:p2[ma]\/)?\d+\/([^/\n]+?)(?:\/|\s+not you|\s+if not|$)/i);
  if (upi) { const c = cleanMerchant(upi[1]); if (c) return c; }
  const pats = [
    new RegExp(`\\bfrom\\s+(?:vpa\\s+|a\\/c\\s+of\\s+)?(?!your\\b|a\\/c\\b|ac\\b|acc\\b|acct\\b|account\\b)(.+?)${STOP}`, 'i'),
    new RegExp(`\\bby\\s+(?!neft\\b|imps\\b|rtgs\\b|upi\\b|transfer\\b|rs\\.?\\s*\\d|inr\\b|\\(|a\\/c\\b)([A-Za-z][^.;]{1,40}?)${STOP}`, 'i'),
    new RegExp(`\\binfo\\s*[:\\-]\\s*(.+?)${STOP}`, 'i'),
  ];
  for (const p of pats) {
    const m = t.match(p);
    if (m) {
      const c = cleanMerchant(m[1].replace(/\s*\(?(?:upi|ref|imps|neft)[\s:#.-]*\d.*$/i, ''));
      if (c && !/^(?:neft|imps|rtgs|upi|transfer|ref)\b/i.test(c)) return c;
    }
  }
  return null;
}

// Money into a bank account. A card's refund or a card payment is not one: those stay skipped.
function parseCredit(t, { date, issuer, raw }) {
  if (CREDIT_SKIP.test(t)) return null;
  if (/payment (?:of .{0,30})?(?:has been )?received|thank you for (?:your )?payment/i.test(t)) return null;
  const last4 = last4Of(t);
  if (!last4 || !/\b(?:a\/c|a\/cx?|acct|acc|ac|account)\b|a\/c/i.test(t)) return null;
  const pre = amtRe('(?:credited(?: with| by| for)?|received|deposited(?: with)?|credit of|credit alert[!:.\\s-]*)\\s*(?:a |an )?(?:amount of |amt\\.? )?');
  const post = amtRe('', '\\s*(?:has been |was |is |are )?(?:credited|received|deposited)');
  const m = t.match(pre) || t.match(post) || t.match(/credited by\s*([\d,]+(?:\.\d{1,2})?)/i) || t.match(amtRe());
  const amount = m ? num(m[1]) : null;
  if (!amount || amount > 5e8) return null;
  const payer = payerOf(t);
  return {
    kind: 'credit', fromSms: true, key: smsKey(raw || t), date: txnDate(t, date), amount, desc: payer || 'Money in', cat: 'income',
    via: isUpi(t) ? 'upi' : 'account', issuerId: issuer?.id || null, bank: issuer?.name || null, last4, acct: onAccount(t, last4) || undefined,
    balance: balanceOf(t) ?? undefined, ref: refOf(t), confidence: payer ? 0.9 : 0.8,
  };
}

// "Available balance in your A/c XX1234 is Rs 10,000 as on 19-12-26": a balance with no money moving.
function parseBalance(t, { date, issuer, raw }) {
  if (SKIP.test(t) || /credit card|\blimit\b|\blmt\b/i.test(t)) return null;
  const last4 = last4Of(t);
  const balance = balanceOf(t);
  if (!last4 || balance == null || !/\b(?:a\/c|acct|acc|ac|account)\b|a\/c/i.test(t)) return null;
  return {
    kind: 'balance', fromSms: true, key: smsKey(raw || t), date: txnDate(t, date), balance, issuerId: issuer?.id || null,
    bank: issuer?.name || null, last4, acct: onAccount(t, last4) || undefined, confidence: 0.8,
  };
}

// "…Credit Card XX1234 statement… Total due Rs 12,345.67, Min due Rs 620.00, due by 05-01-2027"
function parseBill(t, { date, issuer }) {
  if (!/credit card|\bcard\b/i.test(t) || !BILL.test(t)) return null;
  if (/\botp\b|spent|debited|payment (?:of .{0,30})?(?:has been )?received/i.test(t)) return null;
  const total = t.match(amtRe('(?:total (?:amount |amt\\.? )?due|total due|(?<!min(?:imum)?\\.? ?)(?:amount|amt\\.?) due|total outstanding|bill of|statement balance)\\s*(?:is|of|:|-)?\\s*'))
    || t.match(amtRe('', '\\s*(?:is )?(?:the )?total (?:amount )?due'))
    || t.match(amtRe('(?:payment|bill|dues?|outstanding)\\s*(?:amount\\s*)?(?:of|for|:)?\\s*'));
  const min = t.match(amtRe('(?:min(?:imum)?\\.? ?(?:amount |amt\\.? |payment )?due)\\s*(?:is|of|:|-)?\\s*'));
  const dueM = t.match(/(?:due (?:date|by|on)|payable by|pay by|payment due date|by)\s*(?:is|:|-)?\s*([0-9]{1,2}[\s\-\/.]?(?:[a-z]{3,9}|\d{1,2})[\s\-\/.,']*\d{2,4})/i);
  if (!total || !dueM) return null;
  const dueDate = allDates(dueM[1].replace(/(\d{1,2})([a-z]{3})/i, '$1 $2'))[0]?.d || null;
  if (!dueDate) return null;
  const stM = t.match(/(?:dated|statement date|generated on|for the period ending)\s*(?:is|:|-)?\s*([0-9]{1,2}[\s\-\/.]?(?:[a-z]{3,9}|\d{1,2})[\s\-\/.,']*\d{2,4})/i);
  const statementDate = (stM && allDates(stM[1])[0]?.d) || date || null;
  return {
    kind: 'cc', fromSms: true, key: smsKey(t), issuerId: issuer?.id || null, issuer: issuer?.name || null, last4: last4Of(t),
    totalDue: num(total[1]), minDue: min ? num(min[1]) : null, dueDate, statementDate, confidence: 0.8,
  };
}
