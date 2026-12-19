// One payment, one count: the same payment as a bank text, as the bank's alert e-mail and as a line in the
// card's statement is counted once, and two real payments of the same amount on one day stay two.
// Every text and e-mail here is made up: fictional names, endings, amounts and reference numbers.
import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const { parseBankSms, parseAlertMail } = await import('../js/parse/sms.js');
const store = await import('../js/store.js');
const { importBankTexts, undoDoc } = await import('../js/importer.js');
const { applyParsed, undoApplied, accountTxns } = await import('../js/ingest.js');
const { txnsAll, spendByMonth, cardSpendsSinceBill } = await import('../js/insights.js');

before(async () => { await store.init(); });
beforeEach(() => { for (const c of ['spends', 'holdings', 'docs', 'cards', 'stmts']) for (const x of store.all(c)) store.del(c, x.id); });

const DAY = '2026-12-19';
const file = (...texts) => texts.map(([h, t]) => `=== Kosh SMS ===\n${DAY}T${String(h).padStart(2, '0')}:00:00+05:30\n${t}`).join('\n');
const email = (body, date = DAY) => applyParsed(parseAlertMail(body, { date }), { source: 'email', date });
const spends = () => store.all('spends');
const bank = (last4) => store.all('holdings').find((h) => h.kind === 'bank' && String(h.account).endsWith(last4));

const ICICI_TEXT = 'ICICI Bank Acct XX765 debited for Rs 250.00 on 19-Dec-26; TEA SHOP credited. UPI:600000000501. Call 18002662 for dispute.';
const ICICI_MAIL = `Dear Customer,

Your ICICI Bank Account XXXXXXXX0765 has been debited with INR 250.00 on 19-Dec-26. Info: UPI/600000000501/teashop@okaxis. The Available Balance in your Account is INR 9,750.00.

Sincerely,
ICICI Bank. This is a system-generated e-mail. Please do not reply.`;

test('a bank text and the alert e-mail for the same payment are one spend, keeping the most of both', async () => {
  const r = await importBankTexts(file([9, ICICI_TEXT]));
  assert.equal(r.spends, 1);
  const res = email(ICICI_MAIL);
  assert.match(res.summary, /already saved/);
  assert.equal(spends().length, 1);
  const x = spends()[0];
  // The text's payee name stays; the e-mail adds the longer ending and its balance sets the account's.
  assert.deepEqual([x.desc, x.last4, x.ref, x.twinFrom], ['TEA SHOP', '0765', '600000000501', ['email']]);
  assert.deepEqual([bank('765').value, bank('765').balFrom], [9750, 'text']);
  assert.equal(accountTxns(bank('765').id).length, 1);
  assert.equal(spendByMonth(1, DAY)[0].value, 250);
  // The same e-mail read again (a second mail sync) changes nothing.
  email(ICICI_MAIL);
  assert.equal(spends().length, 1);
  // Undoing the e-mail puts the spend back as the text had it.
  undoApplied(res.applied);
  assert.deepEqual([spends()[0].last4, spends()[0].twinFrom, spends()[0].twinKeys], ['765', undefined, undefined]);
});

test('the e-mail first and the text later is still one spend, and the payee name from the text replaces a plain one', async () => {
  email('Rs.400.00 debited from your A/c XX1122 on 19-12-26 via UPI. UPI Ref 600000000502. -Axis Bank');
  assert.equal(spends().length, 1);
  await importBankTexts(file([9, 'INR 400.00 debited\nA/c no. XX1122\n19-12-26, 10:15:00\nUPI/P2A/600000000502/RAVI KUMAR\nNot you? SMS BLOCKUPI Cust ID to 919000000000\nAxis Bank']));
  assert.equal(spends().length, 1);
  assert.equal(spends()[0].desc, 'RAVI KUMAR');
});

test('two real payments of the same amount on the same day stay two, also when only one of them has an e-mail', async () => {
  await importBankTexts(file(
    [9, 'Sent Rs.100.00 From HDFC Bank A/C *1234 To AMIT VERMA On 19/12/26 Ref 600000000511'],
    [10, 'Sent Rs.100.00 From HDFC Bank A/C *1234 To NEHA RAO On 19/12/26 Ref 600000000512'],
  ));
  assert.equal(spends().length, 2);
  email('Dear Customer, Rs.100.00 has been debited from account **1234 to VPA neha@okicici NEHA RAO on 19-12-26. Your UPI transaction reference number is 600000000512. -HDFC Bank');
  assert.equal(spends().length, 2);
  const neha = spends().find((x) => x.ref === '600000000512');
  assert.deepEqual([neha.desc, neha.twinFrom], ['NEHA RAO', ['email']]);
  // A different reference is a different payment, however alike the rest is.
  email('Dear Customer, Rs.100.00 has been debited from account **1234 to VPA shop@okicici on 19-12-26. Your UPI transaction reference number is 600000000513. -HDFC Bank');
  assert.equal(spends().length, 3);
  // Each record matches one e-mail at most: a second e-mail like the first is a payment of its own.
  email('Dear Customer, Rs.100.00 has been debited from account **1234 to VPA neha@okicici on 19-12-26. -HDFC Bank');
  assert.equal(spends().length, 3, 'with no reference, it matches the one payment still without an e-mail');
  email('Dear Customer, Rs.100.00 has been debited from account **1234 to VPA x@okicici on 19-12-26. -HDFC Bank');
  assert.equal(spends().length, 4);
});

test('money in as a text and as an e-mail is counted once, and a transfer between your accounts still pairs', async () => {
  await importBankTexts(file(
    [17, 'ICICI Bank Acct XX765 debited for Rs 100.00 on 19-Dec-26; PULKIT DEMO credited. UPI:600000000521.'],
    [17, 'Your HSBC Acc XXXXXX4006 is credited for INR 100.00 on 19-Dec-26 from 9000000000@goaxb. UPI Ref No 600000000521'],
  ));
  email('Dear Customer, your HSBC account XXXXXX4006 has been credited with INR 100.00 on 19-Dec-2026 by UPI. UPI Ref No 600000000521. Available balance: INR 5,100.00');
  assert.equal(spends().filter((x) => x.cr).length, 1);
  assert.ok(spends().every((x) => x.cat === 'transfer'));
  assert.equal(bank('4006').value, 5100);
});

test('the same text twice, from the inbox and from the file or a paste, is saved once', async () => {
  await importBankTexts(file([9, ICICI_TEXT]));
  await importBankTexts(`${ICICI_TEXT}\n`);
  assert.equal(spends().length, 1);
});

test("a card spend from a text is not counted again once the card's statement has it, even if the card was added later", () => {
  applyParsed(parseBankSms('INR 1,499.00 spent using ICICI Bank Card XX4321 on 10-Dec-26 on AMAZON PAY IN. Avl Limit: INR 1,23,456.00.', { date: '2026-12-10' }), { source: 'sms' });
  applyParsed(parseAlertMail('Dear Customer, your ICICI Bank Credit Card XX4321 has been used for a transaction of INR 1,499.00 on Dec 10, 2026 at AMAZON PAY IN. Available credit limit is INR 1,23,456.00.', { date: '2026-12-10' }), { source: 'email', date: '2026-12-10' });
  applyParsed(parseBankSms('INR 200.00 spent using ICICI Bank Card XX4321 on 19-Dec-26 on SWIGGY. Avl Limit: INR 1,23,256.00.', { date: DAY }), { source: 'sms' });
  assert.equal(spends().length, 2, 'the text and the e-mail of one spend are one');
  assert.equal(spends()[0].cardId, undefined, 'no card yet');
  // The statement PDF adds the card and its lines.
  applyParsed({ kind: 'cc', issuerId: 'icici', issuer: 'ICICI Bank', last4: '4321', statementDate: '2026-12-15', periodFrom: '2026-11-16', periodTo: '2026-12-15', dueDate: '2027-01-06', totalDue: 1499, minDue: 100,
    txns: [{ date: '2026-12-10', desc: 'AMAZON PAY IN', amount: 1499, cr: false, cat: 'shopping' }] }, { source: 'upload' });
  const card = store.all('cards').find((c) => c.last4 === '4321');
  const mine = txnsAll().filter((x) => x.cardId === card.id);
  assert.deepEqual(mine.map((x) => `${x.desc}${x.fromSms ? ' (text)' : ''}`).sort(), ['AMAZON PAY IN', 'SWIGGY (text)']);
  assert.deepEqual(cardSpendsSinceBill(card.id).map((x) => x.desc), ['SWIGGY']);
  assert.equal(spendByMonth(1, DAY)[0].value, 1699);
});

test('the reference number is read from the usual wordings', () => {
  const ref = (t) => parseBankSms(t, { date: DAY })?.ref;
  assert.equal(ref('Sent Rs.500.00 From HDFC Bank A/C *1234 To RAVI On 19/12/26 Ref 600000000601'), '600000000601');
  assert.equal(ref('Dear UPI user A/C X2468 debited by 300.0 on date 19Dec26 trf to RAVI KUMAR Refno 600000000602. If not u? call 1800111109. -SBI'), '600000000602');
  assert.equal(ref('Rs.5,000.00 credited to your A/c XX5678 on 18-12-26 by NEFT from ACME PVT LTD.'), undefined);
  assert.equal(ref('Spent Rs.1,250.00 On HDFC Bank Card 4321 At SWIGGY On 2026-12-19:10:15:33. Not You? Call 18002586161'), undefined, 'a phone number is not a reference');
});
