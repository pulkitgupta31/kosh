// Data layer. Same API everywhere; the backend is picked at boot:
//  - cloud:  the artifact's private per-person db (data/users/<id>/...), synced across devices
//  - local:  IndexedDB on this device (self-hosted, or artifact without db)
//  - memory: nothing persists (last resort), also used for the sample-data demo
import { use, inClaude } from './platform.js';
import { uid, sleep, errText } from './util.js';

export const COLS = ['cards', 'stmts', 'subs', 'policies', 'holdings', 'epf', 'loans', 'offers', 'docs', 'mail', 'spends'];

const listeners = new Set();
const blank = () => {
  const o = { settings: {} };
  for (const c of COLS) o[c] = new Map();
  return o;
};
let real = blank();
let demo = null;
let backend = null;

export const status = {
  mode: 'loading', // cloud | local | memory
  ready: false,
  fresh: false,
  saving: 0,
  error: null,
  note: null,
};

let emitQueued = false;
function emit() {
  if (emitQueued) return;
  emitQueued = true;
  queueMicrotask(() => {
    emitQueued = false;
    for (const f of listeners) {
      try { f(); } catch (e) { console.error(e); }
    }
  });
}
export function subscribe(f) {
  listeners.add(f);
  return () => listeners.delete(f);
}

const data = () => demo || real;
export const isDemo = () => !!demo;
export const all = (col) => [...data()[col].values()];
export const get = (col, id) => (id ? data()[col].get(id) : undefined);
export const settings = () => data().settings;

export function put(col, obj) {
  const now = Date.now();
  const o = { ...obj };
  if (!o.id) o.id = uid();
  if (!o.createdAt) o.createdAt = now;
  o.updatedAt = now;
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  data()[col].set(o.id, o);
  emit();
  if (!demo) schedule(col, o.id, o);
  return o;
}
export function patch(col, id, part) {
  const cur = get(col, id);
  return cur ? put(col, { ...cur, ...part }) : null;
}
export function del(col, id) {
  data()[col].delete(id);
  emit();
  if (!demo) schedule(col, id, null);
}
export function setSettings(part) {
  const d = data();
  d.settings = { ...d.settings, ...part };
  emit();
  if (!demo) schedule('_settings', 'profile', d.settings);
}

// ---------- write queue: one write at a time per document, latest value wins ----------
const pending = new Map();
const running = new Set();
function schedule(col, id, obj) {
  const key = col + '/' + id;
  pending.set(key, { col, id, obj });
  if (!running.has(key)) run(key);
}
async function run(key) {
  running.add(key);
  status.saving++;
  emit();
  try {
    while (pending.has(key)) {
      const job = pending.get(key);
      pending.delete(key);
      if (!backend) continue;
      try {
        if (job.col === '_settings') await backend.writeSettings(job.obj);
        else if (job.obj === null) await backend.remove(job.col, job.id);
        else await backend.write(job.col, job.id, job.obj);
        status.error = null;
      } catch (e) {
        const code = e && e.code;
        if ((code === 'unavailable' || code === 'resource_exhausted') && !job.retried && !pending.has(key)) {
          job.retried = true;
          await sleep(700 + Math.random() * 900);
          pending.set(key, job);
        } else {
          status.error =
            code === 'quota_exceeded'
              ? 'Storage is full. Delete old documents in Inbox to free space.'
              : 'Could not save: ' + errText(e);
        }
      }
    }
  } finally {
    running.delete(key);
    status.saving--;
    emit();
  }
}
// Resolves once every change so far has been written (or failed to be). → true if all were saved
export async function settled(timeout = 15000) {
  const end = Date.now() + timeout;
  while ((pending.size || running.size) && Date.now() < end) await sleep(40);
  return !pending.size && !running.size && !status.error;
}
const busy = (col, id) => pending.has(col + '/' + id) || running.has(col + '/' + id);

// ---------- backends ----------
async function initCloud(db, me) {
  const base = `data/users/${me}`;
  const colRef = (c) => db.collection(`${base}/lists/${c}`);
  const profRef = db.doc(`${base}/profile`);
  backend = {
    write: (c, id, o) => colRef(c).doc(id).set(o),
    remove: (c, id) => colRef(c).doc(id).delete(),
    writeSettings: (o) => profRef.set(o),
  };
  const seen = new Set(), fresh = new Set();
  const total = COLS.length + 1;
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) { done = true; resolve(); }
    };
    const check = () => {
      if (fresh.size === total) { status.fresh = true; status.note = null; finish(); }
      emit();
    };
    setTimeout(() => {
      if (seen.size === total) finish();
    }, 4000);
    setTimeout(() => {
      if (!status.fresh) status.note = 'Still connecting to your saved data. What you see may be out of date.';
      emit();
      finish();
    }, 10000);
    for (const c of COLS) {
      colRef(c).onSnapshot(
        (snap) => {
          const m = new Map();
          for (const d of snap.docs) m.set(d.id, { ...d.data(), id: d.id });
          // keep local versions of documents we are still writing
          for (const [id, v] of real[c]) if (busy(c, id)) m.set(id, v);
          for (const id of [...m.keys()]) if (busy(c, id) && !real[c].has(id)) m.delete(id);
          real[c] = m;
          seen.add(c);
          if (!snap.metadata.fromCache) fresh.add(c);
          check();
        },
        (e) => {
          status.error = 'Sync stopped: ' + errText(e);
          seen.add(c); fresh.add(c);
          check();
        },
      );
    }
    profRef.onSnapshot(
      (snap) => {
        if (!busy('_settings', 'profile')) real.settings = snap.exists ? { ...snap.data() } : {};
        seen.add('_p');
        if (!snap.metadata.fromCache) fresh.add('_p');
        check();
      },
      () => { seen.add('_p'); fresh.add('_p'); check(); },
    );
  });
}

const IDB_VERSION = 2; // 2: 'spends' (single spends from bank texts)
function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('kosh', IDB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const c of COLS) if (!db.objectStoreNames.contains(c)) db.createObjectStore(c, { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'k' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('Storage is blocked by another tab'));
  });
}
const idbReq = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function initLocal() {
  const idb = await idbOpen();
  const tx = (store, mode = 'readonly') => idb.transaction(store, mode).objectStore(store);
  for (const c of COLS) {
    const rows = await idbReq(tx(c).getAll());
    real[c] = new Map(rows.map((r) => [r.id, r]));
  }
  const s = await idbReq(tx('kv').get('settings'));
  real.settings = s ? s.v : {};
  backend = {
    write: (c, id, o) => idbReq(tx(c, 'readwrite').put(o)),
    remove: (c, id) => idbReq(tx(c, 'readwrite').delete(id)),
    writeSettings: (o) => idbReq(tx('kv', 'readwrite').put({ k: 'settings', v: o })),
  };
  try { navigator.storage?.persist?.(); } catch {}
}

export async function init() {
  if (inClaude) {
    const [db, user] = await Promise.all([use('db'), use('user')]);
    let me = null;
    if (db && user) {
      try { me = await user.id(); } catch { me = null; }
    }
    if (db && me) {
      try {
        await initCloud(db, me);
        status.mode = 'cloud';
        status.ready = true;
        emit();
        return;
      } catch (e) {
        console.warn('cloud store failed', e);
      }
    }
  }
  try {
    await initLocal();
    status.mode = 'local';
    status.fresh = true;
  } catch (e) {
    console.warn('local store failed', e);
    status.mode = 'memory';
    status.fresh = true;
    status.note = 'This browser is not letting Kosh save anything. Your changes will be lost when you close it.';
  }
  status.ready = true;
  emit();
}

// ---------- demo (sample data, never saved) ----------
export function enterDemo(dataset) {
  const d = blank();
  for (const c of COLS) for (const o of dataset[c] || []) d[c].set(o.id, o);
  d.settings = { ...(dataset.settings || {}) };
  demo = d;
  emit();
}
export function exitDemo() {
  demo = null;
  emit();
}

// ---------- bulk ----------
export function exportAll() {
  const out = { app: 'kosh', version: 1, exportedAt: new Date().toISOString(), settings: real.settings, data: {} };
  for (const c of COLS) out.data[c] = [...real[c].values()];
  return out;
}
export function importAll(json) {
  if (!json || json.app !== 'kosh' || !json.data) throw new Error('This is not a Kosh backup file');
  let n = 0;
  for (const c of COLS) {
    for (const o of json.data[c] || []) {
      if (o && o.id) { put(c, o); n++; }
    }
  }
  if (json.settings) setSettings(json.settings);
  return n;
}
export function clearAll() {
  for (const c of COLS) for (const id of [...real[c].keys()]) del(c, id);
}
export function counts() {
  const o = {};
  for (const c of COLS) o[c] = data()[c].size;
  return o;
}
