// Kosh texts inbox. The iPhone Shortcut sends each bank text here as it arrives, and Kosh collects the new
// ones each time it opens, then tells the inbox to delete them. So texts reach Kosh with no file to import.
//
// It runs next to the mail bridge (api/imap.js) and uses the same KOSH_BRIDGE_KEY and KOSH_ALLOWED_ORIGINS.
// Texts wait in a small Redis database added from the Vercel Marketplace (Upstash Redis, free plan); see the
// README → Bank texts on iPhone. Only texts Kosh reads as bank alerts are kept, each for 30 days at most and
// only until Kosh has collected it. Text contents are never logged.
import { createHash, timingSafeEqual } from 'node:crypto';
import { parseBankSms } from '../js/parse/sms.js';

const VERSION = 1;
const KEEP_DAYS = 30; // a text Kosh has not collected by then is deleted anyway
const MAX_WAITING = 1000; // texts waiting at once
const MAX_TEXT = 2000; // characters in one text; a long SMS is about 1,600
const MAX_BODY = 16 * 1024;
const MAX_LIST = 200; // texts in one answer
const MAX_ACK = 500;
const INDEX = 'kosh:sms:index'; // sorted set: text id → time it arrived
const ITEM = (id) => `kosh:sms:t:${id}`;

const fail = (status, code, message) => Object.assign(new Error(message), { status, code, safe: true });
const bad = (message) => fail(400, 'bad_request', message);

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') return send(res, 204);
  if (req.method === 'GET') return send(res, 200, { service: 'kosh-texts-inbox', version: VERSION, ready: keyOk(), storage: !!redis() });
  if (req.method !== 'POST') return send(res, 405, { code: 'bad_method', message: 'Use POST' });
  if (!keyOk()) return send(res, 500, { code: 'no_key', message: 'Set KOSH_BRIDGE_KEY (at least 16 characters) in the bridge settings, then redeploy' });
  if (!sameKey(req.headers['x-kosh-key'], process.env.KOSH_BRIDGE_KEY)) return send(res, 403, { code: 'bad_key', message: 'The bridge key does not match' });
  if (!redis()) return send(res, 503, { code: 'no_storage', message: 'Add Upstash Redis to the bridge project on Vercel (Storage), then redeploy' });
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    return send(res, e.status || 400, { code: e.code || 'bad_request', message: e.safe ? e.message : 'The request is not valid JSON' });
  }
  try {
    send(res, 200, await run(body && typeof body === 'object' ? body : {}));
  } catch (e) {
    if (e.safe) return send(res, e.status, { code: e.code, message: e.message });
    // never the text, only that storage failed
    send(res, 502, { code: 'storage_error', message: 'The texts inbox could not reach its storage' });
  }
}

async function run(body) {
  const op = body.op || (body.text != null ? 'add' : '');
  switch (op) {
    case 'ping': return { ok: true, version: VERSION };
    case 'add': return add(body);
    case 'list': return list(body);
    case 'ack': return ack(body);
    default: throw bad('Unknown operation');
  }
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
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
    if (req.body.length > MAX_BODY) throw fail(413, 'too_large', 'That is too long for one text');
    return JSON.parse(String(req.body) || '{}');
  }
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > MAX_BODY) throw fail(413, 'too_large', 'That is too long for one text');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

// ---------- storage: Upstash Redis over its REST API, so the bridge needs no extra package ----------

// The Vercel Marketplace adds KV_REST_API_URL and KV_REST_API_TOKEN; a database linked by hand may use the
// UPSTASH_REDIS_REST_ names instead.
function redis() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

// Runs the commands in order and returns their results; any failed command fails the lot.
async function cmds(list) {
  const db = redis();
  let r;
  try {
    r = await fetch(`${db.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${db.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(list),
    });
  } catch {
    throw fail(502, 'storage_error', 'The texts inbox could not reach its storage');
  }
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j) || j.some((x) => !x || x.error)) throw fail(502, 'storage_error', 'The texts inbox could not reach its storage');
  return j.map((x) => x.result);
}

// ---------- operations ----------

const clean = (s, max) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
// The same text sent twice (two automations both match it) is kept once.
const textId = (text) => createHash('sha256').update(text.toLowerCase().replace(/\s+/g, ' ')).digest('hex').slice(0, 24);
const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : undefined);

// From the Shortcut: { text, date?, from? }. Texts that are not bank alerts are dropped here, so a message
// from a friend that happens to say "Rs" never leaves the phone's file.
async function add(body) {
  if (typeof body.text !== 'string' || !body.text.trim()) throw bad('Send the text as "text"');
  if (body.text.length > MAX_TEXT) throw fail(413, 'too_large', 'That is too long for one text');
  const text = clean(body.text, MAX_TEXT);
  const date = clean(body.date, 60) || null; // the phone's own time; Kosh falls back to the text's date
  const from = clean(body.from, 60) || undefined;
  let parsed = null;
  try { parsed = parseBankSms(text, { date: day(date || ''), from }); } catch { parsed = null; }
  if (!parsed) return { ok: true, kept: false };
  const id = textId(text);
  const now = Date.now();
  const [, , count] = await cmds([
    ['ZREMRANGEBYSCORE', INDEX, '-inf', String(now - KEEP_DAYS * 864e5)],
    ['EXPIRE', INDEX, String(KEEP_DAYS * 86400)],
    ['ZCARD', INDEX],
  ]);
  if (count >= MAX_WAITING) throw fail(507, 'inbox_full', `${MAX_WAITING} texts are waiting. Open Kosh to collect them.`);
  const item = JSON.stringify({ id, text, date, from, at: new Date(now).toISOString() });
  const [isNew] = await cmds([
    ['SET', ITEM(id), item, 'EX', String(KEEP_DAYS * 86400), 'NX'],
    ['ZADD', INDEX, 'NX', String(now), id],
    ['EXPIRE', INDEX, String(KEEP_DAYS * 86400)],
  ]);
  return { ok: true, kept: true, duplicate: isNew !== 'OK' };
}

// For Kosh: the oldest waiting texts first. → { texts: [{ id, text, date, from }], more }
async function list(body) {
  const max = Math.min(MAX_LIST, Math.max(1, Number(body.max) || MAX_LIST));
  const now = Date.now();
  const [, ids] = await cmds([
    ['ZREMRANGEBYSCORE', INDEX, '-inf', String(now - KEEP_DAYS * 864e5)],
    ['ZRANGE', INDEX, '0', String(max)], // one extra, to know whether more are waiting
  ]);
  const page = (ids || []).slice(0, max);
  if (!page.length) return { texts: [], more: false };
  const [items] = await cmds([['MGET', ...page.map(ITEM)]]);
  const texts = [];
  const gone = [];
  page.forEach((id, i) => {
    let t = null;
    try { t = items[i] ? JSON.parse(items[i]) : null; } catch { t = null; }
    if (t && typeof t.text === 'string') texts.push({ id, text: t.text, date: t.date || null, from: t.from || null });
    else gone.push(id);
  });
  if (gone.length) await cmds([['ZREM', INDEX, ...gone]]); // expired: drop them from the index too
  return { texts, more: (ids || []).length > max };
}

// From Kosh, once it has saved them: { ids }. Deleted for good.
async function ack(body) {
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : null;
  if (!ids || ids.length > MAX_ACK || ids.some((id) => typeof id !== 'string' || !/^[0-9a-f]{24}$/.test(id))) throw bad('The ids are not valid');
  if (!ids.length) return { ok: true, deleted: 0 };
  const [deleted] = await cmds([['DEL', ...ids.map(ITEM)], ['ZREM', INDEX, ...ids]]);
  return { ok: true, deleted };
}
