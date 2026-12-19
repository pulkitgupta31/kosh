// Look through every connected mailbox for statements, policies, receipts and offers.
import * as store from '../store.js';
import { inClaude } from '../platform.js';
import { mailQueries } from './queries.js';
import { gmailMcpProvider } from './gmail-mcp.js';
import { gmailApiProvider } from './gmail-api.js';
import { outlookProvider } from './outlook-api.js';
import { imapProvider } from './imap-bridge.js';
import { accounts, tokenFor } from './oauth.js';
import { isPdf } from './msg.js';
import { importBytes, importText, setRefetch, last4Hints } from '../importer.js';
import { subMerchant } from '../data/categories.js';
import { addDays, today, errText } from '../util.js';

export function providers() {
  if (inClaude) return [{ ...gmailMcpProvider(), field: 'q' }];
  return accounts().map((a) =>
    a.provider === 'outlook' ? { ...outlookProvider(a, tokenFor), field: 'kql' }
    : a.provider === 'imap' ? { ...imapProvider(a), field: 'imap' }
    : { ...gmailApiProvider(a, tokenFor), field: 'q' });
}

export const sync = { running: false, progress: null, result: null };
const subs = new Set();
export const onSync = (f) => { subs.add(f); return () => subs.delete(f); };
const emit = () => subs.forEach((f) => { try { f(); } catch {} });

const STOP = new Set(['needs_reauth', 'not_granted', 'consent_required', 'capability_disabled', 'blocked_by_policy', 'server_not_connected', 'selection_required', 'rate_limited', 'unavailable', 'self_only', 'bridge_missing', 'bridge_unreachable', 'bridge_key']);

setRefetch(async (doc) => {
  const p = providers().find((x) => x.id === doc.account);
  if (!p) throw new Error('That mailbox is not connected any more');
  const m = await p.message({ id: doc.messageId });
  const same = (m.attachments || []).filter((x) => x.filename === doc.filename);
  const a = same[doc.attNth || 0] || same[0];
  if (!a) throw new Error('The attachment is no longer in that e-mail');
  return p.attachment(m, { ...a, nth: doc.attNth || 0 });
});

function count(doc, t) {
  if (!doc) return;
  if (doc.status === 'applied') t.saved++;
  else if (doc.status === 'review') t.review++;
  else if (doc.status === 'locked') t.locked++;
}

export async function syncAll({ full = false, only = null, ai = false } = {}) {
  if (sync.running) return sync.result;
  sync.running = true;
  sync.result = null;
  emit();
  const t = { messages: 0, saved: 0, review: 0, locked: 0, errors: [], stopped: null };
  try {
    for (const p of providers()) {
      if (only && p.id !== only) continue;
      try {
        await syncOne(p, { full, t, ai });
      } catch (e) {
        t.stopped = { provider: p.label, code: e?.code, message: errText(e), account: e?.account };
      }
    }
  } finally {
    sync.running = false;
    sync.progress = null;
    sync.result = t;
    emit();
  }
  return t;
}

async function syncOne(p, { full, t, ai }) {
  const st = store.get('mail', p.id) || { id: p.id, seen: [] };
  const seen = new Set(st.seen || []);
  const since = !full && st.lastSyncDate ? addDays(st.lastSyncDate, -3) : null;
  const save = (extra = {}) => store.put('mail', { ...st, label: p.label, seen: [...seen].slice(-4000), ...extra });
  const queries = mailQueries(since, { issuers: [...new Set(store.all('cards').map((c) => c.issuerId).filter(Boolean))] });
  for (let qi = 0; qi < queries.length; qi++) {
    const q = queries[qi];
    sync.progress = { provider: p.label, step: q.label, qi: qi + 1, qn: queries.length, done: 0, total: 0 };
    emit();
    let list;
    try {
      list = await p.search(q[p.field], q.max);
    } catch (e) {
      if (STOP.has(e?.code)) throw e;
      t.errors.push(`${q.label}: ${errText(e)}`);
      continue;
    }
    const fresh = list.filter((m) => m.id && !seen.has(m.id));
    sync.progress.total = fresh.length;
    emit();
    for (const m0 of fresh) {
      t.messages++;
      try {
        if (q.prefilter === 'sub' && (m0.subject || m0.from || m0.snippet) && !subMerchant(`${m0.from} ${m0.subject} ${m0.snippet}`)) {
          seen.add(m0.id);
        } else {
          const m = await p.message(m0);
          const meta = { source: 'email', from: m.from, subject: m.subject, date: m.date, messageId: m.id || m0.id, account: p.id, kind: q.kind, ai };
          const pdfs = q.attachments ? (m.attachments || []).filter(isPdf).slice(0, 3) : [];
          if (pdfs.length) {
            for (const a of pdfs) {
              if (a.size && a.size > 12e6) continue;
              const nth = (m.attachments || []).filter((x) => x.filename === a.filename).indexOf(a);
              const bytes = await p.attachment(m, { ...a, nth: Math.max(0, nth) });
              const r = await importBytes(bytes, { ...meta, filename: a.filename, attNth: nth > 0 ? nth : undefined, last4s: last4Hints(`${m.subject}\n${m.body || m.snippet || ''}`) });
              if (!r.skipped) count(r.doc, t);
            }
          } else if (q.body) {
            const r = await importText([m.subject, m.body || m.snippet].filter(Boolean).join('\n'), meta);
            if (r && !r.skipped) count(r.doc, t);
          }
          seen.add(m0.id);
        }
      } catch (e) {
        if (STOP.has(e?.code)) { save(); throw e; }
        t.errors.push(`${m0.subject || 'A message'}: ${errText(e)}`);
      }
      sync.progress.done++;
      emit();
    }
    save();
  }
  save({ lastSync: Date.now(), lastSyncDate: today() });
}
