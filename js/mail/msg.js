// One message shape for every mail source:
// {id, threadId, subject, from, date:'YYYY-MM-DD', snippet, body, attachments:[{filename, mimeType, size, attachmentId}]}
import { iso, b64ToBytes } from '../util.js';

const td = new TextDecoder();
export const isPdf = (a) => /\.pdf$/i.test(a.filename || '') || /pdf/i.test(a.mimeType || '');

export function htmlToText(html) {
  try {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    doc.querySelectorAll('script,style,head').forEach((n) => n.remove());
    doc.querySelectorAll('br,p,div,tr,li,h1,h2,h3,td').forEach((n) => n.append('\n'));
    return (doc.body?.textContent || '').replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  } catch {
    return String(html).replace(/<[^>]+>/g, ' ');
  }
}
export function decodeB64Text(data) {
  try { return td.decode(b64ToBytes(data)); } catch { return ''; }
}
export function toDay(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d{10,13}$/.test(String(v))) {
    const n = Number(v);
    return iso(new Date(n < 1e12 ? n * 1000 : n));
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) {
    const d = new Date(v);
    return isNaN(d) ? String(v).slice(0, 10) : iso(d);
  }
  const d = new Date(v);
  return isNaN(d) ? null : iso(d);
}

// Gmail REST API message (format=full), also what some connectors pass through.
export function fromGmailApi(j) {
  const headers = {};
  for (const h of j.payload?.headers || []) headers[h.name.toLowerCase()] = h.value;
  const attachments = [];
  let plain = '', html = '';
  const walk = (p) => {
    if (!p) return;
    if (p.filename && (p.body?.attachmentId || p.body?.size)) attachments.push({ filename: p.filename, mimeType: p.mimeType, size: p.body?.size, attachmentId: p.body?.attachmentId });
    else if (p.mimeType === 'text/plain' && p.body?.data) plain += decodeB64Text(p.body.data);
    else if (p.mimeType === 'text/html' && p.body?.data) html += decodeB64Text(p.body.data);
    (p.parts || []).forEach(walk);
  };
  walk(j.payload);
  return {
    id: j.id, threadId: j.threadId, subject: headers.subject || '', from: headers.from || '', date: toDay(j.internalDate ? Number(j.internalDate) : headers.date),
    snippet: j.snippet || '', body: plain || (html ? htmlToText(html) : ''), attachments,
  };
}

// Anything else a connector returns: walk it and pick out message-like objects.
export function blocksOf(res) {
  const out = [];
  if (res == null) return out;
  if (res.structuredContent) out.push(res.structuredContent);
  for (const b of res.content || []) {
    if (b && b.type === 'text' && typeof b.text === 'string') {
      try { out.push(JSON.parse(b.text)); } catch { out.push(b.text); }
    }
  }
  if (!out.length && res.payload !== undefined) out.push(res.payload);
  return out;
}

const ID_KEYS = ['messageId', 'message_id', 'id'];
const pickStr = (o, keys) => { for (const k of keys) if (typeof o[k] === 'string' && o[k]) return o[k]; return ''; };
function headerMap(o) {
  const m = {};
  const hs = o.headers || o.payload?.headers;
  if (Array.isArray(hs)) {
    for (const h of hs) if (h && h.name) m[String(h.name).toLowerCase()] = h.value;
  } else if (hs && typeof hs === 'object') {
    for (const [k, v] of Object.entries(hs)) m[k.toLowerCase()] = v;
  }
  return m;
}
function attachmentsIn(o) {
  const out = [];
  const seen = new Set();
  const visit = (x, d) => {
    if (!x || typeof x !== 'object' || d > 6) return;
    if (Array.isArray(x)) return x.forEach((y) => visit(y, d + 1));
    const fn = x.filename || x.fileName || x.name;
    if (typeof fn === 'string' && /\.[a-z0-9]{2,5}$/i.test(fn) && (x.mimeType || x.mime_type || x.attachmentId || x.attachment_id || x.size || x.contentType)) {
      const key = fn + '|' + (x.attachmentId || x.attachment_id || '');
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ filename: fn, mimeType: x.mimeType || x.mime_type || x.contentType || '', size: x.size || x.body?.size, attachmentId: x.attachmentId || x.attachment_id || x.body?.attachmentId });
      }
    }
    for (const [k, v] of Object.entries(x)) if (v && typeof v === 'object' && k !== 'headers') visit(v, d + 1);
  };
  visit(o.attachments || o.payload || o.parts || o, 0);
  return out;
}
function bodyIn(o) {
  let best = '';
  const visit = (x, d, key) => {
    if (d > 6 || x == null) return;
    if (typeof x === 'string') {
      if (/body|text|plain|content|html|snippet|data/i.test(key || '') && x.length > best.length) best = x;
      return;
    }
    if (Array.isArray(x)) return x.forEach((y) => visit(y, d + 1, key));
    if (typeof x === 'object') {
      if ((x.mimeType === 'text/plain' || x.mimeType === 'text/html') && x.body?.data) {
        const t = decodeB64Text(x.body.data);
        if (t.length > best.length) best = t;
      }
      for (const [k, v] of Object.entries(x)) if (k !== 'headers' && k !== 'attachments') visit(v, d + 1, k);
    }
  };
  visit(o, 0, '');
  return /<\/?(html|div|p|table|br|span)\b/i.test(best) ? htmlToText(best) : best;
}

export function normalizeAny(o) {
  if (o && o.payload && o.payload.headers && o.id) return fromGmailApi(o);
  const h = headerMap(o);
  const fromV = o.from || o.sender || h.from || '';
  return {
    id: pickStr(o, ID_KEYS),
    threadId: pickStr(o, ['threadId', 'thread_id']),
    subject: pickStr(o, ['subject', 'title']) || h.subject || '',
    from: typeof fromV === 'string' ? fromV : fromV.email || fromV.address || fromV.name || '',
    date: toDay(o.internalDate ?? o.date ?? o.receivedAt ?? o.received ?? o.timestamp ?? h.date),
    snippet: pickStr(o, ['snippet', 'preview', 'bodyPreview']),
    body: bodyIn(o),
    attachments: attachmentsIn(o),
  };
}

// Pull message-like objects out of a search or thread result.
export function messagesIn(res) {
  const out = [];
  const seen = new Set();
  const visit = (x, d) => {
    if (!x || typeof x !== 'object' || d > 7) return;
    if (Array.isArray(x)) return x.forEach((y) => visit(y, d + 1));
    const id = pickStr(x, ID_KEYS);
    const looks = id && (x.subject || x.snippet || x.threadId || x.thread_id || x.headers || x.payload || x.from || x.internalDate || x.labelIds);
    const isThread = Array.isArray(x.messages);
    if (looks && !isThread && !seen.has(id)) {
      seen.add(id);
      out.push(normalizeAny(x));
    }
    for (const [k, v] of Object.entries(x)) if (v && typeof v === 'object' && k !== 'headers' && k !== 'payload' && k !== 'attachments') visit(v, d + 1);
  };
  for (const b of blocksOf(res)) visit(b, 0);
  return out;
}
export function nextTokenIn(res) {
  for (const b of blocksOf(res)) {
    if (b && typeof b === 'object') {
      const t = b.nextPageToken || b.next_page_token || b.nextCursor || b.cursor;
      if (typeof t === 'string' && t) return t;
    }
  }
  return null;
}
// Shape of a result without its values, for the troubleshooting panel.
export function shapeOf(x, d = 0) {
  if (d > 3) return '…';
  if (Array.isArray(x)) return x.length ? [shapeOf(x[0], d + 1), `×${x.length}`] : [];
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).slice(0, 25).map((k) => [k, shapeOf(x[k], d + 1)]));
  return typeof x;
}
