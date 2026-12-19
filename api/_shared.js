// What the bridge's inboxes (api/sms.js for bank texts, api/docs.js for PDFs) share: the key check, CORS,
// JSON answers and Upstash Redis over its REST API. Vercel does not turn files starting with _ into routes.
import { createHash, timingSafeEqual } from 'node:crypto';

export const fail = (status, code, message) => Object.assign(new Error(message), { status, code, safe: true });
export const bad = (message) => fail(400, 'bad_request', message);

export function cors(req, res) {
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

export function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  if (obj === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

export const keyOk = () => String(process.env.KOSH_BRIDGE_KEY || '').length >= 16;
const digest = (s) => createHash('sha256').update(String(s ?? '')).digest();
export const sameKey = (a, b) => typeof a === 'string' && timingSafeEqual(digest(a), digest(b));

// JSON body, at most `max` bytes. `tooLarge` is the message for a body over that.
export async function readBody(req, max, tooLarge) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body; // parsed by Vercel
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
    if (req.body.length > max) throw fail(413, 'too_large', tooLarge);
    return JSON.parse(String(req.body) || '{}');
  }
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > max) throw fail(413, 'too_large', tooLarge);
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

// The Vercel Marketplace adds KV_REST_API_URL and KV_REST_API_TOKEN; a database linked by hand may use the
// UPSTASH_REDIS_REST_ names instead.
export function redis() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

// Runs the commands in order and returns their results; any failed command fails the lot.
// `what` names the inbox in the error ("The texts inbox").
export async function cmds(list, what) {
  const db = redis();
  const down = () => fail(502, 'storage_error', `${what} could not reach its storage`);
  let r;
  try {
    r = await fetch(`${db.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${db.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(list),
    });
  } catch {
    throw down();
  }
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j) || j.some((x) => !x || x.error)) throw down();
  return j.map((x) => x.result);
}
