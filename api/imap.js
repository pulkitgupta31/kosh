// Kosh mail bridge. Yahoo, AOL and iCloud Mail have no web API that a browser app can call, so this small
// function signs in to the mailbox over IMAP on Kosh's behalf and answers in JSON.
//
// Deploy this repository to Vercel and set KOSH_BRIDGE_KEY to a long random string (and, optionally,
// KOSH_ALLOWED_ORIGINS to the address Kosh runs at). Kosh sends the key and the mailbox's app password with
// every request. Nothing is stored here, no mail is logged, and mailboxes are opened read-only, so nothing
// is marked read, moved or deleted.
import { ImapFlow } from 'imapflow';
import { createHash, timingSafeEqual } from 'node:crypto';

const VERSION = 1;
const SERVICES = {
  yahoo: { host: 'imap.mail.yahoo.com', port: 993 },
  aol: { host: 'imap.aol.com', port: 993 },
  icloud: { host: 'imap.mail.me.com', port: 993 },
};
const MAX_MESSAGES = 50; // per search
const MAX_FOLDERS = 12;
const MAX_TEXT = 48 * 1024; // of each message's text
const MAX_ATTACHMENT = 3 * 1024 * 1024; // Vercel answers stop at 4.5 MB and base64 adds a third
const TIME_BUDGET = 40_000; // stop reading message text after this, so the answer beats the time limit
const SEARCH_KEYS = new Set(['since', 'before', 'from', 'to', 'subject', 'body', 'text', 'or']);
const SKIP_USES = new Set(['\\Sent', '\\Drafts', '\\Trash', '\\Junk', '\\All', '\\Flagged', '\\Important']);
const SPAM_NAMES = /^(bulk|bulk mail|spam|junk|junk e-?mail)$/i;

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, safe: true });
const bad = (message) => fail(400, 'bad_request', message);

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') return send(res, 204);
  if (req.method === 'GET') return send(res, 200, { service: 'kosh-mail-bridge', version: VERSION, ready: keyOk() });
  if (req.method !== 'POST') return send(res, 405, { code: 'bad_method', message: 'Use POST' });
  if (!keyOk()) return send(res, 500, { code: 'no_key', message: 'Set KOSH_BRIDGE_KEY (at least 16 characters) in the bridge settings, then redeploy' });
  if (!sameKey(req.headers['x-kosh-key'], process.env.KOSH_BRIDGE_KEY)) return send(res, 403, { code: 'bad_key', message: 'The bridge key does not match' });
  let body;
  try {
    body = await readBody(req);
  } catch {
    return send(res, 400, { code: 'bad_request', message: 'The request is not valid JSON' });
  }
  try {
    send(res, 200, await run(body || {}));
  } catch (e) {
    if (e.safe) return send(res, e.status, { code: e.code, message: e.message });
    if (e.authenticationFailed) {
      return send(res, 401, { code: 'auth_failed', message: 'The mail service did not accept that address and app password' });
    }
    const unreachable = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'NoConnection', 'CONNECT_TIMEOUT', 'GREETING_TIMEOUT'].includes(e.code);
    send(res, 502, {
      code: unreachable ? 'upstream_unreachable' : 'upstream_error',
      // the mail server's own words, never message content
      message: unreachable ? 'Could not reach the mail service' : `The mail service answered: ${String(e.responseText || e.message || 'an error').slice(0, 200)}`,
    });
  }
}

async function run(body) {
  if (body.op === 'ping') return { ok: true, version: VERSION };
  const acct = account(body.account);
  const deadline = Date.now() + TIME_BUDGET;
  return withClient(acct, async (client) => {
    switch (body.op) {
      case 'check': return { ok: true, folders: (await folders(client)).map((f) => f.path) };
      case 'search': return { messages: await search(client, body, deadline) };
      case 'message': return { message: await message(client, body.id) };
      case 'attachment': return attachment(client, body.id, body.part);
      default: throw bad('Unknown operation');
    }
  });
}

// ---------- requests ----------

function cors(req, res) {
  const origin = req.headers.origin;
  const allowed = String(process.env.KOSH_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  if (origin && (!allowed.length || allowed.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-kosh-key');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  if (obj === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

const keyOk = () => String(process.env.KOSH_BRIDGE_KEY || '').length >= 16;
const digest = (s) => createHash('sha256').update(String(s ?? '')).digest();
const sameKey = (a, b) => typeof a === 'string' && timingSafeEqual(digest(a), digest(b));

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body; // parsed by Vercel
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) return JSON.parse(String(req.body) || '{}');
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > 64 * 1024) throw new Error('too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function account(a) {
  if (!a || typeof a !== 'object') throw bad('Missing mailbox details');
  if (!Object.hasOwn(SERVICES, a.service)) throw bad('Choose Yahoo, AOL or iCloud');
  const server = testServer() || SERVICES[a.service];
  const user = String(a.user || '').trim();
  const pass = String(a.pass || '').replace(/\s+/g, ''); // app passwords are often shown in groups
  if (!user || !pass || user.length > 200 || pass.length > 200) throw bad('Enter the e-mail address and app password');
  return { ...server, user, pass };
}

// Only for local tests: KOSH_BRIDGE_TEST_IMAP=host:port (plain IMAP) points every account at a test server.
function testServer() {
  const t = process.env.KOSH_BRIDGE_TEST_IMAP;
  if (!t || process.env.VERCEL) return null;
  const [host, port] = t.split(':');
  return { host, port: Number(port), secure: false };
}

async function withClient(acct, fn) {
  const client = new ImapFlow({
    host: acct.host,
    port: acct.port,
    secure: acct.secure !== false,
    doSTARTTLS: acct.secure === false ? false : undefined,
    auth: { user: acct.user, pass: acct.pass },
    logger: false,
    emitLogs: false,
    disableAutoIdle: true,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 45_000,
    clientInfo: { name: 'Kosh mail bridge', version: String(VERSION) },
  });
  client.on('error', () => {}); // a dropped connection rejects the pending call; this keeps it from crashing the function
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

// ---------- mailbox ----------

// INBOX first, then Archive and the person's own folders; never Sent, Drafts, Trash or spam.
async function folders(client) {
  const list = await client.list();
  const usable = list.filter((f) => !(f.flags && (f.flags.has('\\Noselect') || f.flags.has('\\NonExistent'))));
  const inbox = usable.find((f) => f.path.toUpperCase() === 'INBOX');
  const rest = usable
    .filter((f) => f !== inbox && !SKIP_USES.has(f.specialUse) && !SPAM_NAMES.test(f.name))
    .sort((a, b) => (b.specialUse === '\\Archive') - (a.specialUse === '\\Archive'));
  return [inbox, ...rest].filter(Boolean).slice(0, MAX_FOLDERS);
}

// The query is an imapflow search object. `since` is required, so a search never scans a whole mailbox.
// `all: [q1, q2]` runs each part (with the shared keys) and keeps the messages found by every part, since
// one imapflow query cannot hold two OR groups.
function cleanQuery(q, depth = 0) {
  if (!q || typeof q !== 'object' || Array.isArray(q) || depth > 3) throw bad('The search is not valid');
  const out = {};
  for (const [k, v] of Object.entries(q)) {
    if (k === 'all' && depth === 0) {
      if (!Array.isArray(v) || !v.length || v.length > 4) throw bad('The search is not valid');
      out.all = v.map((x) => cleanQuery(x, depth + 1));
    } else if (!SEARCH_KEYS.has(k)) {
      throw bad(`Unknown search key ${k}`);
    } else if (k === 'or') {
      if (!Array.isArray(v) || !v.length || v.length > 40) throw bad('The search is not valid');
      out.or = v.map((x) => cleanQuery(x, depth + 1));
    } else if (k === 'since' || k === 'before') {
      const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T00:00:00Z`) : null;
      if (!d || isNaN(d)) throw bad('Dates must look like 2026-12-31');
      out[k] = d;
    } else {
      if (typeof v !== 'string' || !v.trim() || v.length > 120) throw bad('The search is not valid');
      out[k] = v;
    }
  }
  if (depth === 0 && !out.since) throw bad('A search needs a start date');
  return out;
}

async function searchUids(client, q) {
  const { all, ...shared } = q;
  let found = null;
  for (const part of all || [{}]) {
    const uids = (await client.search({ ...shared, ...part }, { uid: true })) || [];
    found = found ? uids.filter((u) => found.has(u)) : uids;
    found = new Set(found);
    if (!found.size) break;
  }
  return [...(found || [])];
}

async function search(client, body, deadline) {
  const q = cleanQuery(body.query);
  const max = Math.min(MAX_MESSAGES, Math.max(1, Number(body.max) || 25));
  const found = [];
  for (const f of await folders(client)) {
    const box = await client.mailboxOpen(f.path, { readOnly: true }).catch(() => null);
    if (!box || !box.exists) continue;
    const uids = (await searchUids(client, q)).sort((a, b) => b - a).slice(0, max);
    if (!uids.length) continue;
    for (const m of await client.fetchAll(uids, { uid: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true })) {
      const s = shape(f.path, box.uidValidity, m);
      if (!body.pdfOnly || s.attachments.some(isPdf)) found.push(s);
    }
  }
  const picked = found.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, max);
  // message text, folder by folder, while there is time
  if (body.withText !== false) {
    for (const path of [...new Set(picked.map((m) => m.folder))]) {
      if (Date.now() > deadline) break;
      await client.mailboxOpen(path, { readOnly: true });
      for (const m of picked.filter((x) => x.folder === path)) {
        if (Date.now() > deadline) break;
        await addText(client, m);
      }
    }
  }
  return picked.map(publicShape);
}

async function open(client, id) {
  const p = /^(\d+)\.(\d+)@(.+)$/s.exec(String(id || ''));
  if (!p) throw bad('Unknown message');
  const box = await client.mailboxOpen(p[3], { readOnly: true }).catch(() => null);
  if (!box || String(box.uidValidity) !== p[1]) throw fail(404, 'gone', 'That e-mail is no longer in the mailbox');
  const m = await client.fetchOne(p[2], { uid: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true });
  if (!m) throw fail(404, 'gone', 'That e-mail is no longer in the mailbox');
  return shape(p[3], box.uidValidity, m);
}

async function message(client, id) {
  const m = await open(client, id);
  await addText(client, m);
  return publicShape(m);
}

async function attachment(client, id, part) {
  const m = await open(client, id);
  const a = m.attachments.find((x) => x.part === String(part));
  if (!a) throw fail(404, 'gone', 'That attachment is no longer in the e-mail');
  if (a.size && a.size * 0.74 > MAX_ATTACHMENT) throw fail(413, 'too_big', 'That attachment is too large for the bridge (3 MB at most)');
  const dl = await client.download(String(m.uid), a.part, { uid: true, maxBytes: MAX_ATTACHMENT + 1 });
  const buf = dl && dl.content ? await readAll(dl.content) : Buffer.alloc(0);
  if (buf.length > MAX_ATTACHMENT) throw fail(413, 'too_big', 'That attachment is too large for the bridge (3 MB at most)');
  return { filename: a.filename, mimeType: a.mimeType, size: buf.length, content: buf.toString('base64') };
}

// ---------- messages ----------

function shape(folder, uidValidity, m) {
  const env = m.envelope || {};
  const parts = [];
  walk(m.bodyStructure, parts);
  const attachments = parts.filter(isAttachment).map((p) => ({ filename: p.filename || 'attachment', mimeType: p.type, size: p.size || 0, part: p.part }));
  const text = parts.find((p) => p.type === 'text/plain' && !isAttachment(p)) || parts.find((p) => p.type === 'text/html' && !isAttachment(p));
  const date = env.date instanceof Date && !isNaN(env.date) ? env.date : m.internalDate instanceof Date ? m.internalDate : new Date();
  return {
    id: `${uidValidity}.${m.uid}@${folder}`,
    folder,
    uid: m.uid,
    subject: env.subject || '',
    from: (env.from && env.from[0] && env.from[0].address) || '',
    date: date.toISOString(),
    attachments,
    textPart: text ? { part: text.part, type: text.type } : null,
  };
}

function walk(node, out) {
  if (!node) return;
  if (node.childNodes && node.childNodes.length) {
    for (const c of node.childNodes) walk(c, out);
    return;
  }
  out.push({
    part: node.part || '1', // a single-part message has its body at part 1
    type: String(node.type || 'text/plain').toLowerCase(),
    filename: (node.dispositionParameters && node.dispositionParameters.filename) || (node.parameters && node.parameters.name) || '',
    disposition: String(node.disposition || '').toLowerCase(),
    size: node.size || 0,
  });
}

const isAttachment = (p) => p.disposition === 'attachment' || (!!p.filename && !p.type.startsWith('text/'));
const isPdf = (a) => a.mimeType === 'application/pdf' || /\.pdf$/i.test(a.filename || '');

async function addText(client, m) {
  if (!m.textPart) {
    m.body = '';
    return;
  }
  try {
    const dl = await client.download(String(m.uid), m.textPart.part, { uid: true, maxBytes: MAX_TEXT });
    m.body = dl && dl.content ? (await readAll(dl.content)).toString('utf8') : '';
    m.bodyType = m.textPart.type === 'text/html' ? 'html' : 'text';
  } catch {
    m.body = null; // Kosh asks for it again with `message`
  }
}

const publicShape = ({ textPart, uid, ...m }) => m;

async function readAll(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}
