// Money in, live account balances from bank texts, and transfers between your own accounts.
// Every text here is made up: fictional names, account endings, amounts and reference numbers.
import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const { parseBankSms } = await import('../js/parse/sms.js');
const store = await import('../js/store.js');
const { importBankTexts, undoDoc } = await import('../js/importer.js');
const { applyParsed, findBankAccount } = await import('../js/ingest.js');
const { spendByMonth, spendByCat } = await import('../js/insights.js');

before(async () => { await store.init(); });
beforeEach(() => { for (const c of ['spends', 'holdings', 'docs', 'cards', 'stmts']) for (const x of store.all(c)) store.del(c, x.id); });

const ON = { date: '2026-12-19' };
const pick = (r, keys) => Object.fromEntries(keys.map((k) => [k, r?.[k]]));
const IN = ['kind', 'amount', 'desc', 'via', 'bank', 'last4', 'balance', 'date'];
const file = (...texts) => texts.map(([at, t]) => `=== Kosh SMS ===\n${at}\n${t}`).join('\n');
const bank = (last4) => store.all('holdings').find((h) => h.kind === 'bank' && String(h.account).endsWith(last4));

test('money coming into a bank account is read, with who sent it and the balance after', () => {
  assert.deepEqual(pick(parseBankSms('Rs.5,000.00 credited to your A/c XX5678 on 18-12-26 by NEFT from ACME PVT LTD.', ON), IN),
    { kind: 'credit', amount: 5000, desc: 'ACME PVT LTD', via: 'account', bank: null, last4: '5678', balance: undefined, date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Credit Alert! Rs.2500.00 credited to HDFC Bank A/c XX1234 on 19-12-26 from VPA demo@okaxis (UPI 600000000010)', ON), IN),
    { kind: 'credit', amount: 2500, desc: 'demo@okaxis', via: 'upi', bank: 'HDFC Bank', last4: '1234', balance: undefined, date: '2026-12-19' });
  assert.deepEqual(pick(parseBankSms('Dear SBI UPI User, ur A/cX2468 credited by Rs500 on 19Dec26 by (Ref no 600000000011)', ON), IN),
    { kind: 'credit', amount: 500, desc: 'Money in', via: 'upi', bank: 'SBI', last4: '2468', balance: undefined, date: '2026-12-19' });
  assert.deepEqual(pick(parseBankSms('Your A/C XXXXX2468 Credited INR 5,000.00 on 19/12/26 -Deposit by transfer from RAVI KUMAR. Avl Bal INR 10,000.00-SBI', ON), IN),
    { kind: 'credit', amount: 5000, desc: 'RAVI KUMAR', via: 'account', bank: 'SBI', last4: '2468', balance: 10000, date: '2026-12-19' });
  assert.deepEqual(pick(parseBankSms('Dear Customer, Acct XX765 is credited with Rs 5000.00 on 19-Dec-26 from RAVI KUMAR. UPI:600000000012-ICICI Bank.', ON), IN),
    { kind: 'credit', amount: 5000, desc: 'RAVI KUMAR', via: 'upi', bank: 'ICICI Bank', last4: '765', balance: undefined, date: '2026-12-19' });
  assert.equal(parseBankSms('Received Rs.5000.00 in your Kotak Bank AC X3344 from demo@okhdfc on 19-12-26.UPI Ref:600000000013.', ON).kind, 'credit');
  assert.equal(parseBankSms('INR 5000.00 credited\nA/c no. XX1122\n19-12-26, 10:00:00\nUPI/P2A/600000000014/RAVI KUMAR\nNot you? Call your bank', ON).desc, 'RAVI KUMAR');
});

test('card refunds, card payments and texts from people are still not money in', () => {
  for (const t of [
    'Payment of Rs 12,345.67 has been received on your HDFC Bank Credit Card XX1234. Thank you.',
    'Refund of Rs 300.00 for your SWIGGY order has been processed to your ICICI Bank Card XX4321.',
    'Rs 200 cashback credited to your HDFC Bank Credit Card XX1234.',
    'Hey, I received Rs 500 from you',
    'Rs 5,000.00 will be credited to your A/c XX5678 on 20-12-26.',
  ]) assert.equal(parseBankSms(t, ON), null, t);
});

test('the balance in a bank text is read for accounts, never from a card limit', () => {
  assert.equal(parseBankSms('Sent Rs.5000.00 From HDFC Bank A/C *1234 To RAVI KUMAR On 19/12/26 Ref 600000000015 Avl Bal Rs.20,000.00', ON).balance, 20000);
  assert.equal(parseBankSms('Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-18:20:15:33 Bal Rs.45,000.00', ON).balance, undefined);
  assert.deepEqual(pick(parseBankSms('Available balance in your A/c XX1234 is Rs 10,000.50 as on 19-12-26. -HDFC Bank', ON), ['kind', 'balance', 'last4', 'bank']),
    { kind: 'balance', balance: 10000.5, last4: '1234', bank: 'HDFC Bank' });
});

test("each account's balance follows its latest text, and the next text without a balance moves it", async () => {
  store.put('holdings', { kind: 'bank', name: 'HDFC savings', bank: 'HDFC Bank', account: '501001234', value: 30000, asOf: '2026-12-01', balFrom: 'manual' });
  const r = await importBankTexts(file(
    ['2026-12-18T10:00:00+05:30', 'Sent Rs.500.00 From HDFC Bank A/C *1234 To TEA SHOP On 18/12/26 Ref 600000000020 Avl Bal Rs.25,500.00'],
    ['2026-12-19T09:00:00+05:30', 'Sent Rs.1,500.00 From HDFC Bank A/C *1234 To RAVI KUMAR On 19/12/26 Ref 600000000021'],
    ['2026-12-19T12:00:00+05:30', 'Credit Alert! Rs.200.00 credited to HDFC Bank A/c XX1234 on 19-12-26 from VPA demo@okaxis (UPI 600000000022)'],
  ));
  assert.deepEqual([r.spends, r.credits], [2, 1]);
  assert.match(r.doc.summary, /2 spends .* and 1 money in .* from bank texts/);
  const h = bank('1234');
  assert.deepEqual([h.value, h.asOf, h.balFrom], [24200, '2026-12-19', 'text']);
  assert.equal(store.all('holdings').filter((x) => x.kind === 'bank').length, 1);
  // An older text does not undo a newer balance.
  applyParsed(parseBankSms('Available balance in your A/c XX1234 is Rs 99,999.00 as on 10-12-26. -HDFC Bank', { date: '2026-12-10' }), { source: 'sms' });
  assert.equal(bank('1234').value, 24200);
  // Undo puts the typed balance back.
  undoDoc(r.doc.id);
  assert.deepEqual([bank('1234').value, bank('1234').asOf], [30000, '2026-12-01']);
});

test('a text with a balance for an account Kosh does not have yet adds the account', async () => {
  await importBankTexts(file(['2026-12-19T09:00:00+05:30', 'Your A/C XXXXX2468 Credited INR 5,000.00 on 19/12/26 -Deposit by transfer from RAVI KUMAR. Avl Bal INR 10,000.00-SBI']));
  const h = bank('2468');
  assert.deepEqual([h.name, h.value, h.bank], ['SBI ••2468', 10000, 'SBI']);
  // Without a balance the account is still listed, with no balance made up.
  await importBankTexts(file(['2026-12-19T10:00:00+05:30', 'Sent Rs.150.00 from Kotak Bank AC X3344 to teashop@upi on 19-12-26.UPI Ref 600000000030.']));
  assert.deepEqual([bank('3344').name, bank('3344').value], ['Kotak Mahindra Bank ••3344', undefined]);
});

test('a statement does not replace a newer balance from a text, and an older one is replaced by it', () => {
  store.put('holdings', { kind: 'bank', name: 'ICICI savings', bank: 'ICICI Bank', account: '0765', value: 8000, asOf: '2026-12-19', balFrom: 'text' });
  applyParsed({ kind: 'bank', bank: 'ICICI Bank', account: '0765', closing: 9000, asOf: '2026-11-30', confidence: 0.8 }, { source: 'upload' });
  assert.equal(findBankAccount('ICICI Bank', '765').value, 8000);
  applyParsed({ kind: 'bank', bank: 'ICICI Bank', account: '0765', closing: 7000, asOf: '2026-12-31', confidence: 0.8 }, { source: 'upload' });
  assert.deepEqual([findBankAccount('ICICI Bank', '765').value, findBankAccount('ICICI Bank', '765').balFrom], [7000, 'statement']);
  assert.equal(store.all('holdings').filter((x) => x.kind === 'bank').length, 1);
});

test('money out of one of your accounts and into another the same day is a transfer, not spending', async () => {
  store.put('holdings', { kind: 'bank', name: 'HDFC savings', bank: 'HDFC Bank', account: '1234', value: 50000, asOf: '2026-12-18', balFrom: 'text' });
  store.put('holdings', { kind: 'bank', name: 'SBI savings', bank: 'SBI', account: '2468', value: 5000, asOf: '2026-12-18', balFrom: 'text' });
  const r = await importBankTexts(file(
    ['2026-12-19T09:00:00+05:30', 'Sent Rs.20,000.00 From HDFC Bank A/C *1234 To PULKIT DEMO On 19/12/26 Ref 600000000040'],
    ['2026-12-19T09:01:00+05:30', 'Dear SBI UPI User, ur A/cX2468 credited by Rs20000 on 19Dec26 by (Ref no 600000000040)'],
    ['2026-12-19T11:00:00+05:30', 'Sent Rs.300.00 From HDFC Bank A/C *1234 To TEA SHOP On 19/12/26 Ref 600000000041'],
  ));
  assert.equal(r.transfers, 1);
  assert.match(r.doc.summary, /1 transfer between your own accounts/);
  assert.deepEqual([bank('1234').value, bank('2468').value], [29700, 25000]);
  const out = store.all('spends').find((x) => x.desc === 'PULKIT DEMO');
  assert.equal(out.cat, 'transfer');
  assert.equal(store.get('spends', out.transferWith).cr, true);
  assert.equal(spendByMonth(1, '2026-12-19')[0].value, 300);
  assert.deepEqual(spendByCat('2026-12-01', '2026-12-31').map((x) => x.cat), ['other']);
});

test('a transfer already saved as spending is fixed when the money-in text comes in later', async () => {
  const first = await importBankTexts(file(['2026-12-19T09:00:00+05:30', 'Sent Rs.7,000.00 From HDFC Bank A/C *1234 To PULKIT DEMO On 19/12/26 Ref 600000000050']));
  assert.equal(store.all('spends')[0].cat, 'other');
  assert.equal(spendByMonth(1, '2026-12-19')[0].value, 7000);
  // The whole file again, now with the money-in text Kosh used to skip.
  const again = await importBankTexts(file(
    ['2026-12-19T09:00:00+05:30', 'Sent Rs.7,000.00 From HDFC Bank A/C *1234 To PULKIT DEMO On 19/12/26 Ref 600000000050'],
    ['2026-12-19T09:00:30+05:30', 'Received Rs.7000.00 in your Kotak Bank AC X3344 from pulkit@okhdfc on 19-12-26.UPI Ref:600000000050.'],
  ));
  assert.deepEqual([again.same, again.credits, again.transfers], [1, 1, 1]);
  assert.equal(store.all('spends').find((x) => !x.cr).cat, 'transfer');
  assert.equal(spendByMonth(1, '2026-12-19')[0].value, 0);
  // Undoing the money-in puts the spend back as it was.
  undoDoc(again.doc.id);
  assert.equal(store.all('spends').find((x) => !x.cr).cat, 'other');
  assert.ok(first.doc);
});

test('equal amounts that could pair more than one way, or the same account, are left alone', async () => {
  await importBankTexts(file(
    ['2026-12-19T09:00:00+05:30', 'Sent Rs.1,000.00 From HDFC Bank A/C *1234 To AMIT VERMA On 19/12/26 Ref 600000000060'],
    ['2026-12-19T09:10:00+05:30', 'Sent Rs.1,000.00 From HDFC Bank A/C *1234 To NEHA RAO On 19/12/26 Ref 600000000061'],
    ['2026-12-19T10:00:00+05:30', 'Received Rs.1000.00 in your Kotak Bank AC X3344 from someone@okicici on 19-12-26.UPI Ref:600000000062.'],
    ['2026-12-19T11:00:00+05:30', 'Sent Rs.250.00 From HDFC Bank A/C *1234 To CAFE On 19/12/26 Ref 600000000063'],
    ['2026-12-19T11:30:00+05:30', 'Credit Alert! Rs.250.00 credited to HDFC Bank A/c XX1234 on 19-12-26 from VPA friend@okaxis (UPI 600000000064)'],
  ));
  assert.equal(store.all('spends').filter((x) => x.cat === 'transfer').length, 0);
});
