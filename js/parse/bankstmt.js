// The transactions in a bank account statement or transaction history PDF (ICICI's "Statement of
// Transactions", and statements laid out like it: one row per transaction with its date, the amount in a
// Withdrawal or Deposit column, and the balance after it).
//
// Whether a row is money out or in is read from the balance: it goes down by the amount for a withdrawal and up
// for a deposit. The first row has no balance before it, so its column decides (where the PDF reader gave the
// columns' positions). A row that neither settles is left out rather than guessed.
import { categorize } from '../data/categories.js';
import { iso } from '../util.js';

const AMT = '(-?[\\d,]+\\.\\d{2})';
// "1  01.12.2026  70000.00  78343.98", also with a cheque number, both columns, or Cr/Dr after the balance.
const ROW = new RegExp(`^\\s*(?:(\\d{1,5})\\s+)?(\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4})\\s+(?:(?:\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4})\\s+)?(?:(\\S{4,12})\\s+)?${AMT}(?:\\s+${AMT})?\\s+${AMT}(?:\\s*(cr|dr))?\\s*$`, 'i');
const STOP = /^\s*(?:sincerely|sincerly|team\b|this is a system|legends? for|page \d+|closing balance|opening balance|statement summary|\*{3})/i;
const HEAD = /transaction|cheque|withdrawal|deposit|remarks|amount \(|^\s*s\.?\s*no|^\s*date\b|^\s*\(inr\)/i;

const num = (s) => Number(String(s).replace(/,/g, ''));
function dateOf(s) {
  const m = String(s).match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
  return isNaN(d) || d.getDate() !== Number(m[1]) ? null : iso(d);
}

// Where the Withdrawal and Deposit columns start, from the header line's pieces.
function columns(lines, cells) {
  if (!cells) return null;
  for (let i = 0; i < lines.length; i++) {
    const c = cells[i] || [];
    const w = c.find((x) => /withdrawal|debit/i.test(x.s));
    const d = c.find((x) => /deposit|credit/i.test(x.s));
    if (w && d) return { w: w.x, d: d.x, at: i };
  }
  return null;
}
// Which column does a row's amount sit in? → 'out', 'in' or null
function columnOf(cols, cells, amountText) {
  if (!cols || !cells) return null;
  const it = cells.find((x) => x.s.trim() === amountText || x.s.includes(amountText));
  if (!it) return null;
  return Math.abs(it.x - cols.w) <= Math.abs(it.x - cols.d) ? 'out' : 'in';
}

// The payment's reference: in a UPI remark, the 12-digit number between slashes.
function refOf(remark) {
  const m = remark.match(/\/(\d{12})\//) || remark.match(/\b(?:ref|rrn|utr)[^\d]{0,8}(\d{10,22})\b/i);
  return m ? m[1] : undefined;
}
// Who was paid or paid you: the name in "UPI/NAME/…", else the name line the bank printed by the row.
function partyOf(remark, nameLine) {
  const upi = remark.match(/^\s*(?:upi|imps|neft|mmt)\/([^/]{2,40})\//i);
  const n = (upi ? upi[1] : nameLine || remark.split('/').find((p) => /[a-z]{3,}/i.test(p) && !/^(upi|imps|neft|bil|inft|mmt)$/i.test(p)) || '').trim();
  return n.replace(/\s+/g, ' ').slice(0, 48) || null;
}

// → { txns: [{date, amount, cr, desc, cat, via, ref, balance, remark}], first, last } or null
export function bankTxns(lines, cells = null) {
  const cols = columns(lines, cells);
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(ROW);
    if (!m) continue;
    const date = dateOf(m[2]);
    if (!date) continue;
    // One amount column filled (the usual), or both with one of them zero.
    let amtText = m[4], amount = num(m[4]);
    if (m[5] != null) {
      const a = num(m[4]), b = num(m[5]);
      if (a && b) continue;
      amtText = a ? m[4] : m[5];
      amount = a || b;
    }
    let balance = num(m[6]);
    if (m[7] && /dr/i.test(m[7])) balance = -balance;
    if (!amount) continue;
    rows.push({ i, date, amount, amtText, balance, both: m[5] != null ? (num(m[4]) ? 'out' : 'in') : null });
  }
  if (!rows.length) return null;
  const txns = [];
  for (let k = 0; k < rows.length; k++) {
    const r = rows[k];
    const next = rows[k + 1];
    // The line just above a row is the short name ICICI prints beside it; the lines below are its remark.
    const above = lines[r.i - 1] && !ROW.test(lines[r.i - 1]) && !HEAD.test(lines[r.i - 1]) && (k === 0 || rows[k - 1].i < r.i - 1) ? lines[r.i - 1].trim() : null;
    const end = next ? next.i - 1 : lines.length;
    const rem = [];
    for (let j = r.i + 1; j < end; j++) {
      if (STOP.test(lines[j])) break;
      // A page break repeats the page number and the column headings.
      if (HEAD.test(lines[j]) || /^\s*\d{1,3}\s*$/.test(lines[j]) || /statement of transactions|account no\.?\s*\d/i.test(lines[j])) continue;
      rem.push(lines[j].trim());
    }
    // Remarks wrap mid-word: join the pieces without spaces where a line ends in "/" or "-" or is a run of hex.
    const remark = rem.reduce((s, p) => (!s ? p : /[/-]$/.test(s) || /^[0-9a-f]{6,}$/i.test(p) || /^[a-z]+\//i.test(p) ? s + p : `${s} ${p}`), '');
    let dir = r.both;
    const prev = k > 0 ? rows[k - 1].balance : null;
    if (!dir && prev != null) {
      if (Math.abs(prev - r.amount - r.balance) < 0.01) dir = 'out';
      else if (Math.abs(prev + r.amount - r.balance) < 0.01) dir = 'in';
    }
    if (!dir) dir = columnOf(cols, cells?.[r.i], r.amtText);
    if (!dir) continue;
    const cr = dir === 'in';
    const desc = (!cr && /\bemi\b/i.test(remark) ? 'Loan EMI' : null) || partyOf(remark, above) || (cr ? 'Money in' : 'Bank debit');
    const via = /^\s*upi\//i.test(remark) ? 'upi' : /\batm\b|\bnfs\b|\bccwd\b/i.test(remark) ? 'atm' : 'account';
    let cat = cr ? 'income' : via === 'atm' ? 'cash' : categorize(`${desc} ${remark}`);
    if (!cr && /\bemi\b|loan/i.test(remark)) cat = 'emi';
    if (!cr && cat === 'transfer') cat = 'other';
    txns.push({ date: r.date, amount: r.amount, cr, desc, cat, via, ref: refOf(remark), balance: r.balance, remark: remark.slice(0, 200) });
  }
  if (!txns.length) return null;
  const first = rows[0];
  const firstTxn = txns.find((x) => x.date === first.date && x.balance === first.balance);
  const opening = firstTxn ? Math.round((first.balance + (firstTxn.cr ? -first.amount : first.amount)) * 100) / 100 : null;
  return { txns, opening, closing: rows[rows.length - 1].balance, from: rows[0].date, to: rows[rows.length - 1].date };
}
