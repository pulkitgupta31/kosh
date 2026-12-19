// One entry point: bytes or text in, a parsed document out.
import { readPdf } from './pdf.js';
import { detectKind } from './detect.js';
import { parseCC } from './cc.js';
import { parseCAS } from './cas.js';
import { parseEPF, parseEPFSms } from './epf.js';
import { parseInsurance, parseLoan, parseSubscription, parseOffer, parseBank } from './misc.js';
import { parseBankSms, parseAlertMail } from './sms.js';

export function parseLines(lines, meta = {}) {
  const text = lines.join('\n');
  const kind = meta.kind && meta.kind !== 'unknown' ? meta.kind : detectKind({ text, subject: meta.subject, from: meta.from, filename: meta.filename });
  switch (kind) {
    case 'cc': return parseCC(lines, meta);
    case 'cas': return parseCAS(lines, meta);
    case 'epf': return parseEPF(lines, meta);
    case 'insurance': return parseInsurance(lines, meta);
    case 'loan': return parseLoan(lines, meta);
    case 'bank': return parseBank(lines, meta);
    case 'sub': return parseSubscription(text, meta) || { kind: 'unknown', confidence: 0 };
    case 'offer': return parseOffer(text, meta) || { kind: 'unknown', confidence: 0 };
    default: return { kind: 'unknown', confidence: 0 };
  }
}

// PDF bytes → {result, text, password}
export async function parsePdf(bytes, passwords, meta = {}) {
  const r = await readPdf(bytes, passwords);
  const result = parseLines(r.lines, { ...meta, cells: r.cells });
  return { result, text: r.text, password: r.password, pages: r.pages };
}

// Plain text that a person pasted (SMS, e-mail body)
export function parseText(text, meta = {}) {
  const sms = parseEPFSms(text);
  if (sms) return sms;
  // A bank or card alert (spend, UPI payment, card bill), unless the person said what the text is.
  if (!meta.kind || meta.kind === 'unknown' || meta.kind === 'spend') {
    const alert = (meta.kind === 'spend' ? parseAlertMail : parseBankSms)(text, { date: meta.date, from: meta.from });
    if (alert) return alert;
  }
  const lines = String(text).split(/\r?\n/);
  const r = parseLines(lines, meta);
  if (r.kind !== 'unknown') return r;
  return parseSubscription(text, meta) || parseOffer(text, meta) || r;
}

export { detectKind };
