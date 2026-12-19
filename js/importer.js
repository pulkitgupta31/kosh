// Bring a document in (a file, an e-mail attachment or pasted text), read it, save what it says,
// and keep a record of it in the Inbox. PDFs are unlocked with the password guesses from Settings.
import * as store from './store.js';
import { parsePdf, parseText } from './parse/index.js';
import { readPdf } from './parse/pdf.js';
import { candidates, remember, getProfile } from './parse/passwords.js';
import { aiExtract } from './parse/ai.js';
import { splitMessages, parseBankSms } from './parse/sms.js';
import { applyParsed, confident, canApply, undoApplied } from './ingest.js';
import { errText, today, uid, inr, sum } from './util.js';

const bytesCache = new Map(); // doc id → file bytes, this session only (never saved)
let refetch = null; // (doc) => Promise<Uint8Array>, set by mail sync for attachments
export const setRefetch = (f) => { refetch = f; };
export const canReopen = (doc) => bytesCache.has(doc.id) || (!!doc.messageId && !!doc.filename && !!refetch);

const fromEmail = (meta) => meta.source === 'email';
function hasPdfHeader(b) {
  const n = Math.min(b.length - 4, 1024);
  for (let i = 0; i < n; i++) if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46) return true;
  return false;
}
export function senderKey(meta) {
  const m = String(meta.from || '').match(/@([\w.-]+)/);
  if (m) return m[1].toLowerCase();
  const f = String(meta.filename || meta.name || '').toLowerCase().replace(/\.[a-z0-9]+$/, '').match(/[a-z]{3,}/);
  return f ? 'file:' + f[0] : '';
}
// A key says two imports are the same document: an e-mail attachment, or a file the bridge handed over.
const keyOf = (meta) => meta.key || (meta.messageId ? `${meta.account || 'mail'}|${meta.messageId}|${meta.filename || 'body'}${meta.attNth ? '#' + meta.attNth : ''}` : null);
export const findByKey = (key) => (key ? store.all('docs').find((d) => d.key === key) : null);
const metaOf = (doc) => ({ source: doc.source, from: doc.from, subject: doc.subject, date: doc.date, messageId: doc.messageId, account: doc.account, filename: doc.filename, attNth: doc.attNth, name: doc.name, last4s: doc.last4s });
const passwordsFor = (meta, typed = []) => candidates({ profile: getProfile(), last4s: [...store.all('cards').map((c) => c.last4).filter(Boolean), ...(meta.last4s || [])], key: senderKey(meta), typed });

// Card endings an e-mail mentions ("card ending 1234", "XX1234"): many statement passwords use them.
export function last4Hints(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/(?:ending(?:\s+(?:with|in))?|ends\s+with|card\s*(?:no\.?|number)?\s*[:\-]?\s*[x*•]+|[x*•]{2,}[\s-]?)\s*[:\-]?\s*(\d{4})\b/gi)) out.add(m[1]);
  return [...out].slice(0, 4);
}

// What a record keeps of a parse once it is saved: no long lists.
function slim(r) {
  if (!r) return null;
  const { txns, holdings, rows, ...rest } = r;
  return { ...rest, txnCount: txns ? txns.length : undefined, holdingCount: holdings ? holdings.length : undefined };
}

function settle(doc, r, text, { auto = true } = {}) {
  if (r && canApply(r) && auto && store.settings().autoApply !== false && confident(r)) {
    try {
      const { summary, applied } = applyParsed(r, { ...metaOf(doc), docId: doc.id });
      return store.put('docs', { ...doc, kind: r.kind, status: 'applied', summary, appliedTo: applied, result: slim(r), text: undefined, error: undefined, appliedAt: Date.now(), smsKeys: r.fromSms && r.key ? [r.key] : undefined });
    } catch (e) {
      doc = { ...doc, error: errText(e) };
    }
  }
  const unknown = !r || !canApply(r);
  // Unrecognised mail is noted quietly so it is not fetched again; files and pastes wait for review.
  const status = unknown && fromEmail(doc) ? 'skipped' : 'review';
  return store.put('docs', { ...doc, kind: r?.kind || 'unknown', status, result: unknown ? null : r, text: text ? String(text).slice(0, 60000) : undefined });
}

function startDoc(meta, extra = {}) {
  const key = keyOf(meta);
  const old = (meta.docId && store.get('docs', meta.docId)) || findByKey(key);
  if (old && !['locked', 'failed'].includes(old.status)) return { old };
  return {
    doc: {
      ...(old || { id: 'd' + uid() }), key: key || undefined, name: meta.filename || meta.name || meta.subject || 'Document', source: meta.source || 'upload',
      from: meta.from, subject: meta.subject, date: meta.date || today(), messageId: meta.messageId, account: meta.account, filename: meta.filename || meta.name,
      attNth: meta.attNth || undefined, last4s: meta.last4s && meta.last4s.length ? meta.last4s : undefined, ...extra,
    },
  };
}

export async function importFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return importBytes(bytes, { source: 'upload', filename: file.name, name: file.name });
}

// → {doc, skipped?}
export async function importBytes(bytes, meta = {}) {
  const s = startDoc(meta, { size: bytes.length });
  if (s.old) return { doc: s.old, skipped: true };
  const doc = s.doc;
  if (!hasPdfHeader(bytes)) {
    const text = new TextDecoder().decode(bytes.slice(0, 300000));
    if (/[\x00-\x08\x0e-\x1a]/.test(text.slice(0, 2000))) {
      return { doc: store.put('docs', { ...doc, kind: 'unknown', status: fromEmail(meta) ? 'skipped' : 'failed', error: 'Kosh reads PDF statements and text. This file is neither.' }) };
    }
    return importText(text, meta, doc);
  }
  let r;
  try {
    r = await parsePdf(bytes, passwordsFor(meta, meta.typed || []), { subject: meta.subject, from: meta.from, filename: meta.filename || meta.name, kind: meta.kind && meta.kind !== 'sub' && meta.kind !== 'offer' ? meta.kind : undefined });
  } catch (e) {
    bytesCache.set(doc.id, bytes);
    if (e?.code === 'password') return { doc: store.put('docs', { ...doc, kind: 'unknown', status: 'locked', error: e.message, tried: e.tried }) };
    return { doc: store.put('docs', { ...doc, kind: 'unknown', status: 'failed', error: errText(e) }) };
  }
  if (r.password) remember(senderKey(meta), r.password);
  let result = r.result;
  if ((!canApply(result) || !confident(result)) && meta.ai && r.text.trim()) {
    try { result = await aiExtract(r.text, { kind: canApply(result) ? result.kind : undefined, subject: meta.subject, from: meta.from, filename: meta.filename }); } catch { /* keep the heuristic result */ }
  }
  if (!canApply(result) || !confident(result)) bytesCache.set(doc.id, bytes);
  else bytesCache.delete(doc.id);
  return { doc: settle({ ...doc, pages: r.pages, unlocked: !!r.password, error: undefined }, result, r.text) };
}

// Pasted text or an e-mail body. Returns null for mail that is not about money.
export async function importText(text, meta = {}, started = null) {
  let doc = started;
  if (!doc) {
    const s = startDoc(meta);
    if (s.old) return { doc: s.old, skipped: true };
    doc = s.doc;
  }
  const r = parseText(text, { subject: meta.subject, from: meta.from, date: meta.date, filename: meta.filename, kind: meta.kind });
  if (r.kind === 'cc' && !r.statementDate && meta.date) r.statementDate = meta.date;
  if (r.kind === 'cc' && r.confidence < 0.5) r.kind = 'unknown';
  if (!canApply(r) && fromEmail(meta)) return null;
  if (!doc.name || doc.name === 'Document') doc.name = meta.source === 'paste' ? 'Pasted text' : doc.name;
  return { doc: settle(doc, canApply(r) ? r : null, text) };
}

export async function unlock(docId, password) {
  const doc = store.get('docs', docId);
  if (!doc) throw new Error('This document is gone');
  let bytes = bytesCache.get(docId);
  if (!bytes && doc.messageId && refetch) bytes = await refetch(doc);
  if (!bytes) throw new Error('Choose the file again to unlock it');
  const res = await importBytes(bytes, { ...metaOf(doc), typed: [password], docId });
  if (res.doc.status === 'locked') throw new Error('That password did not open it');
  return res.doc;
}

export async function aiRead(docId) {
  const doc = store.get('docs', docId);
  if (!doc) throw new Error('This document is gone');
  let text = doc.text;
  if (!text) {
    let bytes = bytesCache.get(docId);
    if (!bytes && doc.messageId && refetch) bytes = await refetch(doc);
    if (!bytes) throw new Error('Choose the file again so Claude can read it');
    text = (await readPdf(bytes, passwordsFor(doc))).text;
  }
  if (!text || !text.trim()) throw new Error('This PDF has no text in it (it may be a scanned image)');
  const r = await aiExtract(text, { kind: doc.kind && doc.kind !== 'unknown' ? doc.kind : undefined, subject: doc.subject, from: doc.from, filename: doc.filename || doc.name });
  if (!canApply(r)) {
    store.put('docs', { ...doc, status: 'review', error: 'Claude did not find a statement, policy or offer in it' });
    throw new Error('Claude did not find anything Kosh can save in it');
  }
  return settle({ ...doc, error: undefined }, r, text);
}

export function saveReviewed(docId, result) {
  const doc = store.get('docs', docId);
  const { summary, applied } = applyParsed(result, { ...metaOf(doc), docId });
  bytesCache.delete(docId);
  return store.put('docs', { ...doc, kind: result.kind, status: 'applied', summary, appliedTo: applied, result: slim(result), text: undefined, error: undefined, appliedAt: Date.now() });
}
export function ignoreDoc(docId) {
  const doc = store.get('docs', docId);
  bytesCache.delete(docId);
  return store.put('docs', { ...doc, status: 'ignored', text: undefined, result: slim(doc.result) });
}
export function undoDoc(docId) {
  const doc = store.get('docs', docId);
  const n = undoApplied(doc.appliedTo || []);
  store.put('docs', { ...doc, status: 'undone', appliedTo: [] });
  return n;
}
export function forgetDoc(docId) {
  bytesCache.delete(docId);
  store.del('docs', docId);
}

// ---------- bank texts ----------
// Keys of the texts already imported: spends keep theirs, and each bank-texts import notes the ones it saved
// (card bills included). An import that is undone frees its texts to be imported again.
function seenTexts() {
  const seen = new Set(store.all('spends').map((s) => s.key).filter(Boolean));
  for (const d of store.all('docs')) if (d.status === 'applied') for (const k of d.smsKeys || []) seen.add(k);
  return seen;
}

// The file the iPhone Shortcut keeps in iCloud Drive (or several texts pasted together). Every new spend,
// money in, account balance and card bill in it is saved; texts already imported and texts that are not bank
// alerts are skipped. One Inbox entry sums it up and can undo the lot.
// → {doc|null, spends, credits, balances, transfers, bills, same, other}
export async function importBankTexts(text, meta = {}) {
  return importBankMessages(splitMessages(text), meta);
}

// The same for texts that are already one per message ({ text, date, from, ref }), such as those the texts
// inbox on the bridge hands over. The result also lists the refs of texts that could not be saved.
export async function importBankMessages(msgs, meta = {}) {
  const failedRefs = [];
  const seen = seenTexts();
  const docId = 'd' + uid();
  const n = { spends: 0, credits: 0, balances: 0, transfers: 0, bills: 0, same: 0, other: 0, failed: 0 };
  const applied = [], keys = [], amounts = [], inAmounts = [];
  for (const m of msgs) {
    const r = parseBankSms(m.text, { date: m.date, from: m.from });
    if (!r) { n.other++; continue; }
    if (seen.has(r.key)) { n.same++; continue; }
    seen.add(r.key);
    try {
      const res = applyParsed(r, { source: 'sms', date: m.date || r.date || today(), from: m.from || undefined, docId });
      applied.push(...res.applied);
      keys.push(r.key);
      if (r.kind === 'spend') { n.spends++; amounts.push(r.amount); } else if (r.kind === 'credit') { n.credits++; inAmounts.push(r.amount); }
      else if (r.kind === 'balance') n.balances++; else n.bills++;
    } catch {
      n.failed++;
      if (m.ref != null) failedRefs.push(m.ref);
    }
  }
  if (!keys.length) return { doc: null, ...n, failedRefs };
  // Transfers between your own accounts found by this import, old spends included (each pair counted once).
  const mine = new Set(applied.filter((a) => a.col === 'spends').map((a) => a.id));
  n.transfers = store.all('spends').filter((x) => x.cr && x.transferWith && (mine.has(x.id) || mine.has(x.transferWith))).length;
  const list = [
    n.spends && `${n.spends} spend${n.spends === 1 ? '' : 's'} (${inr(sum(amounts), { dec: true })})`,
    n.credits && `${n.credits} money in (${inr(sum(inAmounts), { dec: true })})`,
    n.balances && `${n.balances} balance${n.balances === 1 ? '' : 's'}`,
    n.bills && `${n.bills} card bill${n.bills === 1 ? '' : 's'}`,
  ].filter(Boolean);
  const summary = (list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list.at(-1) : list[0]) + ' from bank texts'
    + (n.transfers ? `; ${n.transfers} transfer${n.transfers === 1 ? '' : 's'} between your own accounts` : '');
  const doc = store.put('docs', {
    id: docId, name: meta.name || 'Bank texts', source: 'sms', date: today(), kind: n.spends ? 'spend' : n.credits ? 'credit' : n.balances ? 'balance' : 'cc', status: 'applied',
    summary, appliedTo: applied, smsKeys: keys, appliedAt: Date.now(),
  });
  return { doc, ...n, failedRefs };
}

export async function importBankTextsFile(file) {
  const text = await file.text();
  if (/[\x00-\x08\x0e-\x1a]/.test(text.slice(0, 2000))) throw new Error('This is not a text file. Choose the file your Shortcut saves texts to.');
  return importBankTexts(text, { name: file.name || 'Bank texts' });
}
