// The texts inbox on the bridge (api/sms.js) and Kosh collecting from it (js/sms-inbox.js), against a small
// stand-in for Upstash Redis's REST API. Every text here is made up: fictional names, endings and amounts.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const KEY = 'test-key-0123456789abcdef';
const TOKEN = 'redis-test-token';

// ---------- a stand-in for Upstash Redis (only the commands the inbox uses) ----------
const kv = new Map(); // key → { v, exp }
const zsets = new Map(); // key → Map(member → score)
let redisCalls = 0;
const zset = (k) => zsets.get(k) || zsets.set(k, new Map()).get(k);
const live = (k) => { const e = kv.get(k); if (e && e.exp && e.exp < Date.now()) { kv.delete(k); return null; } return e || null; };
function exec([cmd, ...a]) {
  switch (cmd.toUpperCase()) {
    case 'SET': {
      const [k, v, ...opt] = a;
      const nx = opt.includes('NX');
      if (nx && live(k)) return null;
      const ex = opt.indexOf('EX');
      kv.set(k, { v, exp: ex >= 0 ? Date.now() + Number(opt[ex + 1]) * 1000 : 0 });
      return 'OK';
    }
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

let http, base, handler;
const printed = [];
const realConsole = { log: console.log, warn: console.warn, error: console.error, info: console.info };

before(async () => {
  await new Promise((r) => redisServer.listen(0, '127.0.0.1', r));
  process.env.KOSH_BRIDGE_KEY = KEY;
  process.env.KOSH_ALLOWED_ORIGINS = 'https://kosh.example';
  process.env.KV_REST_API_URL = `http://127.0.0.1:${redisServer.address().port}/`;
  process.env.KV_REST_API_TOKEN = TOKEN;
  ({ default: handler } = await import('../api/sms.js'));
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

const SPEND = 'Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-18:20:15:33';
const SENT = 'Sent Rs.450.00 From HDFC Bank A/C *5678 To AMIT VERMA On 18/12/26 Ref 600000000001';
const CREDIT = 'Rs.5,000.00 credited to your A/c XX5678 on 18-12-26 by NEFT from ACME PVT LTD.';
const FRIEND = 'Hey, can you send me Rs 200 for the pizza tonight?';

// What the Shortcut's "Get Contents of URL" action sends.
async function shortcut(body, { key = KEY } = {}) {
  const r = await fetch(`${base}/api/sms`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosh-key': key }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const kosh = (body, key = KEY) => shortcut(body, { key });

test('GET says whether the key and the storage are set, without the key', async () => {
  const r = await fetch(`${base}/api/sms`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { service: 'kosh-texts-inbox', version: 1, ready: true, storage: true });
});

test('CORS only answers allowed origins', async () => {
  const ok = await fetch(`${base}/api/sms`, { method: 'OPTIONS', headers: { origin: 'https://kosh.example' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://kosh.example');
  const no = await fetch(`${base}/api/sms`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
  assert.equal(no.headers.get('access-control-allow-origin'), null);
});

test('a wrong or missing key is refused before storage is touched', async () => {
  const calls = redisCalls;
  assert.equal((await shortcut({ text: SPEND }, { key: 'nope' })).status, 403);
  const r = await fetch(`${base}/api/sms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'list' }) });
  assert.equal(r.status, 403);
  assert.equal(redisCalls, calls);
});

test('without storage the inbox says how to add it', async () => {
  const url = process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_URL;
  try {
    const r = await shortcut({ text: SPEND });
    assert.equal(r.status, 503);
    assert.equal(r.json.code, 'no_storage');
  } finally {
    process.env.KV_REST_API_URL = url;
  }
});

test('the older UPSTASH_REDIS_REST_ names work too', async () => {
  const [url, token] = [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN];
  delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN;
  process.env.UPSTASH_REDIS_REST_URL = url; process.env.UPSTASH_REDIS_REST_TOKEN = token;
  try {
    assert.equal((await shortcut({ text: SPEND })).json.kept, true);
  } finally {
    delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.KV_REST_API_URL = url; process.env.KV_REST_API_TOKEN = token;
  }
});

test('bank texts are kept once; other messages are dropped before storage', async () => {
  const r = await shortcut({ text: SPEND, date: '2026-12-18T20:15:40+05:30', from: 'VM-HDFCBK' });
  assert.deepEqual(r.json, { ok: true, kept: true, duplicate: false });
  assert.equal((await shortcut({ text: `  ${SPEND}\n` })).json.duplicate, true, 'two automations catching the same text');
  assert.deepEqual((await shortcut({ text: FRIEND })).json, { ok: true, kept: false });
  assert.equal(zset('kosh:sms:index').size, 1);
  assert.ok(![...kv.values()].some((e) => e.v.includes('pizza')));
  // HSBC's money-in wording ("Acc … credited for INR") is a bank text too (made-up digits).
  const hsbc = 'Your HSBC Acc XXXXXX4006 is credited for INR 100.00 on 19-Dec-26 from 9000000000@goaxb. UPI Ref No 600000000301';
  assert.equal((await shortcut({ text: hsbc })).json.kept, true);
});

test('bad texts get clear answers', async () => {
  assert.equal((await shortcut({ text: '' })).status, 400);
  assert.equal((await shortcut({ date: '2026-12-18' })).status, 400, 'no text and no op');
  assert.equal((await shortcut({ text: 'Rs '.repeat(800) + SPEND })).status, 413);
  assert.equal((await kosh({ op: 'nope' })).status, 400);
  assert.equal((await kosh({ op: 'ack', ids: ['../../etc'] })).status, 400);
  const big = await fetch(`${base}/api/sms`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosh-key': KEY }, body: JSON.stringify({ text: 'x'.repeat(20000) }) });
  assert.equal(big.status, 413);
});

test('a full inbox refuses new texts and says to open Kosh', async () => {
  const z = zset('kosh:sms:index');
  for (let i = 0; i < 1000; i++) z.set(String(i).padStart(24, '0'), Date.now());
  const r = await shortcut({ text: SPEND });
  assert.equal(r.status, 507);
  assert.equal(r.json.code, 'inbox_full');
});

test('Kosh lists waiting texts oldest first, and ack deletes them for good', async () => {
  await shortcut({ text: SPEND, date: '2026-12-18T20:15:40+05:30', from: 'VM-HDFCBK' });
  await shortcut({ text: SENT });
  const l = await kosh({ op: 'list' });
  assert.equal(l.status, 200);
  assert.deepEqual(l.json.texts.map((t) => [t.text, t.date, t.from]), [[SPEND, '2026-12-18T20:15:40+05:30', 'VM-HDFCBK'], [SENT, null, null]]);
  assert.equal(l.json.more, false);
  const a = await kosh({ op: 'ack', ids: [l.json.texts[0].id] });
  assert.deepEqual(a.json, { ok: true, deleted: 1 });
  assert.deepEqual((await kosh({ op: 'list' })).json.texts.map((t) => t.text), [SENT]);
  assert.ok(![...kv.values()].some((e) => e.v.includes('SWIGGY')));
});

test('texts past 30 days are gone, and expired ones leave the index', async () => {
  await shortcut({ text: SPEND });
  await shortcut({ text: SENT });
  const z = zset('kosh:sms:index');
  const [first, second] = [...z.keys()];
  z.set(first, Date.now() - 31 * 864e5);
  kv.delete(`kosh:sms:t:${second}`); // its own 30-day expiry ran out
  assert.deepEqual((await kosh({ op: 'list' })).json.texts, []);
  assert.equal(z.size, 0);
});

test('a page of 200 at a time, with more', async () => {
  const z = zset('kosh:sms:index');
  for (let i = 0; i < 250; i++) {
    const id = String(i).padStart(24, 'a').replace(/[^0-9a-f]/g, 'a');
    z.set(id, Date.now() + i);
    kv.set(`kosh:sms:t:${id}`, { v: JSON.stringify({ id, text: `Spent Rs.${i + 1}.00 On HDFC Bank Card 1234 At SHOP${i}` }), exp: 0 });
  }
  const l = await kosh({ op: 'list' });
  assert.equal(l.json.texts.length, 200);
  assert.equal(l.json.more, true);
});

// ---------- Kosh collecting ----------
const store = await import('../js/store.js');
const { setBridge } = await import('../js/mail/imap-bridge.js');
const { checkTexts, inboxUrl, textsLine, lastCheck } = await import('../js/sms-inbox.js');

test('the inbox sits next to the mail bridge', () => {
  assert.equal(inboxUrl({ url: 'https://kosh-demo.vercel.app/api/imap', key: 'k' }), 'https://kosh-demo.vercel.app/api/sms');
  assert.equal(inboxUrl({ url: 'https://example.com/kosh/api/imap', key: 'k' }), 'https://example.com/kosh/api/sms');
  assert.equal(inboxUrl({ url: '', key: '' }), '');
});

test('Kosh collects new texts, saves them, then empties the inbox', async () => {
  await store.init();
  store.status.mode = 'local'; // Node has no IndexedDB; pretend this device saves
  for (const c of ['spends', 'holdings', 'docs', 'cards', 'stmts']) for (const x of store.all(c)) store.del(c, x.id);
  setBridge({ url: `${base}/api/imap`, key: KEY });
  await shortcut({ text: SPEND, date: '2026-12-18T20:15:40+05:30', from: 'VM-HDFCBK' });
  await shortcut({ text: SENT, date: '2026-12-18T21:02:10+05:30' });
  await shortcut({ text: CREDIT });

  const r = await checkTexts();
  assert.equal(r.spends, 2);
  assert.equal(r.credits, 1);
  assert.equal(textsLine(r), 'New bank texts: 2 spends and 1 money in');
  assert.deepEqual(store.all('spends').filter((x) => !x.cr).map((x) => [x.amount, x.date]).sort((a, b) => a[0] - b[0]), [[450, '2026-12-18'], [1250, '2026-12-18']]);
  assert.equal(store.all('docs').find((d) => d.source === 'sms').name, 'Bank texts from your iPhone');
  assert.equal(zset('kosh:sms:index').size, 0, 'the inbox is empty once Kosh has them');
  assert.equal(lastCheck().ok, true);

  // The same text again (say, re-sent by the Shortcut) adds nothing and is still cleared.
  await shortcut({ text: SPEND });
  const again = await checkTexts();
  assert.equal(again.spends, 0);
  assert.equal(again.same, 1);
  assert.equal(textsLine(again), '');
  assert.equal(zset('kosh:sms:index').size, 0);
});

test('texts Kosh could not save stay on the bridge', async () => {
  store.status.mode = 'local';
  setBridge({ url: `${base}/api/imap`, key: KEY });
  for (const x of store.all('spends')) store.del('spends', x.id);
  for (const x of store.all('docs')) store.del('docs', x.id);
  await shortcut({ text: SPEND });
  store.status.error = 'Storage is full.';
  try {
    await assert.rejects(checkTexts(), { code: 'not_saved' });
    assert.equal(zset('kosh:sms:index').size, 1);
    assert.equal(lastCheck().ok, false);
  } finally {
    store.status.error = null;
  }
});

test('no bridge, sample data or a browser that cannot save: nothing is fetched', async () => {
  const calls = redisCalls;
  store.status.mode = 'memory';
  assert.equal(await checkTexts(), null);
  store.status.mode = 'local';
  setBridge({ url: '', key: '' });
  assert.equal(await checkTexts(), null);
  assert.equal(redisCalls, calls);
});

test('a wrong key or no storage is reported plainly', async () => {
  store.status.mode = 'local';
  setBridge({ url: `${base}/api/imap`, key: 'wrong-key-0123456789' });
  await assert.rejects(checkTexts(), { code: 'bad_key' });
  setBridge({ url: `${base}/api/imap`, key: KEY });
  const url = process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_URL;
  try {
    await assert.rejects(checkTexts(), { code: 'no_storage' });
  } finally {
    process.env.KV_REST_API_URL = url;
  }
});

test('the inbox never prints a text', () => {
  for (const line of printed) for (const t of [SPEND, SENT, CREDIT, FRIEND]) assert.ok(!line.includes(t.slice(0, 20)), 'a text was printed');
});
