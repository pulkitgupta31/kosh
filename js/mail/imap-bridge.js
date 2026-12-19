// Yahoo, AOL and iCloud Mail (self-hosted Kosh). These services have no web API a browser app can call, so
// Kosh asks your own mail bridge (api/imap.js, deployed to Vercel) to read them over IMAP with an app password.
// The bridge address, its key and each app password stay on this device.
import { local } from '../platform.js';
import { b64ToBytes } from '../util.js';
import { toDay, htmlToText } from './msg.js';

export const SERVICES = {
  yahoo: { label: 'Yahoo Mail', short: 'Yahoo', passwordHelp: 'Yahoo account → Account security → Generate app password' },
  aol: { label: 'AOL Mail', short: 'AOL', passwordHelp: 'AOL account → Account security → Generate app password' },
  icloud: { label: 'iCloud Mail', short: 'iCloud', passwordHelp: 'account.apple.com → Sign-In and Security → App-Specific Passwords' },
};
export const serviceName = (a) => SERVICES[a.service]?.short || 'Mail';

export const bridge = () => local.get('bridge', { url: '', key: '' });
export const setBridge = (v) => local.set('bridge', { url: cleanUrl(v.url), key: String(v.key || '').trim() });
export const bridgeReady = () => { const b = bridge(); return !!(b.url && b.key); };

// The bridge must be https, except on this computer while testing.
export function cleanUrl(u) {
  let s = String(u || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  const url = new URL(s);
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !localHost) throw new Error('The bridge address must start with https://');
  if (url.pathname === '/' || url.pathname === '') url.pathname = '/api/imap';
  url.hash = '';
  return url.toString();
}

const err = (code, message, extra = {}) => ({ code, message, ...extra });

async function call(body, b = bridge()) {
  if (!b.url || !b.key) throw err('bridge_missing', 'Set up your mail bridge in Settings first');
  let r;
  try {
    r = await fetch(b.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kosh-Key': b.key }, body: JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw err('bridge_unreachable', 'Could not reach your mail bridge. Check its address in Settings, and that it allows this site.');
  }
  const j = await r.json().catch(() => null);
  if (r.ok && j) return j;
  const code = j?.code;
  if (r.status === 403 || code === 'bad_key') throw err('bridge_key', 'Your mail bridge did not accept its key. Check it in Settings.');
  if (code === 'no_key') throw err('bridge_key', 'Your mail bridge has no key yet. Set KOSH_BRIDGE_KEY where it is deployed.');
  if (r.status === 401 || code === 'auth_failed') throw err('auth_failed', 'The mail service did not accept the address and app password');
  if (r.status === 404 && !j) throw err('bridge_unreachable', 'There is no mail bridge at that address. Check it in Settings.');
  throw err(code || 'upstream_error', j?.message || `The mail bridge answered ${r.status}`);
}

// Settings → Test the bridge: GET needs no key and says whether the key is set.
export async function pingBridge(b = bridge()) {
  const url = cleanUrl(b.url);
  let r;
  try {
    r = await fetch(url, { cache: 'no-store' });
  } catch {
    throw new Error('Could not reach it. Check the address, and that KOSH_ALLOWED_ORIGINS includes this site.');
  }
  const j = await r.json().catch(() => null);
  if (!j || j.service !== 'kosh-mail-bridge') throw new Error('That address is not a Kosh mail bridge');
  if (!j.ready) throw new Error('The bridge is there, but KOSH_BRIDGE_KEY is not set where it is deployed');
  await call({ op: 'ping' }, { url, key: b.key });
  return true;
}

// Sign-in check before a mailbox is saved. Returns the folders Kosh will read.
export async function checkMailbox({ service, email, pass }) {
  const j = await call({ op: 'check', account: { service, user: email, pass } });
  return j.folders || [];
}

const norm = (m) => ({
  id: m.id,
  subject: m.subject || '',
  from: m.from || '',
  date: toDay(m.date),
  snippet: '',
  body: m.body == null ? null : m.bodyType === 'html' ? htmlToText(m.body) : m.body,
  attachments: (m.attachments || []).map((a) => ({ filename: a.filename, mimeType: a.mimeType, size: a.size, part: a.part })),
});

export function imapProvider(account) {
  const acct = () => ({ service: account.service, user: account.email, pass: account.pass });
  const guard = async (p) => {
    try {
      return await p;
    } catch (e) {
      if (e?.code === 'auth_failed') throw { ...e, code: 'needs_reauth', message: `${account.email} needs a new app password`, account };
      throw e;
    }
  };
  return {
    id: account.id,
    label: account.email,
    // q is an IMAP query from mailQueries(): { query, pdfOnly }
    async search(q, max = 50) {
      const j = await guard(call({ op: 'search', account: acct(), query: q.query, pdfOnly: !!q.pdfOnly, max }));
      return (j.messages || []).map(norm);
    },
    async message(m0) {
      if (m0.body != null && m0.attachments) return m0; // the search already brought its text
      return norm((await guard(call({ op: 'message', account: acct(), id: m0.id }))).message);
    },
    async attachment(m, a) {
      const j = await guard(call({ op: 'attachment', account: acct(), id: m.id, part: a.part }));
      return b64ToBytes(j.content);
    },
  };
}
