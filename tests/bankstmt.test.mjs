// A bank account statement PDF (ICICI's "Statement of Transactions") brings its transactions into the
// account, counted once with the texts and e-mails Kosh already has. The fixture is made up: fictional
// names, account number, amounts and reference numbers (see tests/make_fixtures.py).
import './node-polyfill.mjs';
import test, { before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

const root = new URL('../', import.meta.url);
const pdfjs = await import(new URL('vendor/pdf.min.mjs', root).href);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', root).href;
const { setPdfLib } = await import('../js/parse/pdf.js');
setPdfLib(pdfjs);
const { parsePdf } = await import('../js/parse/index.js');
const { bankTxns } = await import('../js/parse/bankstmt.js');
const store = await import('../js/store.js');
const { importBytes, importBankTexts, undoDoc } = await import('../js/importer.js');
const { accountTxns } = await import('../js/ingest.js');
const { spendByMonth } = await import('../js/insights.js');

before(async () => { await store.init(); });
beforeEach(() => { for (const c of ['spends', 'holdings', 'docs', 'cards', 'stmts']) for (const x of store.all(c)) store.del(c, x.id); });

const fx = () => new Uint8Array(readFileSync(new URL('tests/fixtures/bank_icici.pdf', root)));
const META = { filename: 'OpTransactionHistory19-12-2026.pdf', name: 'OpTransactionHistory19-12-2026.pdf' };
const banks = () => store.all('holdings').filter((h) => h.kind === 'bank');

test("ICICI's transaction history is read as a bank statement, not a loan, with every row and its direction", async () => {
  const { result: r } = await parsePdf(fx(), [], META);
  assert.deepEqual([r.kind, r.bank, r.account, r.opening, r.closing, r.asOf], ['bank', 'ICICI Bank', '4567', 10000, 32650, '2026-12-19']);
  assert.deepEqual(r.txns.map((x) => [x.date, x.cr ? 'in' : 'out', x.amount, x.desc, x.cat, x.via, x.ref || null]), [
    ['2026-12-01', 'in', 5000, 'RAVI KUMAR', 'income', 'upi', '600000000701'],
    ['2026-12-03', 'out', 250, 'TEA SHOP', 'other', 'upi', '600000000702'],
    ['2026-12-05', 'out', 12000, 'Loan EMI', 'emi', 'account', null],
    ['2026-12-10', 'in', 30000, 'ACME PVT L', 'income', 'account', null],
    ['2026-12-19', 'out', 100, 'DEMO USER', 'other', 'upi', '600000000705'],
  ]);
});

test('importing it adds the transactions to the ICICI account once, next to what texts already brought in', async () => {
  // Texts that came in before: the ICICI debit and the HSBC money-in of one transfer.
  await importBankTexts([
    `=== Kosh SMS ===\n2026-12-19T17:56:00+05:30\nICICI Bank Acct XX567 debited for Rs 100.00 on 19-Dec-26; DEMO USER credited. UPI:600000000705.`,
    `=== Kosh SMS ===\n2026-12-19T17:56:02+05:30\nYour HSBC Acc XXXXXX4006 is credited for INR 100.00 on 19-Dec-26 from 9000000000@goaxb. UPI Ref No 600000000705`,
  ].join('\n'));
  assert.equal(banks().find((h) => h.bank === 'ICICI Bank').account, '567');

  const { doc } = await importBytes(fx(), META);
  assert.equal(doc.status, 'applied');
  assert.match(doc.summary, /4 transactions added, 1 already saved/);
  const icici = banks().find((h) => h.bank === 'ICICI Bank');
  assert.deepEqual([icici.name, icici.account, icici.value, icici.balFrom], ['ICICI Bank ••4567', '4567', 32650, 'statement']);
  assert.equal(banks().length, 2, 'the statement found the account the texts made');
  const txns = accountTxns(icici.id);
  assert.equal(txns.length, 5);
  const transfer = txns.find((x) => x.amount === 100);
  assert.deepEqual([transfer.source, transfer.cat, transfer.twinFrom], ['sms', 'transfer', ['statement']]);
  // December's spending counts each payment once; the transfer and money in are not spending.
  assert.equal(spendByMonth(1, '2026-12-19')[0].value, 12250);

  // The same statement again adds nothing; undo takes its rows out and leaves the texts.
  const again = await importBytes(fx(), { ...META, name: 'copy.pdf', filename: 'copy.pdf' });
  assert.equal(accountTxns(icici.id).length, 5, again.doc?.summary || again.old?.summary);
  undoDoc(doc.id);
  assert.deepEqual(accountTxns(banks().find((h) => h.bank === 'ICICI Bank').id).map((x) => x.source), ['sms']);
});

test('a row whose direction the balance and columns cannot settle is left out rather than guessed', () => {
  const lines = ['Transaction  Withdrawal  Deposit  Balance', 'TEA SHOP', '1  03.12.2026  250.00  14750.00', 'UPI/TEA SHOP/XXop@ybl/600000000702/', 'CAFE', '2  04.12.2026  50.00  14700.00', 'UPI/CAFE/XXcf@ybl/600000000703/'];
  const r = bankTxns(lines, null);
  assert.deepEqual(r.txns.map((x) => [x.desc, x.cr]), [['CAFE', false]]);
});
