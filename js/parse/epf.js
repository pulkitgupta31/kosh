// EPF member passbook (passbook.epfindia.gov.in PDF) and EPFO balance SMS.
import { allDates, amounts, norm } from './text.js';

const num = (s) => Number(String(s).replace(/,/g, ''));
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export function parseEPF(lines) {
  const text = lines.join('\n');
  const uan = (text.match(/UAN\s*(?:no\.?|number)?\s*[:\-]?\s*(\d{12})/i) || [])[1] || null;
  const memberId = (text.match(/Member\s*Id(?:\s*\/\s*Name)?\s*[:\-]?\s*([A-Z]{5}\d{7,}[0-9A-Z]*)/i) || [])[1] || null;
  let est = (text.match(/Establishment\s*(?:Id\s*\/\s*)?Name\s*[:\-]?\s*(?:[A-Z]{5}\d+\s*\/\s*)?([^\n]+)/i) || [])[1] || null;
  if (est) est = norm(est.replace(/^[\/\s]+/, '')).slice(0, 70);

  const rows = [];
  const interest = []; // {asOf, employee, employer, pension}: interest EPFO credited at a year's end
  let bal = null; // {date, employee, employer, pension}
  // Amounts on a line, once its dates are out of the way (so "31/03/2025" is not read as 2025).
  const nums = (s) => [...s.replace(/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/g, ' ').matchAll(/(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\d\/-])/g)].map((x) => num(x[1]));
  for (const ln of lines) {
    const m = ln.match(/^\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s](\d{4})\b(.*)$/i);
    if (m) {
      const ns = nums(m[3]);
      const d = allDates(m[3])[0]?.d || null;
      if (ns.length >= 5) {
        const [wages, , employee, employer, pension] = ns.slice(-5);
        const dr = /\bDR\b|withdraw|settle|transfer out/i.test(m[3]);
        rows.push({ month: `${m[2]}-${String(MON[m[1].toLowerCase().slice(0, 3)]).padStart(2, '0')}`, date: d, wages, employee, employer, pension, dr });
      }
      continue;
    }
    // "OB Int. Updated upto 31/03/2025" is the opening balance (with interest to that date); a bare
    // "Int. Updated upto 31/03/2026" is the year's interest, credited just before "Closing Balance as on …".
    if (/^\s*int(?:erest)?\.?\s*updated\s*up\s*to/i.test(ln)) {
      const ns = nums(ln);
      const d = allDates(ln)[0]?.d || null;
      if (d && ns.length >= 2) {
        const [employee, employer, pension = 0] = ns.length >= 3 ? ns.slice(-3) : ns.slice(-2);
        interest.push({ asOf: d, employee, employer, pension });
      }
      continue;
    }
    if (/closing\s*balance|OB\s*int|opening\s*balance/i.test(ln)) {
      const ns = nums(ln);
      const d = allDates(ln)[0]?.d || null;
      if (ns.length >= 3) {
        const [employee, employer, pension] = ns.slice(-3);
        if (!bal || (d && (!bal.date || d >= bal.date))) bal = { date: d, employee, employer, pension };
      }
    }
  }
  // balance = latest stated balance + contributions and interest dated after it
  let employee = bal?.employee || 0, employer = bal?.employer || 0, pension = bal?.pension || 0;
  for (const r of rows) {
    if (bal?.date && r.date && r.date <= bal.date) continue;
    const s = r.dr ? -1 : 1;
    employee += s * r.employee; employer += s * r.employer; pension += s * r.pension;
  }
  for (const i of interest) {
    if (bal?.date && i.asOf <= bal.date) continue;
    employee += i.employee; employer += i.employer;
  }
  const asOf = [...rows.map((r) => r.date), ...interest.map((i) => i.asOf)].filter(Boolean).sort().pop() || bal?.date || null;
  const lastBasic = rows.length ? rows[rows.length - 1].wages : null;
  return {
    kind: 'epf', uan, memberId, establishment: est, employee, employer, pension, asOf, basic: lastBasic,
    rows: rows.slice(-120), interest, confidence: (bal || rows.length) && (uan || memberId) ? 0.9 : rows.length || bal ? 0.6 : 0,
  };
}

// "…passbook balance against MHBAN… is Rs. 2,34,567/-. Contribution of Rs. 3,600/- for due month 112025 has been received."
export function parseEPFSms(text) {
  const t = String(text || '');
  if (!/epf|provident|uan|passbook/i.test(t)) return null;
  const balM = t.match(/balance[^\n]{0,90}?(?:rs\.?|₹|inr)\s*([\d,]+(?:\.\d+)?)/i);
  if (!balM) return null;
  const contribM = t.match(/contribution\s*of\s*(?:rs\.?|₹|inr)\s*([\d,]+)/i);
  const uan = (t.match(/\b(\d{12})\b/) || t.match(/\b(\d{4}X{4,8}\d{0,4})\b/i) || [])[1] || null;
  const member = (t.match(/\b([A-Z]{5}\d{10,17})\b/) || [])[1] || null;
  const dm = t.match(/due\s*month\s*(\d{2})(\d{4})/i);
  return {
    kind: 'epf', fromSms: true, uan, memberId: member, total: num(balM[1]),
    lastContribution: contribM ? num(contribM[1]) : null, dueMonth: dm ? `${dm[2]}-${dm[1]}` : null, confidence: 0.8,
  };
}
export const _amounts = amounts;
