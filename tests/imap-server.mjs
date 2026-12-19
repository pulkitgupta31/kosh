// A throwaway IMAP server for tests, filled with fictional mail. Log in as testuser / testpass, or as
// rahul.sharma@yahoo.com with the app password abcdefghijklmnop.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const hoodiecrow = require('hoodiecrow-imap');

const fixture = (n) => readFileSync(new URL(`fixtures/${n}`, import.meta.url));
const wrap = (b64) => b64.replace(/.{1,76}/g, '$&\r\n');
const day = (offset) => new Date(Date.now() - offset * 864e5);
const rfcDate = (d) => d.toUTCString().replace('GMT', '+0000');

function mail({ from, subject, date, text, html, pdf }) {
  const head = [`From: ${from}`, 'To: rahul.sharma@yahoo.com', `Subject: ${subject}`, `Date: ${rfcDate(date)}`, `Message-ID: <${Math.random().toString(36).slice(2)}@example.test>`, 'MIME-Version: 1.0'];
  if (!pdf) {
    const type = html ? 'text/html' : 'text/plain';
    return [...head, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: 8bit', '', html || text].join('\r\n');
  }
  const b = 'kosh-test-boundary';
  return [
    ...head, `Content-Type: multipart/mixed; boundary="${b}"`, '',
    `--${b}`, 'Content-Type: text/plain; charset=utf-8', '', text, '',
    `--${b}`, `Content-Type: application/pdf; name="${pdf.name}"`, `Content-Disposition: attachment; filename="${pdf.name}"`,
    'Content-Transfer-Encoding: base64', '', wrap(fixture(pdf.file).toString('base64')),
    `--${b}--`, '',
  ].join('\r\n');
}

export const MESSAGES = {
  INBOX: [
    { from: 'HDFC Bank <emailstatements.cards@hdfcbank.net>', subject: 'Your HDFC Bank Credit Card Statement', date: day(5),
      text: 'Dear Customer, your statement for card ending 1234 is attached.', pdf: { name: 'Statement_1234.pdf', file: 'cc_hdfc.pdf' } },
    { from: 'Netflix <info@account.netflix.com>', subject: 'Your Netflix receipt', date: day(9),
      html: '<p>Your <b>Netflix</b> membership was renewed.</p><p>Amount: Rs. 649.00</p><p>Next billing date: 15 January 2027</p>' },
    { from: 'A friend <friend@example.test>', subject: 'Lunch on Sunday?', date: day(2), text: 'Are you free?' },
    { from: 'Old Bank <estatement@hdfcbank.net>', subject: 'Statement from long ago', date: day(800),
      text: 'Too old to be searched.', pdf: { name: 'old.pdf', file: 'epf.pdf' } },
  ],
  Archive: [
    { from: 'CAMS <donotreply@camsonline.com>', subject: 'Consolidated Account Statement', date: day(20),
      text: 'Your CAS is attached.', pdf: { name: 'CAS.pdf', file: 'cas_cams.pdf' } },
  ],
  'Bulk Mail': [
    { from: 'HDFC Bank <spam@hdfcbank.net>', subject: 'Statement (spam folder)', date: day(3), text: 'In spam.', pdf: { name: 'spam.pdf', file: 'cc_sbi.pdf' } },
  ],
  Sent: [
    { from: 'rahul.sharma@yahoo.com', subject: 'Fwd: statement', date: day(4), text: 'Sent by me.', pdf: { name: 'sent.pdf', file: 'cc_sbi.pdf' } },
  ],
};

export function startImap() {
  const msgs = (list) => list.map((m) => ({ raw: mail(m), internaldate: m.date, flags: [] }));
  const server = hoodiecrow({
    plugins: ['SPECIAL-USE'],
    users: { testuser: { password: 'testpass' }, 'rahul.sharma@yahoo.com': { password: 'abcdefghijklmnop' } },
    storage: {
      INBOX: { messages: msgs(MESSAGES.INBOX) },
      '': {
        separator: '/',
        folders: {
          Archive: { 'special-use': '\\Archive', messages: msgs(MESSAGES.Archive) },
          'Bulk Mail': { 'special-use': '\\Junk', messages: msgs(MESSAGES['Bulk Mail']) },
          Sent: { 'special-use': '\\Sent', messages: msgs(MESSAGES.Sent) },
        },
      },
    },
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, close: () => new Promise((r) => server.close(r)) })));
}
