// The five cards Kosh is checked against: American Express Platinum Reserve, SBI Card Cashback, Kiwi (YES BANK
// RuPay on UPI), ICICI Bank Amazon Pay and HDFC Bank Swiggy. Texts, alert e-mails, bill notices, statement
// layouts, password patterns and the card list. Every text, name, card ending and amount here is made up.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const { parseBankSms, parseAlertMail } = await import('../js/parse/sms.js');
const { parseText, parseLines } = await import('../js/parse/index.js');
const { candidates } = await import('../js/parse/passwords.js');
const { catalogById, guessCatalog, cardRate, issuerFromText } = await import('../js/data/catalog.js');
const { mailQueries } = await import('../js/mail/queries.js');
const store = await import('../js/store.js');
const { importBankTexts, importText } = await import('../js/importer.js');

before(async () => { await store.init(); });

const ON = { date: '2026-12-18' };
const pick = (r, keys) => Object.fromEntries(keys.map((k) => [k, r?.[k]]));
const SPEND = ['kind', 'amount', 'desc', 'via', 'issuerId', 'last4', 'date'];
const BILL = ['kind', 'issuerId', 'last4', 'totalDue', 'minDue', 'dueDate', 'statementDate'];

// ---------- texts ----------

test('Kiwi: UPI payments from the YES BANK RuPay credit card are card spends', () => {
  const a = parseBankSms('INR 250.00 spent on YES BANK Card X5678 @UPI_ZEPTO MARKETPLACE on 18-12-2026 05:12:33 PM. Avl Lmt INR 49,750.00. SMS BLKCC 5678 to your bank if not you', ON);
  assert.deepEqual(pick(a, SPEND), { kind: 'spend', amount: 250, desc: 'ZEPTO MARKETPLACE', via: 'card', issuerId: 'yes', last4: '5678', date: '2026-12-18' });
  assert.equal(a.upi, true);
  assert.equal(a.available, 49750);
  const b = parseBankSms('Rs.120.00 debited from your YES BANK RuPay Credit Card XX5678 via UPI to teashop@ybl on 18-12-26. UPI Ref 600000000011. Not you? Call your bank', ON);
  assert.deepEqual(pick(b, SPEND), { kind: 'spend', amount: 120, desc: 'teashop@ybl', via: 'card', issuerId: 'yes', last4: '5678', date: '2026-12-18' });
  const c = parseBankSms('You paid Rs 340.00 to BLUE TOKAI COFFEE using your Kiwi RuPay credit card ending 5678 on 18 Dec 2026.', ON);
  assert.deepEqual(pick(c, SPEND), { kind: 'spend', amount: 340, desc: 'BLUE TOKAI COFFEE', via: 'card', issuerId: 'yes', last4: '5678', date: '2026-12-18' });
  // a sender id alone is enough to know the bank
  assert.equal(parseBankSms('INR 99.00 spent on Card X5678 @UPI_CHAI POINT on 18-12-2026.', { ...ON, from: 'JD-YESBNK-S' }).issuerId, 'yes');
  // a YES BANK savings account UPI debit stays an account payment
  assert.equal(parseBankSms('Rs 500.00 debited from YES BANK A/c XX9012 via UPI to grocer@ybl on 18-12-26.', ON).via, 'upi');
});

test('Kiwi: bill generated and bill due texts', () => {
  assert.deepEqual(pick(parseBankSms('Your YES BANK Credit Card XX5678 statement has been generated. Total Amt Due: INR 5,432.10, Min Amt Due: INR 272.00, Due Date: 05-01-2027.', ON), BILL),
    { kind: 'cc', issuerId: 'yes', last4: '5678', totalDue: 5432.1, minDue: 272, dueDate: '2027-01-05', statementDate: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Reminder: payment of Rs 5,432.10 for your Kiwi credit card ending 5678 is due on 05 Jan 2027. Pay in the Kiwi app.', ON), BILL),
    { kind: 'cc', issuerId: 'yes', last4: '5678', totalDue: 5432.1, minDue: null, dueDate: '2027-01-05', statementDate: '2026-12-18' });
});

test('American Express: spends with 5-digit card endings, and bills', () => {
  const a = parseBankSms("Alert: You've spent INR 12,345.00 on your AMEX card ** 54321 at TAJ HOTELS on 18 December 2026 at 10:00 PM IST. Call your bank if this was not made by you.", ON);
  assert.deepEqual(pick(a, SPEND), { kind: 'spend', amount: 12345, desc: 'TAJ HOTELS', via: 'card', issuerId: 'amex', last4: '4321', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Your American Express Card ending 54321 statement dated 15/12/26 is ready. Total amount due Rs. 23,456.78. Minimum amount due Rs. 1,172.84. Payment due date 04/01/27.', ON), BILL),
    { kind: 'cc', issuerId: 'amex', last4: '4321', totalDue: 23456.78, minDue: 1172.84, dueDate: '2027-01-04', statementDate: '2026-12-15' });
});

test('HDFC Bank Swiggy: newer spend wording and due reminders', () => {
  assert.deepEqual(pick(parseBankSms('Spent Rs.1250 From HDFC Bank Card x1234 At SWIGGY On 2026-12-18:20:15:33 Not You? To Block+Reissue Call your bank/SMS BLOCK CC 1234', ON), SPEND),
    { kind: 'spend', amount: 1250, desc: 'SWIGGY', via: 'card', issuerId: 'hdfc', last4: '1234', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Payment of Rs.12,345.67 for HDFC Bank Credit Card XX1234 is due on 05-01-2027. Minimum due Rs.620.00. Ignore if paid.', ON), BILL),
    { kind: 'cc', issuerId: 'hdfc', last4: '1234', totalDue: 12345.67, minDue: 620, dueDate: '2027-01-05', statementDate: '2026-12-18' });
});

test('SBI Card Cashback: spends, bills and due reminders', () => {
  assert.deepEqual(pick(parseBankSms('Rs.799.00 spent on your SBI Credit Card ending with 9876 at NETFLIX on 18/12/26. Trxn. not done by you? Report it to your bank.', ON), SPEND),
    { kind: 'spend', amount: 799, desc: 'NETFLIX', via: 'card', issuerId: 'sbi', last4: '9876', date: '2026-12-18' });
  assert.deepEqual(pick(parseBankSms('Payment of Rs.5,432.10 towards your SBI Card ending 9876 is due on 04/01/27. Min Amt Due Rs.271.00. Pls ignore if paid.', ON), BILL),
    { kind: 'cc', issuerId: 'sbi', last4: '9876', totalDue: 5432.1, minDue: 271, dueDate: '2027-01-04', statementDate: '2026-12-18' });
});

test('ICICI Bank Amazon Pay: spend texts', () => {
  assert.deepEqual(pick(parseBankSms('INR 1,499.00 spent using ICICI Bank Card XX4321 on 17-Dec-26 on AMAZON. Avl Limit: INR 1,23,456.00. If not you, call your bank.', ON), SPEND),
    { kind: 'spend', amount: 1499, desc: 'AMAZON', via: 'card', issuerId: 'icici', last4: '4321', date: '2026-12-17' });
});

test('texts that only look like bills or spends are still skipped', () => {
  for (const t of [
    'Payment of Rs 5,432.10 has been received on your YES BANK Credit Card XX5678. Thank you.',
    'Get 5% cashback on your Kiwi credit card at Swiggy this weekend. T&C apply.',
    'Your OTP for txn of Rs 250.00 on YES BANK Card X5678 is 123456.',
  ]) assert.equal(parseBankSms(t, ON), null, t);
});

// ---------- alert e-mails ----------

const FOOTER = '\n\n' + 'This is a system generated e-mail. Please do not reply. '.repeat(30) + '\n\nDisclaimer: ' + 'Never share your PIN or OTP with anyone. '.repeat(20);

test('card alert e-mails are read around the amount, not the footer', () => {
  const icici = parseAlertMail('Transaction alert for your ICICI Bank Credit Card\nDear Customer,\n\nYour ICICI Bank Credit Card XX4321 has been used for a transaction of INR 1,499.00 on Dec 18, 2026 at 08:12:20. Info: AMAZON PAY IN. The Available Credit Limit on your card is INR 1,21,957.00.' + FOOTER, ON);
  assert.deepEqual(pick(icici, SPEND), { kind: 'spend', amount: 1499, desc: 'AMAZON PAY IN', via: 'card', issuerId: 'icici', last4: '4321', date: '2026-12-18' });
  const hdfc = parseAlertMail('Alert : Update on your HDFC Bank Credit Card\nDear Card Member,\n\nThank you for using your HDFC Bank Credit Card ending 1234 for Rs 1250.00 at SWIGGY on 18-12-2026 20:15:33.' + FOOTER, ON);
  assert.deepEqual(pick(hdfc, SPEND), { kind: 'spend', amount: 1250, desc: 'SWIGGY', via: 'card', issuerId: 'hdfc', last4: '1234', date: '2026-12-18' });
  const sbi = parseAlertMail('Transaction Alert from SBI Card\n\nRs. 799.00 spent on your SBI Credit Card ending 9876 at NETFLIX on 18/12/26.' + FOOTER, ON);
  assert.equal(sbi.desc, 'NETFLIX');
  assert.equal(parseAlertMail('Your HDFC Bank Credit Card statement is ready.' + FOOTER, ON), null);
});

test('a spend that comes as a text and as an alert e-mail is saved once', async () => {
  const card = store.put('cards', { issuerId: 'icici', issuer: 'ICICI Bank', name: 'Amazon Pay', catalogId: 'icici-amazonpay', last4: '4321' });
  await importBankTexts('INR 2,222.00 spent using ICICI Bank Card XX4321 on 18-Dec-26 on AMAZON. Avl Limit: INR 1,00,000.00.');
  const res = await importText('Dear Customer,\nYour ICICI Bank Credit Card XX4321 has been used for a transaction of INR 2,222.00 on Dec 18, 2026 at 09:00:00. Info: AMAZON PAY IN.' + FOOTER,
    { source: 'email', kind: 'spend', subject: 'Transaction alert', from: 'ICICI Bank <alerts@icicibank.com>', date: '2026-12-18', messageId: 'm-dup-1', account: 'gmail-test' });
  assert.match(res.doc.summary, /already saved/);
  assert.equal(store.all('spends').filter((s) => s.amount === 2222 && s.cardId === card.id).length, 1);
});

test('a Kiwi UPI spend lands on the Kiwi card, and an Amex spend on the Amex card', async () => {
  const kiwi = store.put('cards', { issuerId: 'yes', issuer: 'YES BANK', name: 'Kiwi', catalogId: 'yes-kiwi', last4: '5678' });
  const amex = store.put('cards', { issuerId: 'amex', issuer: 'American Express', name: 'Platinum Reserve', catalogId: 'amex-platinum-reserve', last4: '4321' });
  await importBankTexts([
    'INR 250.00 spent on YES BANK Card X5678 @UPI_ZEPTO MARKETPLACE on 18-12-2026 05:12:33 PM. Avl Lmt INR 49,750.00.',
    "Alert: You've spent INR 3,000.00 on your AMEX card ** 54321 at TAJ HOTELS on 18 December 2026 at 10:00 PM IST.",
  ].join('\n\n'));
  const s = store.all('spends');
  assert.equal(s.find((x) => x.desc === 'ZEPTO MARKETPLACE').cardId, kiwi.id);
  assert.equal(s.find((x) => x.desc === 'TAJ HOTELS').cardId, amex.id);
});

// ---------- mail searches ----------

test('mail searches cover each bank of your cards, including bill notices without a PDF', () => {
  const qs = mailQueries(null, { issuers: ['amex', 'sbi', 'yes', 'icici', 'hdfc'] });
  const bills = qs.find((q) => q.id === 'cardbills'), alerts = qs.find((q) => q.id === 'alerts');
  for (const d of ['aexp.com', 'americanexpress.com', 'sbicard.com', 'gokiwi.in', 'yes.bank.in', 'icicibank.com', 'icici.bank.in', 'hdfcbank.net', 'hdfc.bank.in']) {
    assert.ok(bills.q.includes(d) && alerts.q.includes(d), d);
    assert.ok(alerts.kql.includes(d), `${d} in Outlook search`);
  }
  assert.match(bills.q, /-has:attachment/);
  assert.equal(alerts.kind, 'spend');
  // statement PDFs (HDFC, ICICI, SBI, Kiwi) come through the general statements search first
  assert.equal(qs[0].id, 'statements');
  assert.ok(qs.findIndex((q) => q.id === 'cardbills') > 0);
  // with no cards yet, every card issuer is searched
  assert.ok(mailQueries(null).find((q) => q.id === 'alerts').q.includes('axisbank.com'));
});

// ---------- statements ----------

const profile = { name: 'Rahul Sharma', dob: '1990-01-01', pan: 'ABCDE1234F', mobile: '+91 98765 43210', extra: [] };

test('password guesses cover these banks\' statement PDFs', () => {
  const g = candidates({ profile, last4s: ['5678', '9876'] });
  for (const [bank, pw] of [['HDFC Bank', 'RAHU0101'], ['ICICI Bank', 'rahu0101'], ['SBI Card', '010119909876'], ['YES BANK', 'RAHU0101']]) {
    assert.ok(g.includes(pw), `${bank}: ${pw}`);
  }
});

const lines = (s) => s.trim().split('\n');

test('Amex statement: labels, five-digit ending and the card name', () => {
  const r = parseLines(lines(`
American Express Banking Corp.
Platinum Reserve Credit Card
Card Number XXXX-XXXXXX-54321
Statement Period From November 16 to December 15, 2026
Opening Balance Rs 10,000.00
Closing Balance Rs 23,456.78
Minimum Payment Due Rs 1,172.84
Payment Due Date January 4, 2027
Credit Limit Rs 5,00,000.00
16/11/2026  PAYMENT RECEIVED. THANK YOU  10,000.00 CR
18/11/2026  TAJ HOTELS MUMBAI  12,345.00
02/12/2026  AMAZON PAY INDIA  11,111.78
`), { from: 'American Express <AmericanExpress@welcome.aexp.com>' });
  assert.deepEqual(pick(r, ['kind', 'issuerId', 'catalogId', 'last4', 'totalDue', 'minDue', 'dueDate']),
    { kind: 'cc', issuerId: 'amex', catalogId: 'amex-platinum-reserve', last4: '4321', totalDue: 23456.78, minDue: 1172.84, dueDate: '2027-01-04' });
  assert.equal(r.txns.length, 3);
  assert.equal(r.txns.find((t) => /PAYMENT/.test(t.desc)).cr, true);
});

test('Kiwi (YES BANK) statement', () => {
  const r = parseLines(lines(`
YES BANK Credit Card Statement
Kiwi RuPay Credit Card
Card Number 6520 XXXX XXXX 5678
Statement Date 15/12/2026
Statement Period 16/11/2026 to 15/12/2026
Total Amount Due Rs. 5,432.10
Minimum Amount Due Rs. 272.00
Payment Due Date 05/01/2027
Credit Limit Rs. 50,000.00
20/11/2026  UPI-ZEPTO MARKETPLACE  1,234.10
05/12/2026  UPI-BLUE TOKAI COFFEE  4,198.00
`));
  assert.deepEqual(pick(r, ['kind', 'issuerId', 'catalogId', 'last4', 'totalDue', 'minDue', 'dueDate', 'statementDate']),
    { kind: 'cc', issuerId: 'yes', catalogId: 'yes-kiwi', last4: '5678', totalDue: 5432.1, minDue: 272, dueDate: '2027-01-05', statementDate: '2026-12-15' });
  assert.equal(r.txns.length, 2);
});

test('statements name the right card: Swiggy variants, Amazon Pay, Cashback SBI', () => {
  assert.equal(guessCatalog('hdfc', 'Swiggy HDFC Bank Credit Card Statement'), catalogById('hdfc-swiggy'));
  assert.equal(guessCatalog('hdfc', 'Swiggy BLCK HDFC Bank Credit Card Statement'), catalogById('hdfc-swiggy-blck'));
  assert.equal(guessCatalog('hdfc', 'Swiggy Ornge HDFC Bank Credit Card'), catalogById('hdfc-swiggy-ornge'));
  assert.equal(guessCatalog('icici', 'ICICI Bank Amazon Pay Credit Card'), catalogById('icici-amazonpay'));
  assert.equal(guessCatalog('sbi', 'CASHBACK SBI Card Monthly Statement'), catalogById('sbi-cashback'));
  assert.equal(issuerFromText('Kiwi credit card statement').id, 'yes');
  assert.equal(issuerFromText('', 'Kiwi <service@gokiwi.in>').id, 'yes');
  // a Kiwi fruit at the grocer does not make a statement YES BANK's
  assert.equal(issuerFromText('KIWI FRUITS 120.00'), null);
});

test('Amex bill notice e-mail without a PDF becomes a bill', async () => {
  const card = store.put('cards', { issuerId: 'amex', issuer: 'American Express', name: 'Platinum Reserve', catalogId: 'amex-platinum-reserve', last4: '9999' });
  const body = [
    'Your American Express statement is ready',
    'Dear Card Member,',
    'Your statement for your Platinum Reserve Credit Card ending 69999 is now available online.',
    'Statement date: 15 December 2026',
    'Total amount due: Rs 7,654.32',
    'Minimum payment due: Rs 382.72',
    'Payment due date: 04 January 2027',
  ].join('\n');
  const res = await importText(body, { source: 'email', subject: 'Your American Express statement is ready', from: 'American Express <AmericanExpress@welcome.aexp.com>', date: '2026-12-16', messageId: 'm-amex-1', account: 'gmail-test' });
  assert.equal(res.doc.status, 'applied', res.doc.error);
  const bill = store.all('stmts').find((s) => s.cardId === card.id);
  assert.deepEqual([bill.totalDue, bill.minDue, bill.dueDate], [7654.32, 382.72, '2027-01-04']);
});

// ---------- the card list ----------

test('the five cards are in the list with the rates from the issuers\' pages', () => {
  const rate = (id, cat) => cardRate({ catalogId: id }, cat).r;
  assert.equal(rate('amex-platinum-reserve', 'fuel'), 0);
  assert.equal(rate('amex-platinum-reserve', 'bills'), 0);
  assert.equal(rate('amex-platinum-reserve', 'travel'), 1);
  assert.equal(catalogById('amex-platinum-reserve').fee, 10000);
  assert.equal(catalogById('amex-platinum-reserve').waiver, 1000000);
  assert.equal(rate('sbi-cashback', 'online'), 5);
  assert.equal(rate('sbi-cashback', 'other'), 1);
  assert.deepEqual(catalogById('sbi-cashback').caps, { online: 2000, other: 2000, total: 4000 });
  assert.equal(rate('yes-kiwi', 'upi'), 1.5);
  assert.equal(rate('yes-kiwi', 'online'), 0.5);
  assert.equal(rate('yes-kiwi', 'bills'), 0);
  assert.equal(catalogById('yes-kiwi').network, 'RuPay');
  assert.equal(rate('icici-amazonpay', 'amazon'), 5);
  assert.equal(rate('icici-amazonpay', 'fuel'), 0);
  assert.equal(rate('hdfc-swiggy', 'food'), 10);
  assert.equal(rate('hdfc-swiggy', 'online'), 5);
  assert.equal(rate('hdfc-swiggy', 'fuel'), 0);
  assert.deepEqual(catalogById('hdfc-swiggy').caps, { food: 1500, online: 1500, other: 500 });
  for (const id of ['amex-platinum-reserve', 'sbi-cashback', 'yes-kiwi', 'icici-amazonpay', 'hdfc-swiggy', 'hdfc-swiggy-ornge', 'hdfc-swiggy-blck']) {
    const c = catalogById(id);
    assert.equal(c.checked, '2026-12', id);
    assert.match(c.src, /^https:\/\//, id);
  }
});

test('pasting a Kiwi text works like any bank text', () => {
  assert.equal(parseText('INR 250.00 spent on YES BANK Card X5678 @UPI_ZEPTO MARKETPLACE on 18-12-2026 05:12:33 PM.', ON).kind, 'spend');
});
