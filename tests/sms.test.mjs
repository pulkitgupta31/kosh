// Bank and card alert texts: the reader, the Shortcut's file, and importing without duplicates.
// Every text here is made up: fictional names, card endings, amounts and reference numbers.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const { parseBankSms, splitMessages, smsKey } = await import('../js/parse/sms.js');
const { parseText } = await import('../js/parse/index.js');
const store = await import('../js/store.js');
const { importBankTexts, importText, undoDoc } = await import('../js/importer.js');
const { applyParsed } = await import('../js/ingest.js');
const { txnsAll, cardSpendsSinceBill } = await import('../js/insights.js');

before(async () => { await store.init(); });

const ON = { date: '2026-12-18' };
const pick = (r, keys) => Object.fromEntries(keys.map((k) => [k, r?.[k]]));
const SPEND = ['kind', 'amount', 'desc', 'cat', 'via', 'issuerId', 'last4', 'date'];

test('card spend alerts from the big card issuers', () => {
  assert.deepEqual(pick(parseBankSms('Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-18:20:15:33 Bal Rs.45,000.00 Not You? Call your bank', ON), SPEND),
    { kind: 'spend', amount: 1250, desc: 'SWIGGY', cat: 'food', via: 'card', issuerId: 'hdfc', last4: '1234', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('INR 1,499.00 spent using ICICI Bank Card XX4321 on 17-Dec-26 on AMAZON PAY IN. Avl Limit: INR 1,23,456.00. If not you, call your bank.', ON), SPEND),
    { kind: 'spend', amount: 1499, desc: 'AMAZON PAY IN', cat: 'shopping', via: 'card', issuerId: 'icici', last4: '4321', date: '2026-12-17' });
  assert.deepEqual(pick(parseBankSms('Rs.799.00 spent on your SBI Credit Card ending 9876 at NETFLIX on 18/12/26. Trxn. not done by you? Report it to your bank.', ON), SPEND),
    { kind: 'spend', amount: 799, desc: 'NETFLIX', cat: 'entertainment', via: 'card', issuerId: 'sbi', last4: '9876', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Spent INR 3,200.00\nAxis Bank Card no. XX1357\n18-12-26 14:22:11 IST\nBIGBASKET\nAvl Limit: INR 80,000.00\nNot you? SMS BLOCK to your bank', ON), SPEND),
    { kind: 'spend', amount: 3200, desc: 'BIGBASKET', cat: 'groceries', via: 'card', issuerId: 'axis', last4: '1357', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms("Alert: You've spent INR 2,345.00 on your AMEX card ** 54321 at MAKEMYTRIP on 18 December 2026 at 10:00 PM IST.", ON), SPEND),
    { kind: 'spend', amount: 2345, desc: 'MAKEMYTRIP', cat: 'travel', via: 'card', issuerId: 'amex', last4: '4321', date: '2026-12-18' });
  assert.equal(parseBankSms('INR 1,499.00 spent using ICICI Bank Card XX4321 on 17-Dec-26 on AMAZON PAY IN. Avl Limit: INR 1,23,456.00.', ON).available, 123456);
});

test('UPI and account debits', () => {
  assert.deepEqual(pick(parseBankSms('Sent Rs.450.00 From HDFC Bank A/C *5678 To AMIT VERMA On 18/12/26 Ref 600000000001 Not You? Call your bank', ON), SPEND),
    { kind: 'spend', amount: 450, desc: 'AMIT VERMA', cat: 'other', via: 'account', issuerId: 'hdfc', last4: '5678', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('ICICI Bank Acct XX765 debited for Rs 500.00 on 18-Dec-26; ZOMATO LTD credited. UPI:600000000002. Call your bank for dispute.', ON), SPEND),
    { kind: 'spend', amount: 500, desc: 'ZOMATO LTD', cat: 'food', via: 'upi', issuerId: 'icici', last4: '765', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Dear UPI user A/C X2468 debited by 250.0 on date 18Dec26 trf to RAPIDO Refno 600000000003. If not u? call your bank -SBI', ON), SPEND),
    { kind: 'spend', amount: 250, desc: 'RAPIDO', cat: 'cabs', via: 'upi', issuerId: 'sbi', last4: '2468', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('INR 600.00 debited\nA/c no. XX1122\n18-12-26, 10:11:12\nUPI/P2M/600000000004/UBER INDIA\nNot you? Call your bank', { ...ON, from: 'AX-AXISBK-S' }), SPEND),
    { kind: 'spend', amount: 600, desc: 'UBER INDIA', cat: 'cabs', via: 'upi', issuerId: 'axis', last4: '1122', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Sent Rs.150.00 from Kotak Bank AC X3344 to teashop@upi on 18-12-26.UPI Ref 600000000005. Not you, report to your bank.', ON), SPEND),
    { kind: 'spend', amount: 150, desc: 'teashop@upi', cat: 'other', via: 'upi', issuerId: 'kotak', last4: '3344', date: '2026-12-18' });
  const atm = parseBankSms('Rs.2000.00 withdrawn at ATM from A/c XX5678 on 18-12-26. Avl Bal Rs 10,000.00', ON);
  assert.deepEqual([atm.cat, atm.via, atm.amount], ['cash', 'atm', 2000]);
});

test('card bill alerts become card bills', () => {
  const BILL = ['kind', 'issuerId', 'last4', 'totalDue', 'minDue', 'dueDate', 'statementDate'];
  assert.deepEqual(pick(parseBankSms('HDFC Bank Credit Card XX1234 Statement: Total due: Rs.12,345.67, Min.due: Rs.620.00, Due by 05-01-2027.', ON), BILL),
    { kind: 'cc', issuerId: 'hdfc', last4: '1234', totalDue: 12345.67, minDue: 620, dueDate: '2027-01-05', statementDate: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Statement for ICICI Bank Credit Card XX4321 has been generated. Total Amount Due INR 8,765.43, Minimum Amount Due INR 440.00. Payment Due Date 06-JAN-27.', ON), BILL),
    { kind: 'cc', issuerId: 'icici', last4: '4321', totalDue: 8765.43, minDue: 440, dueDate: '2027-01-06', statementDate: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('E-statement of SBI Credit Card ending 9876 dated 15/12/26 has been sent. Total Amt Due Rs 5,432.10; Min Amt Due Rs 271.00; Payable by 04/01/27.', ON), BILL),
    { kind: 'cc', issuerId: 'sbi', last4: '9876', totalDue: 5432.1, minDue: 271, dueDate: '2027-01-04', statementDate: '2026-12-15' });
  assert.deepEqual(pick(parseBankSms('Axis Bank Credit Card XX1357 bill of INR 4,321.00 generated. Minimum due INR 216.00. Due date 03-01-2027.', ON), BILL),
    { kind: 'cc', issuerId: 'axis', last4: '1357', totalDue: 4321, minDue: 216, dueDate: '2027-01-03', statementDate: '2026-12-18' });
});

test('texts that are not bank money moving, a balance or a bill are skipped', () => {
  for (const t of [
    'Your OTP for txn of Rs 1,250.00 at SWIGGY on HDFC Bank Card 1234 is 123456. Do not share it with anyone.',
    'Payment of Rs 12,345.67 has been received on your HDFC Bank Credit Card XX1234. Thank you.',
    'Txn of Rs.999.00 declined on HDFC Bank Card 1234 at FLIPKART due to incorrect PIN.',
    'Rs 499.00 will be debited from your HDFC Bank Card 1234 on 20-12-26 for NETFLIX autopay.',
    'Get a pre-approved personal loan of Rs 5,00,000 from HDFC Bank. Apply now!',
    'Refund of Rs 300.00 for your SWIGGY order has been processed to your ICICI Bank Card XX4321.',
    'AMIT VERMA has requested money from you. On approving, Rs 200.00 will be debited from your account.',
    'Hey, I sent you Rs 500 for dinner yesterday',
  ]) assert.equal(parseBankSms(t, ON), null, t);
});

test('a date that makes no sense falls back to when the phone got the text', () => {
  assert.equal(parseBankSms('Spent Rs.100.00 On HDFC Bank Card 1234 At CAFE On 2031-01-01:10:00:00', ON).date, '2026-12-18');
  assert.equal(smsKey('Spent  Rs.100 at CAFE'), smsKey('spent rs.100 at cafe'));
});

test("the Shortcut's file splits back into texts with their dates and senders", () => {
  const file = [
    '=== Kosh SMS ===', '2026-12-17T21:04:11+05:30', 'From: VM-HDFCBK', 'Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-17:21:04:05',
    '=== Kosh SMS ===', '18 Dec 2026 at 9:12 AM', 'Spent INR 3,200.00', 'Axis Bank Card no. XX1357', 'BIGBASKET', '',
    '=== Kosh SMS ===', '2026-12-18', '',
  ].join('\r\n');
  const m = splitMessages(file);
  assert.equal(m.length, 2);
  assert.deepEqual([m[0].date, m[0].from], ['2026-12-17', 'VM-HDFCBK']);
  assert.deepEqual([m[1].date, m[1].from, m[1].text.split('\n').length], ['2026-12-18', null, 3]);
  // texts copied by hand, one after another
  assert.equal(splitMessages('Spent Rs.10 at A on HDFC Bank Card 1234\n\nSpent Rs.20 at B on HDFC Bank Card 1234\n').length, 2);
});

test('pasting one bank text saves the spend', async () => {
  assert.equal(parseText('Spent Rs.75.00 On HDFC Bank Card 1234 At TEA POINT On 2026-12-18:08:00:00', { date: '2026-12-18' }).kind, 'spend');
  const { doc } = await importText('Spent Rs.75.00 On HDFC Bank Card 1234 At TEA POINT On 2026-12-18:08:00:00', { source: 'paste', name: 'Pasted text', date: '2026-12-18' });
  assert.equal(doc.status, 'applied', doc.error);
  assert.equal(store.all('spends').filter((s) => s.desc === 'TEA POINT').length, 1);
  // the EPF page's balance SMS still goes to EPF
  assert.equal(parseText('Dear member, your passbook balance against UAN 100000000001 is Rs. 1,23,456/-. Contribution of Rs. 3,600/- for due month 112026 has been received.', { kind: 'epf' }).kind, 'epf');
});

test("importing the Shortcut's file adds spends and bills once, matches cards, and can be undone", async () => {
  // Start without the earlier tests' spends (a card spend saved before its card is added now counts on that card).
  for (const x of store.all('spends')) store.del('spends', x.id);
  const card = store.put('cards', { issuerId: 'hdfc', issuer: 'HDFC Bank', name: 'Millennia', last4: '1234' });
  const file = [
    '=== Kosh SMS ===', '2026-12-16T10:00:00+05:30', 'Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-16:09:59:01',
    '=== Kosh SMS ===', '2026-12-17T10:00:00+05:30', 'Sent Rs.450.00 From HDFC Bank A/C *5678 To AMIT VERMA On 17/12/26 Ref 600000000001',
    '=== Kosh SMS ===', '2026-12-18T10:00:00+05:30', 'HDFC Bank Credit Card XX1234 Statement: Total due: Rs.12,345.67, Min.due: Rs.620.00, Due by 05-01-2027.',
    '=== Kosh SMS ===', '2026-12-18T11:00:00+05:30', 'Your OTP is 123456. Do not share it.',
  ].join('\n');
  const first = await importBankTexts(file);
  assert.deepEqual([first.spends, first.bills, first.same, first.other], [2, 1, 0, 1]);
  assert.match(first.doc.summary, /2 spends .* and 1 card bill from bank texts/);
  const swiggy = store.all('spends').find((s) => s.desc === 'SWIGGY');
  assert.equal(swiggy.cardId, card.id);
  assert.equal(store.all('spends').find((s) => s.desc === 'AMIT VERMA').cardId, undefined);
  const bill = store.all('stmts').find((s) => s.cardId === card.id);
  assert.deepEqual([bill.totalDue, bill.dueDate, bill.fromSms], [12345.67, '2027-01-05', true]);

  const again = await importBankTexts(file + '\n=== Kosh SMS ===\n2026-12-19T10:00:00+05:30\nSpent Rs.300.00 On HDFC Bank Card 1234 At UBER On 2026-12-19:09:00:00\n');
  assert.deepEqual([again.spends, again.bills, again.same], [1, 0, 3]);
  assert.equal(store.all('spends').filter((s) => s.desc === 'SWIGGY').length, 1);
  assert.equal(store.all('stmts').filter((s) => s.cardId === card.id).length, 1);
  assert.deepEqual(cardSpendsSinceBill(card.id).map((s) => s.desc), ['UBER', 'SWIGGY']);

  // Undo the first import: its spends go, and its texts can come in again.
  undoDoc(first.doc.id);
  assert.equal(store.all('spends').filter((s) => s.desc === 'SWIGGY').length, 0);
  const third = await importBankTexts(file);
  assert.equal(third.spends, 2);
});

test('the statement PDF and the bill text are one bill, and spends are not counted twice', async () => {
  const card = store.put('cards', { issuerId: 'icici', issuer: 'ICICI Bank', name: 'Amazon Pay', last4: '4321' });
  await importBankTexts([
    'INR 1,499.00 spent using ICICI Bank Card XX4321 on 10-Dec-26 on AMAZON PAY IN. Avl Limit: INR 1,23,456.00.',
    'INR 200.00 spent using ICICI Bank Card XX4321 on 19-Dec-26 on SWIGGY. Avl Limit: INR 1,23,256.00.',
    'Statement for ICICI Bank Credit Card XX4321 has been generated. Total Amount Due INR 8,765.43, Minimum Amount Due INR 440.00. Payment Due Date 06-JAN-27.',
  ].join('\n\n'));
  const bills = () => store.all('stmts').filter((s) => s.cardId === card.id);
  assert.equal(bills().length, 1);
  // The statement PDF comes later: its dates win, and the bill is not duplicated.
  applyParsed({ kind: 'cc', issuerId: 'icici', last4: '4321', statementDate: '2026-12-15', periodFrom: '2026-11-16', periodTo: '2026-12-15', dueDate: '2027-01-06', totalDue: 8765.43, minDue: 440,
    txns: [{ date: '2026-12-10', desc: 'AMAZON PAY IN', amount: 1499, cr: false, cat: 'shopping' }] }, { source: 'upload' });
  assert.equal(bills().length, 1);
  assert.deepEqual([bills()[0].statementDate, bills()[0].fromSms], ['2026-12-15', false]);
  const mine = txnsAll().filter((x) => x.cardId === card.id);
  assert.deepEqual(mine.map((x) => `${x.desc}${x.fromSms ? ' (text)' : ''}`).sort(), ['AMAZON PAY IN', 'SWIGGY (text)']);
  // A late bill text after the PDF only updates the amounts, never the PDF's dates.
  applyParsed(parseBankSms('ICICI Bank Credit Card XX4321: Total Amount Due INR 8,765.43 is due on 06-Jan-27. Pay on time.', { date: '2027-01-02' }), { source: 'sms' });
  assert.equal(bills().length, 1);
  assert.equal(bills()[0].statementDate, '2026-12-15');
});
