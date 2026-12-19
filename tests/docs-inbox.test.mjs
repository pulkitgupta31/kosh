// The documents inbox on the bridge (api/docs.js), Kosh collecting from it (js/doc-inbox.js), and EPF
// passbooks for several years adding up. Every passbook here is made up: fictional names, IDs and amounts.
import './node-polyfill.mjs';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { readFileSync } from 'node:fs';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const root = new URL('../', import.meta.url);
const pdfjs = await import(new URL('vendor/pdf.min.mjs', root).href);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', root).href;
const { setPdfLib } = await import('../js/parse/pdf.js');
setPdfLib(pdfjs);

const KEY = 'test-key-0123456789abcdef';
const TOKEN = 'redis-test-token';
const PASSBOOK = readFileSync(new URL('tests/fixtures/epf.pdf', root));
const OTHER_PDF = readFileSync(new URL('tests/fixtures/policy_health.pdf', root));

// ---------- a stand-in for Upstash Redis (only the commands the inbox uses) ----------
const kv = new Map(); // key → { v, exp }
const zsets = new Map();
let redisCalls = 0;
const zset = (k) => zsets.get(k) || zsets.set(k, new Map()).get(k);
const live = (k) => { const e = kv.get(k); if (e && e.exp && e.exp < Date.now()) { kv.delete(k); return null; } return e || null; };
function exec([cmd, ...a]) {
  switch (cmd.toUpperCase()) {
    case 'SET': {
      const [k, v, ...opt] = a;
      if (opt.includes('NX') && live(k)) return null;
      const ex = opt.indexOf('EX');
      kv.set(k, { v, exp: ex >= 0 ? Date.now() + Number(opt[ex + 1]) * 1000 : 0 });
      return 'OK';
    }
    case 'GET': return live(a[0])?.v ?? null;
    case 'MGET': return a.map((k) => live(k)?.v ?? null);
    case 'DEL': { let n = 0; for (const k of a) if (kv.delete(k)) n++; return n; }
    case 'EXPIRE': return 1;
    case 'ZADD': {
      const [k, ...rest] = a;
      const nx = rest[0] === 'NX';
      const [score, m] = nx ? rest.slice(1) : rest;
      const z = zset(k);
      if (nx && z.has(m)) return 0;
      const added = z.has(m) ? 0 : 1;
      z.set(m, Number(score));
      return added;
    }
    case 'ZCARD': return zset(a[0]).size;
    case 'ZREM': { const z = zset(a[0]); let n = 0; for (const m of a.slice(1)) if (z.delete(m)) n++; return n; }
    case 'ZREMRANGEBYSCORE': {
      const z = zset(a[0]); const hi = Number(a[2]); let n = 0;
      for (const [m, s] of z) if (s <= hi) { z.delete(m); n++; }
      return n;
    }
    case 'ZRANGE': {
      const sorted = [...zset(a[0])].sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1)).map((x) => x[0]);
      return sorted.slice(Number(a[1]), Number(a[2]) + 1);
    }
    default: throw new Error('unknown command ' + cmd);
  }
}
const redisServer = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  res.setHeader('content-type', 'application/json');
  if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.statusCode = 401; return res.end('{"error":"Unauthorized"}'); }
  redisCalls++;
  const list = JSON.parse(Buffer.concat(chunks).toString());
  res.end(JSON.stringify(list.map((c) => { try { return { result: exec(c) }; } catch (e) { return { error: e.message }; } })));
});

let http, base;
const printed = [];
const realConsole = { log: console.log, warn: console.warn, error: console.error, info: console.info };

before(async () => {
  await new Promise((r) => redisServer.listen(0, '127.0.0.1', r));
  process.env.KOSH_BRIDGE_KEY = KEY;
  process.env.KOSH_ALLOWED_ORIGINS = 'https://kosh.example';
  process.env.KV_REST_API_URL = `http://127.0.0.1:${redisServer.address().port}/`;
  process.env.KV_REST_API_TOKEN = TOKEN;
  const { default: handler } = await import('../api/docs.js');
  http = createServer((req, res) => handler(req, res));
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${http.address().port}`;
  for (const k of Object.keys(realConsole)) console[k] = (...a) => { printed.push(a.map(String).join(' ')); realConsole[k](...a); };
});
after(async () => {
  Object.assign(console, realConsole);
  await new Promise((r) => http.close(r));
  await new Promise((r) => redisServer.close(r));
});
beforeEach(() => { kv.clear(); zsets.clear(); });

// What the "Send to Kosh" Shortcut sends: Base64 Encode (which may wrap lines), then Get Contents of URL.
async function post(body, { key = KEY, raw } = {}) {
  const r = await fetch(`${base}/api/docs`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosh-key': key }, body: raw ?? JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
// A body over the limit, on its own connection: the bridge answers and closes it without reading the rest.
function bigPost(body) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${base}/api/docs`, { method: 'POST', agent: false, headers: { 'content-type': 'application/json', 'x-kosh-key': KEY } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString()) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const wrap = (b) => b.toString('base64').replace(/.{76}/g, '$&\n');
const send = (bytes, extra = {}) => post({ data: wrap(bytes), ...extra });

// ---------- the bridge ----------

test('GET says whether the key and the storage are set', async () => {
  const j = await (await fetch(`${base}/api/docs`)).json();
  assert.deepEqual(j, { service: 'kosh-docs-inbox', version: 1, ready: true, storage: true });
  assert.ok(!JSON.stringify(j).includes(KEY));
});

test('a wrong or missing key is refused before storage is touched', async () => {
  const calls = redisCalls;
  assert.equal((await post({ data: wrap(PASSBOOK) }, { key: 'nope-nope-nope-nope' })).status, 403);
  assert.equal((await post({ data: wrap(PASSBOOK) }, { key: '' })).status, 403);
  assert.equal(redisCalls, calls);
});

test('a PDF is kept once, and every answer has a message for the Shortcut to show', async () => {
  const a = await send(PASSBOOK, { name: 'passbook.pdf' });
  assert.equal(a.status, 200);
  assert.deepEqual([a.json.kept, a.json.duplicate], [true, false]);
  assert.match(a.json.message, /Sent to Kosh/);
  const b = await send(PASSBOOK);
  assert.equal(b.json.duplicate, true);
  assert.match(b.json.message, /already/);
  assert.equal(zset('kosh:docs:index').size, 1);
  const [item] = [...kv.values()];
  assert.ok(item.exp - Date.now() <= 3 * 86400e3, 'kept 3 days at most');
});

test('anything but a PDF gets a clear answer, and nothing is kept', async () => {
  const notPdf = await send(Buffer.from('Dear member, this is not a PDF at all.'));
  assert.equal(notPdf.status, 415);
  assert.match(notPdf.json.message, /not a PDF/);
  assert.equal((await post({ data: '***' })).status, 400);
  assert.equal((await post({ op: 'what' })).status, 400);
  assert.equal((await post(null, { raw: '{not json' })).status, 400);
  const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3 * 1024 * 1024 + 10, 32)]);
  const tooBig = await bigPost(JSON.stringify({ data: big.toString('base64') }));
  assert.equal(tooBig.status, 413);
  assert.match(tooBig.json.message, /3 MB/);
  assert.equal(kv.size, 0);
});

test('Kosh lists files without their contents, gets one, and ack deletes it for good', async () => {
  await send(PASSBOOK, { name: 'passbook.pdf' });
  await send(OTHER_PDF);
  const { json: l } = await post({ op: 'list' });
  assert.equal(l.files.length, 2);
  assert.equal(l.files[0].name, 'passbook.pdf');
  assert.equal(l.files[1].name, 'Shared PDF');
  assert.ok(!('data' in l.files[0]));
  const { json: g } = await post({ op: 'get', id: l.files[0].id });
  assert.ok(Buffer.from(g.data, 'base64').equals(PASSBOOK));
  assert.equal((await post({ op: 'get', id: 'f'.repeat(24) })).status, 404);
  assert.equal((await post({ op: 'get', id: '../etc' })).status, 400);
  const { json: a } = await post({ op: 'ack', ids: [l.files[0].id] });
  assert.equal(a.deleted, 1);
  assert.equal((await post({ op: 'list' })).json.files.length, 1);
});

test('a full inbox says to open Kosh', async () => {
  for (let i = 0; i < 20; i++) zset('kosh:docs:index').set(i.toString(16).padStart(24, '0'), Date.now());
  const r = await send(PASSBOOK);
  assert.equal(r.status, 507);
  assert.match(r.json.message, /Open Kosh/);
});

// ---------- Kosh ----------

const store = await import('../js/store.js');
const { setBridge } = await import('../js/mail/imap-bridge.js');
const { checkDocs, docsLine, markWaiting, waitingSince, lastDocsCheck } = await import('../js/doc-inbox.js');
const { bridgeRoute } = await import('../js/sms-inbox.js');
const { applyParsed } = await import('../js/ingest.js');
const { parseEPF } = await import('../js/parse/epf.js');

const reset = () => { for (const c of ['epf', 'docs', 'policies']) for (const x of store.all(c)) store.del(c, x.id); };

test('the documents inbox sits next to the mail bridge', () => {
  assert.equal(bridgeRoute('docs', { url: 'https://kosh-demo.vercel.app/api/imap', key: 'k' }), 'https://kosh-demo.vercel.app/api/docs');
});

test('after Update, the passbook shared from EPFO is read when Kosh comes back, then cleared', async () => {
  await store.init();
  store.status.mode = 'local'; // Node has no IndexedDB; pretend this device saves
  reset();
  setBridge({ url: `${base}/api/imap`, key: KEY });
  markWaiting();
  assert.ok(waitingSince());
  await send(PASSBOOK, { name: 'passbook.pdf' });

  const r = await checkDocs({ auto: true });
  assert.equal(r.applied, 1);
  const [e] = store.all('epf');
  assert.equal(e.memberId, 'MHBAN00123450000012345');
  assert.deepEqual([e.employee, e.employer, e.pension], [263600, 94460, 99750]);
  assert.match(docsLine(r), /^Passbook read\. EPF ACME/);
  assert.equal(store.all('docs').find((d) => d.source === 'share').status, 'applied');
  assert.equal(zset('kosh:docs:index').size, 0, 'the bridge is empty once Kosh has it');
  assert.equal(waitingSince(), 0, 'no longer waiting');
  assert.equal(lastDocsCheck().ok, true);

  // The same PDF shared again changes nothing and is still cleared.
  await send(PASSBOOK);
  const again = await checkDocs();
  assert.equal(again.applied, 0);
  assert.equal(again.same, 1);
  assert.equal(store.all('epf').length, 1);
  assert.deepEqual([store.all('epf')[0].employee, store.all('epf')[0].rows.length], [263600, 3]);
  assert.equal(zset('kosh:docs:index').size, 0);
});

test('a PDF Kosh could not save stays on the bridge', async () => {
  store.status.mode = 'local';
  reset();
  setBridge({ url: `${base}/api/imap`, key: KEY });
  await send(PASSBOOK);
  store.status.error = 'Storage is full.';
  try {
    await assert.rejects(checkDocs(), { code: 'not_saved' });
    assert.equal(zset('kosh:docs:index').size, 1);
  } finally {
    store.status.error = null;
  }
});

test('no bridge or a browser that cannot save: nothing is fetched', async () => {
  const calls = redisCalls;
  store.status.mode = 'memory';
  assert.equal(await checkDocs(), null);
  store.status.mode = 'local';
  setBridge({ url: '', key: '' });
  assert.equal(await checkDocs(), null);
  assert.equal(redisCalls, calls);
});

test('the bridge never prints a file', () => {
  const b64 = PASSBOOK.toString('base64').slice(0, 40);
  for (const line of printed) assert.ok(!line.includes(b64) && !line.includes('ACME'), 'a file was printed');
});

// ---------- passbooks for several years ----------

const L = (cells) => cells.join('   ');
const year = (fy, ob, months, int, close) => [
  "Employees' Provident Fund Organisation, India", 'Member Passbook',
  L(['Establishment ID/Name', 'MHBAN0012345000 / ACME TECHNOLOGIES PRIVATE LIMITED']),
  L(['Member ID/Name', 'MHBAN00123450000012345 / RAHUL SHARMA']), L(['UAN', '100123456789']),
  L([`OB Int. Updated upto 31/03/${fy}`, ...ob]),
  ...months.map(([m, d]) => L([m, d, 'CR', 'Cont. For Due-Month', '50,000', '15,000', '6,000', '4,750', '1,250'])),
  ...(int ? [L([`Int. Updated upto 31/03/${fy + 1}`, ...int])] : []),
  ...(close ? [L([`Closing Balance as on 31/03/${fy + 1}`, ...close])] : []),
];

test('the year-end interest line is read, and is never taken for a balance', () => {
  const r = parseEPF(year(2025, ['2,00,000', '80,000', '90,000'], [['Apr-2025', '15-05-2025'], ['May-2025', '15-06-2025']], ['17,000', '6,700', '0'], null));
  assert.deepEqual(r.interest, [{ asOf: '2026-03-31', employee: 17000, employer: 6700, pension: 0 }]);
  assert.deepEqual([r.employee, r.employer, r.pension], [200000 + 12000 + 17000, 80000 + 9500 + 6700, 92500]);
  assert.equal(r.asOf, '2026-03-31');
  // with a closing balance, that balance (which already has the interest) wins
  const c = parseEPF(year(2025, ['2,00,000', '80,000', '90,000'], [['Apr-2025', '15-05-2025']], ['17,000', '6,700', '0'], ['2,23,000', '91,450', '91,250']));
  assert.deepEqual([c.employee, c.employer, c.pension], [223000, 91450, 91250]);
});

test('passbooks for two years add their months once, and the newest balance stands in any order', () => {
  reset();
  const older = parseEPF(year(2024, ['1,50,000', '60,000', '75,000'], [['Apr-2024', '15-05-2024'], ['May-2024', '15-06-2024']], ['12,500', '5,000', '0'], ['1,74,500', '74,500', '77,500']));
  const newer = parseEPF(year(2025, ['1,74,500', '74,500', '77,500'], [['Apr-2025', '15-05-2025'], ['May-2025', '15-06-2025'], ['Jun-2025', '15-07-2025']], null, null));
  applyParsed(newer, { source: 'share' });
  const s = applyParsed(older, { source: 'share' }).summary;
  assert.match(s, /older passbook/);
  let [e] = store.all('epf');
  assert.equal(store.all('epf').length, 1);
  assert.deepEqual([e.employee, e.employer, e.asOf], [174500 + 18000, 74500 + 14250, '2025-07-15'], 'the older passbook does not roll the balance back');
  assert.deepEqual(e.rows.map((r) => r.month), ['2024-04', '2024-05', '2025-04', '2025-05', '2025-06']);
  assert.deepEqual(e.interest.map((i) => i.asOf), ['2025-03-31']);
  // the newer one again: nothing counted twice
  applyParsed(newer, { source: 'share' });
  [e] = store.all('epf');
  assert.equal(e.rows.length, 5);
  assert.equal(e.employee, 192500);
});
