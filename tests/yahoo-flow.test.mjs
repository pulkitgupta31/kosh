// End to end without a browser: Kosh's own mail code adds a Yahoo mailbox through the mail bridge, searches
// it and imports what it finds, against a local IMAP server with fictional mail. Run: node --test tests/
import './node-polyfill.mjs';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startImap } from './imap-server.mjs';

// What a browser would provide (Kosh's store falls back to memory without IndexedDB).
const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const root = new URL('../', import.meta.url);
const pdfjs = await import(new URL('vendor/pdf.min.mjs', root).href);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', root).href;
(await import('../js/parse/pdf.js')).setPdfLib(pdfjs);
const store = await import('../js/store.js');
const { setProfile } = await import('../js/parse/passwords.js');
const { setBridge, checkMailbox, pingBridge } = await import('../js/mail/imap-bridge.js');
const { upsertAccount, accounts, tokenValid } = await import('../js/mail/oauth.js');
const { syncAll, providers } = await import('../js/mail/sync.js');

const KEY = 'flow-key-0123456789abcdef';
let imap, http, port;
before(async () => {
  imap = await startImap();
  process.env.KOSH_BRIDGE_KEY = KEY;
  process.env.KOSH_BRIDGE_TEST_IMAP = `127.0.0.1:${imap.port}`;
  const { default: handler } = await import('../api/imap.js');
  http = createServer((req, res) => handler(req, res));
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  port = http.address().port;
  await store.init();
  setProfile({ name: 'Rahul Sharma', dob: '1990-01-01', pan: 'ABCDE1234F', mobile: '9876543210', extra: [] });
});
after(async () => {
  await new Promise((r) => http.close(r));
  await imap.close();
});

test('the bridge address is checked and the test button works', async () => {
  setBridge({ url: `http://127.0.0.1:${port}`, key: KEY });
  assert.equal(JSON.parse(ls.get('kosh:bridge')).url, `http://127.0.0.1:${port}/api/imap`);
  assert.equal(await pingBridge(), true);
  await assert.rejects(pingBridge({ url: `http://127.0.0.1:${port}`, key: 'wrong-key-0123456789' }), (e) => e.code === 'bridge_key');
  assert.throws(() => setBridge({ url: 'http://bridge.example.com', key: KEY }), /must start with https/);
});

test('a wrong app password is caught before the mailbox is saved', async () => {
  await assert.rejects(checkMailbox({ service: 'yahoo', email: 'rahul.sharma@yahoo.com', pass: 'nope' }), (e) => e.code === 'auth_failed');
  assert.equal(accounts().length, 0);
});

test('adding a Yahoo mailbox and looking for statements imports the card bill and the subscription', async () => {
  const folders = await checkMailbox({ service: 'yahoo', email: 'rahul.sharma@yahoo.com', pass: 'abcd efgh ijkl mnop' });
  assert.deepEqual(folders, ['INBOX', 'Archive']);
  upsertAccount({ provider: 'imap', service: 'yahoo', email: 'rahul.sharma@yahoo.com', pass: 'abcdefghijklmnop' });
  const [a] = accounts();
  assert.ok(tokenValid(a));
  assert.equal(providers()[0].field, 'imap');

  const r = await syncAll();
  assert.equal(r.stopped, null, JSON.stringify(r.stopped));
  assert.deepEqual(r.errors, []);

  const card = store.all('cards').find((c) => c.issuerId === 'hdfc');
  assert.ok(card, 'HDFC card from the statement PDF');
  assert.equal(card.last4, '1234');
  assert.ok(store.all('stmts').length >= 1, 'its bill');
  assert.ok(store.all('holdings').length >= 1, 'funds from the CAS in Archive');
  assert.ok(store.all('subs').some((s) => s.name === 'Netflix'), 'Netflix from its HTML receipt');
  assert.deepEqual(r, { messages: 3, saved: 3, review: 0, locked: 0, errors: [], stopped: null });
  const docs = store.all('docs');
  assert.ok(docs.every((d) => d.account === a.id && d.source === 'email'));
  assert.ok(!docs.some((d) => /spam|sent|old/i.test(d.filename || '')), 'never Sent, spam or mail older than the window');

  const again = await syncAll();
  assert.equal(again.saved, 0, 'nothing is imported twice');
});

test('a revoked app password stops that mailbox and asks for a new one', async () => {
  const [a] = accounts();
  upsertAccount({ ...a, pass: 'revoked' });
  const r = await syncAll({ full: true });
  assert.equal(r.stopped.code, 'needs_reauth');
  assert.equal(r.stopped.account.provider, 'imap');
  assert.match(r.stopped.message, /new app password/);
});
