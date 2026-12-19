// Text helpers for Indian financial documents: dates, rupee amounts, label → value lookup.
import { iso } from '../util.js';

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MN = '(jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)[a-z]*\\.?';
const DATE_SRC = [
  `\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b`, // 1-3 ISO
  `\\b(\\d{1,2})[\\/\\-.](\\d{1,2})[\\/\\-.](\\d{4}|\\d{2})\\b`, // 4-6 DD/MM/YYYY
  `\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-\\/]*${MN}[\\s\\-\\/,']*(\\d{4}|\\d{2})\\b`, // 7-9 DD MMM YYYY
  `\\b${MN}\\s*(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})\\b`, // 10-12 MMM DD, YYYY
].join('|');
export const DATE_RE = new RegExp(DATE_SRC, 'i');
const DATE_RE_G = new RegExp(DATE_SRC, 'gi');

function mk(y, m, d) {
  y = +y; m = +m; d = +d;
  if (y < 100) y += y > 70 ? 1900 : 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1950 || y > 2100) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getMonth() !== m - 1) return null;
  return iso(dt);
}
function fromMatch(m) {
  if (m[1]) return mk(m[1], m[2], m[3]);
  if (m[4]) return mk(m[6], m[5], m[4]);
  if (m[7]) return mk(m[9], MON[m[8].toLowerCase().slice(0, 3)] || MON[m[8].toLowerCase()], m[7]);
  if (m[10]) return mk(m[12], MON[m[10].toLowerCase().slice(0, 3)], m[11]);
  return null;
}
export function parseDate(s) {
  if (!s) return null;
  for (const m of String(s).matchAll(DATE_RE_G)) {
    const d = fromMatch(m);
    if (d) return d;
  }
  return null;
}
export function allDates(s) {
  const out = [];
  for (const m of String(s || '').matchAll(DATE_RE_G)) {
    const d = fromMatch(m);
    if (d) out.push({ d, i: m.index, len: m[0].length });
  }
  return out;
}
export const stripDates = (s) => String(s || '').replace(DATE_RE_G, ' ');

// Amounts: ₹ / Rs / INR / ` (old rupee font), Indian or western grouping, optional Cr/Dr.
const AMT_SRC = '(?:₹|rs\\.?|inr|`)?\\s*(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d{1,2})?|\\d+\\.\\d{1,2}|\\d{1,9})(?:\\s*(cr|dr)\\b)?';
const AMT_RE_G = new RegExp(AMT_SRC, 'gi');
export function amounts(s, { requireDecimal = false } = {}) {
  const out = [];
  const t = stripDates(String(s || '').replace(/(\d)\s*\/-/g, '$1'));
  for (const m of t.matchAll(AMT_RE_G)) {
    const raw = m[1];
    if (requireDecimal && !/[.,]/.test(raw)) continue;
    const v = Number(raw.replace(/,/g, ''));
    if (!isFinite(v)) continue;
    const prefixed = /₹|rs|inr|`/i.test(m[0]);
    out.push({ v, cr: (m[2] || '').toLowerCase() === 'cr', i: m.index, strong: prefixed || /[.,]/.test(raw) });
  }
  return out;
}
export function parseAmount(s) {
  const a = amounts(s);
  const strong = a.find((x) => x.strong);
  if (strong) return strong.v;
  // a bare number that is the whole cell ("620") still counts
  const m = String(s || '').match(/^[\s:\-–]*(\d{1,9})\s*(cr|dr)?\s*$/i);
  return m ? Number(m[1]) : null;
}

// Value for a label: same line after the label, else a header row → value row table, else the next lines.
export function valueAfter(lines, label, kind = 'amount', { look = 2, skip } = {}) {
  const get = kind === 'date' ? parseDate : kind === 'int' ? parseInt0 : parseAmount;
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    const m = L.match(label);
    if (!m || (skip && skip.test(L))) continue;
    const rest = L.slice(m.index + m[0].length);
    const cellEnd = rest.search(/\s{2,}[A-Za-z]/);
    const firstCell = cellEnd > 0 ? rest.slice(0, cellEnd) : rest;
    let v = get(firstCell);
    if (v != null) return v;
    const t = tableValue(lines, i, m.index, kind);
    if (t != null) return t;
    for (let j = 1; j <= look && i + j < lines.length; j++) {
      const nxt = lines[i + j];
      if (/[a-z]{4,}.*[a-z]{4,}/i.test(stripDates(nxt).replace(/(rs|inr|cr|dr)\b/gi, '')) && get(nxt) == null) continue;
      v = get(nxt);
      if (v != null) return v;
    }
  }
  return null;
}
function parseInt0(s) {
  const m = String(s || '').replace(/,/g, '').match(/\b(\d{1,9})\b/);
  return m ? Number(m[1]) : null;
}
// Header row with several labels and the next row with values in the same column order.
export function tableValue(lines, i, labelIdx, kind) {
  const head = lines[i];
  const cells = head.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
  if (cells.length < 2) return null;
  let pos = 0, col = -1;
  for (let c = 0; c < cells.length; c++) {
    const at = head.indexOf(cells[c], pos);
    if (labelIdx >= at && labelIdx < at + cells[c].length + 1) { col = c; break; }
    pos = at + cells[c].length;
  }
  if (col < 0) return null;
  for (const j of [1, 2, -1]) {
    if (i + j < 0 || i + j >= lines.length) continue;
    const vals = lines[i + j].split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (vals.length !== cells.length) continue;
    const cell = vals[col];
    const v = kind === 'date' ? parseDate(cell) : kind === 'int' ? parseInt0(cell) : parseAmount(cell) ?? amounts(cell)[0]?.v ?? null;
    if (v != null) return v;
  }
  return null;
}

export function textOf(lines) {
  return lines.join('\n');
}
export const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// Card number fragments → last 4 digits
export function cardLast4(text) {
  const t = String(text || '');
  const pats = [
    /\b(?:\d{4}|[xX*•]{4})[\s-]?(?:[xX*•\d]{4})[\s-]?(?:[xX*•\d]{4})[\s-]?(\d{4})\b/,
    /\b\d{6}[xX*•]{5,6}(\d{4})\b/,
    /[xX*•]{4,12}\s?(\d{4,5})\b/,
    /card\s*(?:no|number|ending(?:\s*(?:in|with))?)\.?\s*[:\-]?\s*[xX*•\s\d-]*?(\d{4,5})\b/i,
  ];
  for (const p of pats) {
    const m = t.match(p);
    if (m) return m[1].slice(-4);
  }
  return '';
}

// "₹1 Crore", "10 Lakh", "5,00,000"
export function bigAmount(s) {
  const m = String(s || '').match(/(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(crores?|cr\b|lakhs?|lacs?|l\b)?/i);
  if (!m) return null;
  let v = Number(m[1].replace(/,/g, ''));
  if (!isFinite(v)) return null;
  const u = (m[2] || '').toLowerCase();
  if (u.startsWith('cr')) v *= 1e7;
  else if (u.startsWith('l')) v *= 1e5;
  return v;
}
