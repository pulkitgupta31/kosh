// Kosh documents inbox. After you sign in to EPFO yourself and open your passbook, the iPhone Shortcut
// "Send to Kosh" (share sheet) sends the PDF here, and Kosh collects it the moment you switch back to it,
// reads it on your phone and tells the inbox to delete it. Any statement PDF Kosh reads works the same way.
//
// It runs next to the mail bridge (api/imap.js) and the texts inbox (api/sms.js), with the same
// KOSH_BRIDGE_KEY, KOSH_ALLOWED_ORIGINS and Upstash Redis. Only PDFs are kept, each for 3 days at most and only
// until Kosh has collected it. The bridge never reads, logs or keeps anything else about a file. It never sees
// your EPFO password: you sign in to EPFO yourself.
import { createHash } from 'node:crypto';
import { bad, fail, cors, send, keyOk, sameKey, readBody, redis, cmds as redisCmds } from './_shared.js';

const VERSION = 1;
const KEEP_DAYS = 3; // a file Kosh has not collected by then is deleted anyway
const MAX_WAITING = 20; // files waiting at once
const MAX_FILE = 3 * 1024 * 1024; // a passbook PDF is usually well under 1 MB
const MAX_BODY = Math.ceil((MAX_FILE * 4) / 3) + 16 * 1024; // base64 plus the rest; Vercel allows 4.5 MB
const MAX_NAME = 120;
const INDEX = 'kosh:docs:index'; // sorted set: file id → time it arrived
const ITEM = (id) => `kosh:docs:f:${id}`;
const ID = /^[0-9a-f]{24}$/;

const cmds = (list) => redisCmds(list, 'The documents inbox');

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') return send(res, 204);
  if (req.method === 'GET') return send(res, 200, { service: 'kosh-docs-inbox', version: VERSION, ready: keyOk(), storage: !!redis() });
  if (req.method !== 'POST') return send(res, 405, { code: 'bad_method', message: 'Use POST' });
  if (!keyOk()) return send(res, 500, { code: 'no_key', message: 'Set KOSH_BRIDGE_KEY (at least 16 characters) in the bridge settings, then redeploy' });
  if (!sameKey(req.headers['x-kosh-key'], process.env.KOSH_BRIDGE_KEY)) return send(res, 403, { code: 'bad_key', message: 'The bridge key does not match' });
  if (!redis()) return send(res, 503, { code: 'no_storage', message: 'Add Upstash Redis to the bridge project on Vercel (Storage), then redeploy' });
  let body;
  try {
    body = await readBody(req, MAX_BODY, 'That file is too big. Kosh takes PDFs up to 3 MB.');
  } catch (e) {
    if (e.code === 'too_large') res.setHeader('Connection', 'close'); // the rest of the body is never read
    return send(res, e.status || 400, { code: e.code || 'bad_request', message: e.safe ? e.message : 'The request is not valid JSON' });
  }
  try {
    send(res, 200, await run(body && typeof body === 'object' ? body : {}));
  } catch (e) {
    if (e.safe) return send(res, e.status, { code: e.code, message: e.message });
    send(res, 502, { code: 'storage_error', message: 'The documents inbox could not reach its storage' });
  }
}

async function run(body) {
  const op = body.op || (body.data != null ? 'add' : '');
  switch (op) {
    case 'ping': return { ok: true, version: VERSION };
    case 'add': return add(body);
    case 'list': return list();
    case 'get': return get(body);
    case 'ack': return ack(body);
    default: throw bad('Unknown operation');
  }
}

// The Shortcut's Base64 Encode may wrap lines; a data: URL prefix is fine too.
function decode(data) {
  const s = String(data).replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!s || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(s)) throw bad('Send the PDF as base64 in "data"');
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}
const isPdf = (b) => b.subarray(0, 1024).includes('%PDF-');
const cleanName = (s) => (typeof s === 'string' ? s.replace(/[\x00-\x1f/\\]+/g, ' ').trim().slice(0, MAX_NAME) : '');

// From the Shortcut: { data: base64 PDF, name? } → { ok, kept, duplicate, message }. `message` is what the
// Shortcut shows in its notification, so every answer has one.
async function add(body) {
  if (typeof body.data !== 'string') throw bad('Send the PDF as base64 in "data"');
  const bytes = decode(body.data);
  if (bytes.length > MAX_FILE) throw fail(413, 'too_large', 'That file is too big. Kosh takes PDFs up to 3 MB.');
  if (!isPdf(bytes)) throw fail(415, 'not_pdf', 'That is not a PDF. Share the passbook PDF itself.');
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 24); // the same file twice is kept once
  const now = Date.now();
  const [, , count] = await cmds([
    ['ZREMRANGEBYSCORE', INDEX, '-inf', String(now - KEEP_DAYS * 864e5)],
    ['EXPIRE', INDEX, String(KEEP_DAYS * 86400)],
    ['ZCARD', INDEX],
  ]);
  if (count >= MAX_WAITING) throw fail(507, 'inbox_full', `${MAX_WAITING} files are waiting. Open Kosh to collect them.`);
  const name = cleanName(body.name) || 'Shared PDF';
  const item = JSON.stringify({ id, name, size: bytes.length, at: new Date(now).toISOString(), data: bytes.toString('base64') });
  const [isNew] = await cmds([
    ['SET', ITEM(id), item, 'EX', String(KEEP_DAYS * 86400), 'NX'],
    ['ZADD', INDEX, 'NX', String(now), id],
    ['EXPIRE', INDEX, String(KEEP_DAYS * 86400)],
  ]);
  const duplicate = isNew !== 'OK';
  return { ok: true, kept: true, duplicate, message: duplicate ? 'Kosh already has this file waiting. Switch back to Kosh.' : 'Sent to Kosh. Switch back to Kosh to update it.' };
}

// For Kosh: the files waiting, oldest first, without their contents. → { files: [{ id, name, size, at }] }
async function list() {
  const now = Date.now();
  const [, ids] = await cmds([
    ['ZREMRANGEBYSCORE', INDEX, '-inf', String(now - KEEP_DAYS * 864e5)],
    ['ZRANGE', INDEX, '0', String(MAX_WAITING - 1)],
  ]);
  if (!ids?.length) return { files: [] };
  const [items] = await cmds([['MGET', ...ids.map(ITEM)]]);
  const files = [];
  const gone = [];
  ids.forEach((id, i) => {
    let f = null;
    try { f = items[i] ? JSON.parse(items[i]) : null; } catch { f = null; }
    if (f && typeof f.data === 'string') files.push({ id, name: f.name, size: f.size, at: f.at });
    else gone.push(id);
  });
  if (gone.length) await cmds([['ZREM', INDEX, ...gone]]);
  return { files };
}

// For Kosh: one file. → { id, name, size, at, data: base64 } (404 when it has gone)
async function get(body) {
  if (typeof body.id !== 'string' || !ID.test(body.id)) throw bad('The id is not valid');
  const [raw] = await cmds([['GET', ITEM(body.id)]]);
  let f = null;
  try { f = raw ? JSON.parse(raw) : null; } catch { f = null; }
  if (!f) throw fail(404, 'gone', 'That file is no longer waiting');
  return { id: body.id, name: f.name, size: f.size, at: f.at, data: f.data };
}

// From Kosh, once it has saved what the file says: { ids }. Deleted for good.
async function ack(body) {
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : null;
  if (!ids || ids.length > MAX_WAITING || ids.some((id) => typeof id !== 'string' || !ID.test(id))) throw bad('The ids are not valid');
  if (!ids.length) return { ok: true, deleted: 0 };
  const [deleted] = await cmds([['DEL', ...ids.map(ITEM)], ['ZREM', INDEX, ...ids]]);
  return { ok: true, deleted };
}
