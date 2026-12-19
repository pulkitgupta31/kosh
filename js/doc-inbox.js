// PDFs the iPhone Shortcut "Send to Kosh" sent to your bridge's documents inbox (api/docs.js), such as the EPF
// passbook you open after signing in to EPFO yourself. Kosh collects them when it opens and every time you
// switch back to it, reads them on this device like any imported PDF, and only once what they say is saved
// here tells the inbox to delete them. A locked PDF stays on the bridge (3 days at most) until you unlock it.
import * as store from './store.js';
import { local } from './platform.js';
import { bridge, bridgeReady } from './mail/imap-bridge.js';
import { bridgeRoute } from './sms-inbox.js';
import { importBytes } from './importer.js';
import { b64ToBytes } from './util.js';

const MIN_GAP = 60_000; // between automatic checks
const EPFO_WINDOW = 30 * 60_000; // after you tap Update on the EPF page, check on every return for this long

// EPFO's own passbook site. You sign in there yourself; Kosh never sees your UAN password or the captcha.
export const EPFO_PASSBOOK = 'https://passbook.epfindia.gov.in/';

// You tapped Update on the EPF page: until the passbook arrives (or half an hour passes), every switch back to
// Kosh checks the bridge at once.
export const markWaiting = () => local.set('epfWaiting', Date.now());
export const waitingSince = () => {
  const t = Number(local.get('epfWaiting', 0)) || 0;
  return t && Date.now() - t < EPFO_WINDOW ? t : 0;
};
export const stopWaiting = () => local.set('epfWaiting', 0);

export const lastDocsCheck = () => local.get('docsInbox', null); // { at, ok, added, message }
const note = (v) => local.set('docsInbox', { at: Date.now(), ...v });
const err = (code, message) => Object.assign(new Error(message), { code });

async function call(body, b) {
  let r;
  try {
    r = await fetch(bridgeRoute('docs', b), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kosh-Key': b.key }, body: JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw err('unreachable', 'Could not reach your bridge');
  }
  const j = await r.json().catch(() => null);
  if (r.ok && j) return j;
  if (r.status === 403 || j?.code === 'bad_key') throw err('bad_key', 'Your bridge did not accept its key. Check it in Settings.');
  if (j?.code === 'no_storage') throw err('no_storage', 'The inbox on your bridge has no storage yet. The README says how to add it.');
  if (r.status === 404 && !j) throw err('no_inbox', 'Your bridge cannot take PDFs yet. Redeploy it from the latest Kosh.');
  throw err(j?.code || 'error', j?.message || `Your bridge answered ${r.status}`);
}

let running = null;
let lastAuto = 0;

// → { docs: [doc], applied, review, locked, failed, same } or null when there is nothing to do (no bridge, sample
// data, nowhere to save, or an automatic check too soon after the last one).
export function checkDocs({ auto = false } = {}) {
  if (!bridgeReady() || store.isDemo() || !store.status.ready || store.status.mode === 'memory') return Promise.resolve(null);
  if (auto && !waitingSince() && Date.now() - lastAuto < MIN_GAP) return Promise.resolve(null);
  if (auto) lastAuto = Date.now();
  if (!running) running = collect().finally(() => { running = null; });
  return running;
}

async function collect() {
  const b = bridge();
  const out = { docs: [], applied: 0, review: 0, locked: 0, failed: 0, same: 0 };
  try {
    const { files = [] } = await call({ op: 'list' }, b);
    const done = [];
    for (const f of files) {
      let got;
      try { got = await call({ op: 'get', id: f.id }, b); } catch (e) { if (e.code === 'gone') continue; throw e; }
      const { doc, skipped } = await importBytes(b64ToBytes(got.data), { source: 'share', name: got.name || 'Shared PDF', filename: got.name || undefined, key: `bridge|${f.id}` });
      if (skipped) { out.same++; done.push(f.id); continue; } // the same file, already read on this device
      out.docs.push(doc);
      if (doc.status === 'applied') out.applied++;
      else if (doc.status === 'locked') out.locked++;
      else if (doc.status === 'failed') out.failed++;
      else out.review++;
      // A locked PDF waits on the bridge so it can be unlocked later; one Kosh cannot read at all expires there.
      if (!['locked', 'failed'].includes(doc.status)) done.push(f.id);
    }
    if (done.length) {
      if (!(await store.settled())) throw err('not_saved', 'Kosh could not save the shared PDF on this device, so it waits on your bridge');
      await call({ op: 'ack', ids: done }, b);
    }
    if (out.docs.some((d) => d.status === 'applied' && d.kind === 'epf')) stopWaiting();
    note({ ok: true, added: out.applied });
    return out;
  } catch (e) {
    note({ ok: false, message: e.message || 'Could not check for shared PDFs' });
    throw e;
  }
}

// One line for a toast. → '' when nothing new came in
export function docsLine(r) {
  if (!r) return '';
  if (!r.docs.length) return r.same ? 'Kosh already has the PDF you shared' : '';
  const epf = r.docs.find((d) => d.status === 'applied' && d.kind === 'epf');
  if (epf) return `Passbook read. ${epf.summary}`;
  if (r.applied) return r.docs.find((d) => d.status === 'applied').summary;
  if (r.locked) return 'The PDF you shared is locked. Open it in Inbox to enter its password.';
  if (r.review) return 'The PDF you shared is in Inbox to check';
  return 'Kosh could not read the PDF you shared. It is in Inbox.';
}
