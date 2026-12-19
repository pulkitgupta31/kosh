// Bank texts that the iPhone Shortcut sent to your bridge's texts inbox (api/sms.js). Kosh collects the new
// ones when it opens, when it comes back to the screen, and on Inbox → Bank texts → Check for new texts. They
// go through the same reader and duplicate check as the texts file, and only once they are saved on this
// device does Kosh tell the inbox to delete them.
import * as store from './store.js';
import { local } from './platform.js';
import { bridge, bridgeReady } from './mail/imap-bridge.js';
import { importBankMessages } from './importer.js';
import { headerDate } from './parse/sms.js';

const MIN_GAP = 60_000; // between automatic checks
const MAX_ROUNDS = 10; // of up to 200 texts each

// The inboxes sit next to the mail bridge: https://….vercel.app/api/sms (texts), …/api/docs (PDFs)
export function bridgeRoute(name, b = bridge()) {
  if (!b.url) return '';
  const u = new URL(b.url);
  u.pathname = u.pathname.replace(/\/api\/[^/]*$/, '') + '/api/' + name;
  u.search = '';
  return u.toString();
}
export const inboxUrl = (b = bridge()) => bridgeRoute('sms', b);

export const lastCheck = () => local.get('smsInbox', null); // { at, ok, added, message }
const note = (v) => local.set('smsInbox', { at: Date.now(), ...v });

const err = (code, message) => Object.assign(new Error(message), { code });

async function call(body, b) {
  let r;
  try {
    r = await fetch(inboxUrl(b), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kosh-Key': b.key }, body: JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw err('unreachable', 'Could not reach your bridge');
  }
  const j = await r.json().catch(() => null);
  if (r.ok && j) return j;
  if (r.status === 403 || j?.code === 'bad_key') throw err('bad_key', 'Your bridge did not accept its key. Check it in Settings.');
  if (j?.code === 'no_storage') throw err('no_storage', 'The texts inbox on your bridge has no storage yet. The README says how to add it.');
  if (r.status === 404 && !j) throw err('no_inbox', 'Your bridge has no texts inbox yet. Redeploy it from the latest Kosh.');
  throw err(j?.code || 'error', j?.message || `Your bridge answered ${r.status}`);
}

let running = null;
let lastAuto = 0;

// → { added: { spends, credits, balances, bills, transfers, same, other }, doc } or null when there is nothing
// to do (no bridge, sample data, or nowhere to save).
export function checkTexts({ auto = false } = {}) {
  if (!bridgeReady() || store.isDemo() || !store.status.ready || store.status.mode === 'memory') return Promise.resolve(null);
  if (auto && Date.now() - lastAuto < MIN_GAP) return Promise.resolve(null);
  if (auto) lastAuto = Date.now();
  if (!running) running = collect().finally(() => { running = null; });
  return running;
}

async function collect() {
  const b = bridge();
  const total = { spends: 0, credits: 0, balances: 0, bills: 0, transfers: 0, same: 0, other: 0, failed: 0, docs: [] };
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const { texts = [], more } = await call({ op: 'list' }, b);
      if (!texts.length) break;
      const msgs = texts.map((t) => ({ text: String(t.text || ''), date: headerDate(t.date) || null, from: t.from || null, ref: t.id }));
      const r = await importBankMessages(msgs, { name: 'Bank texts from your iPhone' });
      for (const k of ['spends', 'credits', 'balances', 'bills', 'transfers', 'same', 'other', 'failed']) total[k] += r[k] || 0;
      if (r.doc) total.docs.push(r.doc);
      // Only what is safely saved here is deleted there. A text that could not be saved waits for next time.
      if (!(await store.settled())) throw err('not_saved', 'Kosh could not save the new texts on this device, so they wait on your bridge');
      const failed = new Set(r.failedRefs || []);
      const done = texts.map((t) => t.id).filter((id) => !failed.has(id));
      for (let i = 0; i < done.length; i += 500) await call({ op: 'ack', ids: done.slice(i, i + 500) }, b);
      if (!more || !done.length) break;
    }
    const added = total.spends + total.credits + total.balances + total.bills;
    note({ ok: true, added });
    return total;
  } catch (e) {
    note({ ok: false, message: e.message || 'Could not check for new texts' });
    throw e;
  }
}

// One line for a toast. → '' when nothing new came in
export function textsLine(r) {
  if (!r) return '';
  const parts = [
    r.spends && `${r.spends} spend${r.spends === 1 ? '' : 's'}`,
    r.credits && `${r.credits} money in`,
    r.balances && `${r.balances} balance${r.balances === 1 ? '' : 's'}`,
    r.bills && `${r.bills} card bill${r.bills === 1 ? '' : 's'}`,
  ].filter(Boolean);
  if (!parts.length) return '';
  return `New bank texts: ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0]}`;
}
