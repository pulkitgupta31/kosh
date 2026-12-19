// Every bank account your texts mention is listed, by bank and ending, with "balance not known yet" until a
// text shows its balance. Every text here is made up: fictional names, account endings, amounts and references.
import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const { parseBankSms } = await import('../js/parse/sms.js');
const store = await import('../js/store.js');
const { importBankTexts, undoDoc } = await import('../js/importer.js');
const { addAccountsFromTexts, addAccountsFromTextsOnce } = await import('../js/ingest.js');

before(async () => { await store.init(); });
beforeEach(() => {
  for (const c of ['spends', 'holdings', 'docs', 'cards', 'stmts']) for (const x of store.all(c)) store.del(c, x.id);
  store.setSettings({ textAccounts: undefined });
});

const ON = { date: '2026-12-19' };
const file = (...texts) => texts.map(([at, t]) => `=== Kosh SMS ===\n${at}\n${t}`).join('\n');
const at = (h) => `2026-12-19T${String(h).padStart(2, '0')}:00:00+05:30`;
const banks = () => store.all('holdings').filter((h) => h.kind === 'bank').sort((a, b) => a.name.localeCompare(b.name));
const view = () => banks().map((h) => [h.name, h.account, h.value ?? null]);

// One money-out or money-in text in each bank's usual wording, none with a balance.
const TEXTS = [
  ['HDFC', 'Sent Rs.500.00 From HDFC Bank A/C *1234 To RAVI KUMAR On 19/12/26 Ref 600000000101 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808'],
  ['ICICI', 'ICICI Bank Acct XX765 debited for Rs 250.00 on 19-Dec-26; TEA SHOP credited. UPI:600000000102. Call 18002662 for dispute. SMS BLOCK 765 to 9215676766'],
  ['SBI', 'Dear UPI user A/C X2468 debited by 300.0 on date 19Dec26 trf to RAVI KUMAR Refno 600000000103. If not u? call 1800111109. -SBI'],
  ['Axis', 'INR 400.00 debited\nA/c no. XX1122\n19-12-26, 10:15:00\nUPI/P2A/600000000104/RAVI KUMAR\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank'],
  ['Kotak', 'Sent Rs.150.00 from Kotak Bank AC X3344 to teashop@upi on 19-12-26.UPI Ref 600000000105. Not you, https://kotak.com/KBANKT/Fraud'],
  ['Yes', 'INR 600.00 debited from A/c XX5566 on 19-DEC-2026 15:00:00 to VPA ravi@okaxis (UPI Ref No 600000000106). -Yes Bank'],
  ['IDFC', 'Your A/C XXXXXXX7788 has been debited with INR 700.00 on 19/12/2026 towards UPI to RAVI KUMAR. -IDFC FIRST Bank'],
  ['HDFC in', 'Update! INR 2,000.00 deposited in HDFC Bank A/c XX9900 on 19-DEC-26 for NEFT Cr-ACME0001-ACME PVT LTD-PULKIT DEMO.'],
];

test('the usual money-out and money-in texts of each bank name the account, its bank and its ending', () => {
  const want = {
    HDFC: ['HDFC Bank', '1234'], ICICI: ['ICICI Bank', '765'], SBI: ['SBI', '2468'], Axis: ['Axis Bank', '1122'],
    Kotak: ['Kotak Mahindra Bank', '3344'], Yes: ['Yes Bank', '5566'], IDFC: ['IDFC FIRST Bank', '7788'], 'HDFC in': ['HDFC Bank', '9900'],
  };
  for (const [name, t] of TEXTS) {
    const r = parseBankSms(t, ON);
    assert.ok(r, name);
    assert.ok(['spend', 'credit'].includes(r.kind), name);
    assert.ok(r.via === 'account' || r.via === 'upi', `${name}: ${r.via}`);
    assert.equal(r.acct, true, name);
    assert.equal(r.last4, want[name][1], name);
    assert.ok(r.bank && r.bank.toLowerCase().startsWith(want[name][0].toLowerCase().split(' ')[0]), `${name}: ${r.bank}`);
  }
});

test('every account a text mentions is listed, with no balance until a text shows one', async () => {
  const r = await importBankTexts(file(...TEXTS.map(([, t], i) => [at(9 + i), t])));
  assert.equal(r.spends + r.credits, TEXTS.length);
  const list = banks();
  assert.equal(list.length, TEXTS.length);
  for (const h of list) {
    assert.equal(h.value, undefined, h.name);
    assert.equal(h.asOf, undefined, h.name);
    assert.match(h.name, /^.+ ••\d{3,4}$/);
    assert.ok(String(h.account).length <= 4, 'only the ending is kept');
  }
  // A later text with the balance fills it in; the next one without a balance moves it.
  await importBankTexts(file(
    [at(18), 'Available balance in your A/c XX1234 is Rs 10,000.00 as on 19-12-26. -HDFC Bank'],
    [at(19), 'Sent Rs.1,000.00 From HDFC Bank A/C *1234 To CAFE On 19/12/26 Ref 600000000107'],
  ));
  const hdfc = banks().find((h) => h.account === '1234');
  assert.deepEqual([hdfc.value, hdfc.balFrom], [9000, 'text']);
  assert.equal(banks().length, TEXTS.length);
  // Undoing an import removes the accounts it added, and only those.
  const more = await importBankTexts(file([at(20), 'Rs.100.00 debited from A/c XX3030 on 19-12-26 to VPA shop@okaxis. UPI Ref 600000000108. -Axis Bank']));
  assert.equal(banks().length, TEXTS.length + 1);
  undoDoc(more.doc.id);
  assert.equal(banks().length, TEXTS.length);
  assert.ok(r.doc);
});

test('one account shown with different masks, or with and without the bank name, is listed once', async () => {
  await importBankTexts(file(
    [at(9), 'ICICI Bank Acct XX765 debited for Rs 250.00 on 19-Dec-26; TEA SHOP credited. UPI:600000000110.'],
    [at(10), 'Dear Customer, Acct XX0765 is credited with Rs 5000.00 on 19-Dec-26 from RAVI KUMAR. UPI:600000000111-ICICI Bank.'],
    [at(11), 'Rs.800.00 debited from A/c XX4455 on 19-12-26 to VPA shop@okaxis. UPI Ref 600000000112.'],
    [at(12), 'Rs.900.00 debited from your A/c XXXXXX4455 on 19-12-26. UPI Ref 600000000113. -Axis Bank'],
  ));
  assert.deepEqual(view(), [['Axis Bank ••4455', '4455', null], ['ICICI Bank ••0765', '0765', null]]);
  // A name you typed stays as you typed it, while the bank and the longer ending are still filled in.
  for (const h of banks()) store.del('holdings', h.id);
  store.put('holdings', { kind: 'bank', name: 'Salary account', account: '765', source: 'sms' });
  await importBankTexts(file([at(13), 'ICICI Bank Acct XX0765 debited for Rs 10.00 on 19-Dec-26; CAFE credited. UPI:600000000114.']));
  assert.deepEqual(banks().map((h) => [h.name, h.bank, h.account]), [['Salary account', 'ICICI Bank', '0765']]);
});

test('cards, debit cards and cash withdrawals never become bank accounts', async () => {
  store.put('cards', { name: 'Kiwi', issuerId: 'yes', last4: '9988' });
  await importBankTexts(file(
    [at(9), 'Spent Rs.1,250.00 On HDFC Bank Card 4321 At SWIGGY On 2026-12-19:10:15:33. Not You? Call 18002586161'],
    [at(10), 'Rs.700.00 spent on your SBI Debit Card ending 8765 at AMAZON on 19/12/26. Avl Bal Rs 20,000.00'],
    [at(11), 'Rs.2000.00 withdrawn at ATM from A/c XX6543 on 19-12-26. -HDFC Bank'],
    [at(12), 'INR 300.00 debited from A/c XX9988 on 19-DEC-2026 to VPA cafe@okaxis (UPI Ref No 600000000120). -Yes Bank'],
    [at(13), 'Hey, I sent you Rs 500 from my account'],
  ));
  assert.deepEqual(banks(), []);
});

test('a text that only says an account ending is listed under a plain name until a text names the bank', async () => {
  await importBankTexts(file([at(9), 'Rs.5,000.00 credited to your A/c XX5678 on 19-12-26 by NEFT from ACME PVT LTD.']));
  assert.deepEqual(view(), [['Bank account ••5678', '5678', null]]);
  await importBankTexts(file([at(10), 'Rs.100.00 debited from A/c XX5678 on 19-12-26 to VPA shop@okaxis. UPI Ref 600000000130. -Axis Bank']));
  assert.deepEqual(view(), [['Axis Bank ••5678', '5678', null]]);
});

test('accounts named in texts saved before this change are added once, from what was saved', () => {
  store.put('spends', { key: 'smsold1', date: '2026-12-10', amount: 500, desc: 'RAVI', cr: false, via: 'upi', bank: 'HDFC Bank', last4: '1234', source: 'sms' });
  store.put('spends', { key: 'smsold2', date: '2026-12-11', amount: 900, desc: 'ACME', cr: true, via: 'account', bank: 'SBI', last4: '2468', source: 'sms' });
  store.put('spends', { key: 'smsold3', date: '2026-12-12', amount: 50, desc: 'SHOP', cr: false, via: 'card', bank: 'HDFC Bank', last4: '4321', source: 'sms' });
  store.put('spends', { key: 'smsold4', date: '2026-12-12', amount: 60, desc: 'ATM', cr: false, via: 'atm', bank: 'SBI', last4: '6543', source: 'sms' });
  store.put('holdings', { kind: 'bank', name: 'SBI savings', bank: 'SBI', account: '2468', value: 100, asOf: '2026-12-01', balFrom: 'manual' });
  assert.equal(addAccountsFromTextsOnce().length, 1);
  assert.deepEqual(view(), [['HDFC Bank ••1234', '1234', null], ['SBI savings', '2468', 100]]);
  // Only once: an account you delete afterwards is not brought back by old texts.
  store.del('holdings', banks().find((h) => h.account === '1234').id);
  assert.equal(addAccountsFromTextsOnce().length, 0);
  assert.equal(addAccountsFromTexts().length, 1);
});

test("HSBC's money-in text is read, lists the account and pairs with the debit from your other bank", async () => {
  // HSBC India's wording ("Acc", "credited for INR", a UPI id as the sender), with made-up digits.
  const hsbc = 'Your HSBC Acc XXXXXX4006 is credited for INR 100.00 on 19-Dec-26 from 9000000000@goaxb. UPI Ref No 600000000301';
  const r = parseBankSms(hsbc, ON);
  assert.deepEqual([r.kind, r.amount, r.bank, r.last4, r.acct, r.via, r.date], ['credit', 100, 'HSBC', '4006', true, 'upi', '2026-12-19']);
  const res = await importBankTexts(file(
    [at(17), 'ICICI Bank Acct XX765 debited for Rs 100.00 on 19-Dec-26; PULKIT DEMO credited. UPI:600000000301. Call 18002662 for dispute.'],
    [at(17), hsbc],
  ));
  assert.deepEqual([res.spends, res.credits, res.transfers], [1, 1, 1]);
  assert.deepEqual(view(), [['HSBC ••4006', '4006', null], ['ICICI Bank ••765', '765', null]]);
  assert.ok(store.all('spends').every((x) => x.cat === 'transfer'));
});

test('an account number written in groups with the middle hidden gives its ending', () => {
  const end = (t) => parseBankSms(t, ON)?.last4;
  assert.equal(end('Your A/C 071-XXXXXX-006 has been credited with INR 2,500.00 on 19DEC26 by IMPS from RAVI KUMAR. -HSBC'), '006');
  assert.equal(end('HSBC: Your account XXX-XXX123-006 is credited for INR 2500.00 on 19 Dec 2026 by IMPS. Available balance INR 4,000.00'), '3006');
  // A date after an ending is not part of the number.
  assert.equal(end('INR 400.00 debited\nA/c no. XX1122\n19-12-26, 10:15:00\nUPI/P2A/600000000104/RAVI KUMAR\nAxis Bank'), '1122');
});

test("each account's transactions are its own: other banks with the same ending, cards and other accounts stay out", async () => {
  const { accountTxns } = await import('../js/ingest.js');
  await importBankTexts(file(
    [at(9), 'Sent Rs.500.00 From HDFC Bank A/C *1234 To TEA SHOP On 19/12/26 Ref 600000000401'],
    [at(10), 'Credit Alert! Rs.200.00 credited to HDFC Bank A/c XX1234 on 19-12-26 from VPA demo@okaxis (UPI 600000000402)'],
    [at(11), 'Rs.300.00 debited from A/c XX1234 on 19-12-26 to VPA shop@okaxis. UPI Ref 600000000403. -Axis Bank'],
    [at(12), 'Spent Rs.1,250.00 On HDFC Bank Card 1234 At SWIGGY On 2026-12-19:12:15:33. Not You? Call 18002586161'],
    [at(13), 'ICICI Bank Acct XX765 debited for Rs 250.00 on 19-Dec-26; CAFE credited. UPI:600000000404.'],
  ));
  const hdfc = banks().find((h) => h.bank === 'HDFC Bank');
  const axis = banks().find((h) => h.bank === 'Axis Bank');
  assert.deepEqual(accountTxns(hdfc.id).map((x) => [x.desc, x.amount, !!x.cr]), [['demo@okaxis', 200, true], ['TEA SHOP', 500, false]]);
  assert.deepEqual(accountTxns(axis.id).map((x) => x.amount), [300]);
});

test('an account page groups its transactions by month with what came in and went out', async () => {
  const { byMonth } = await import('../js/pages/bank.js');
  const m = byMonth([
    { id: 'a', date: '2026-12-19', amount: 200, cr: true }, { id: 'b', date: '2026-12-02', amount: 50 },
    { id: 'c', date: '2026-11-30', amount: 500 },
  ]);
  assert.deepEqual(m.map((x) => [x.month, x.in, x.out, x.list.length]), [['2026-12', 200, 50, 2], ['2026-11', 0, 500, 1]]);
});
