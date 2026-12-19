// The mail bridge (api/imap.js) against a local IMAP server with fictional mail. Run: node --test tests/
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startImap } from './imap-server.mjs';

const KEY = 'test-key-0123456789abcdef';
let imap, http, url;

before(async () => {
  imap = await startImap();
  process.env.KOSH_BRIDGE_KEY = KEY;
  process.env.KOSH_BRIDGE_TEST_IMAP = `127.0.0.1:${imap.port}`;
  process.env.KOSH_ALLOWED_ORIGINS = 'https://kosh.example, http://localhost:8000/';
  const { default: handler } = await import('../api/imap.js');
  http = createServer((req, res) => handler(req, res));
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${http.address().port}/api/imap`;
});
after(async () => {
  await new Promise((r) => http.close(r));
  await imap.close();
});

const ACCOUNT = { service: 'yahoo', user: 'testuser', pass: 'test pass' }; // app passwords often come in groups
const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
async function call(body, { key = KEY, origin = 'https://kosh.example' } = {}) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-kosh-key': key, origin }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
}

test('GET says the bridge is ready, without the key', async () => {
  const r = await fetch(url);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { service: 'kosh-mail-bridge', version: 1, ready: true });
});

test('CORS only answers allowed origins', async () => {
  const ok = await fetch(url, { method: 'OPTIONS', headers: { origin: 'http://localhost:8000' } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:8000');
  const no = await fetch(url, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
  assert.equal(no.headers.get('access-control-allow-origin'), null);
});

test('a wrong or missing key is refused before any mail server is contacted', async () => {
  assert.equal((await call({ op: 'check', account: ACCOUNT }, { key: 'nope' })).status, 403);
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"op":"ping"}' });
  assert.equal(r.status, 403);
});

test('a wrong app password is reported as auth_failed', async () => {
  const r = await call({ op: 'check', account: { ...ACCOUNT, pass: 'wrong' } });
  assert.equal(r.status, 401);
  assert.equal(r.json.code, 'auth_failed');
});

test('check lists the folders it reads: inbox and archive, never sent or spam', async () => {
  const r = await call({ op: 'check', account: ACCOUNT });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.folders, ['INBOX', 'Archive']);
});

test('bad requests get clear answers', async () => {
  assert.equal((await call({ op: 'search', account: ACCOUNT, query: { subject: 'x' } })).json.message, 'A search needs a start date');
  assert.equal((await call({ op: 'search', account: ACCOUNT, query: { since, header: 'x' } })).json.code, 'bad_request');
  assert.equal((await call({ op: 'check', account: { ...ACCOUNT, service: 'gmail' } })).status, 400, 'only Yahoo, AOL and iCloud');
  assert.equal((await call({ op: 'nope', account: ACCOUNT })).status, 400);
});

test('search finds statements with PDFs across folders, newest first, with text', async () => {
  const r = await call({ op: 'search', account: ACCOUNT, query: { since, subject: 'statement' }, pdfOnly: true, max: 10 });
  assert.equal(r.status, 200);
  const subjects = r.json.messages.map((m) => m.subject);
  assert.deepEqual(subjects, ['Your HDFC Bank Credit Card Statement', 'Consolidated Account Statement']);
  const m = r.json.messages[0];
  assert.equal(m.from, 'emailstatements.cards@hdfcbank.net');
  assert.match(m.body, /card ending 1234/);
  assert.equal(m.bodyType, 'text');
  assert.deepEqual(m.attachments.map((a) => [a.filename, a.mimeType]), [['Statement_1234.pdf', 'application/pdf']]);
  assert.match(m.id, /^\d+\.\d+@INBOX$/);
  assert.equal(m.uid, undefined);
});

test('OR searches and "all" groups work', async () => {
  const r = await call({ op: 'search', account: ACCOUNT, query: { since, or: [{ subject: 'receipt' }, { subject: 'invoice' }] } });
  assert.deepEqual(r.json.messages.map((m) => m.subject), ['Your Netflix receipt']);
  assert.equal(r.json.messages[0].bodyType, 'html');
  const both = await call({ op: 'search', account: ACCOUNT, query: { since, all: [{ or: [{ from: 'hdfcbank.net' }, { from: 'camsonline.com' }] }, { or: [{ text: 'statement' }, { text: 'cashback' }] }] } });
  assert.deepEqual(both.json.messages.map((m) => m.subject).sort(), ['Consolidated Account Statement', 'Your HDFC Bank Credit Card Statement']);
});

test('message and attachment return the text and the exact PDF bytes', async () => {
  const s = await call({ op: 'search', account: ACCOUNT, query: { since, subject: 'credit card' }, withText: false });
  const m0 = s.json.messages[0];
  assert.equal(m0.body, undefined);
  const m = (await call({ op: 'message', account: ACCOUNT, id: m0.id })).json.message;
  assert.match(m.body, /card ending 1234/);
  const a = (await call({ op: 'attachment', account: ACCOUNT, id: m0.id, part: m.attachments[0].part })).json;
  const { readFileSync } = await import('node:fs');
  assert.ok(Buffer.from(a.content, 'base64').equals(readFileSync(new URL('fixtures/cc_hdfc.pdf', import.meta.url))));
  assert.equal(a.filename, 'Statement_1234.pdf');
});

test('an unknown message id is answered as gone', async () => {
  const r = await call({ op: 'message', account: ACCOUNT, id: '1.999@INBOX' });
  assert.ok([404].includes(r.status), String(r.status));
  assert.equal(r.json.code, 'gone');
});
