// Consolidated Account Statements: CAMS / KFintech (mutual funds) and NSDL / CDSL (demat).
import { allDates, norm } from './text.js';

const num = (s) => (s == null ? null : Number(String(s).replace(/,/g, '')));
const N = '([\\d,]+\\.\\d+|[\\d,]+)';

export function parseCAS(lines) {
  const text = lines.join('\n');
  const head = lines.slice(0, 20).join('\n');
  const src = /nsdl/i.test(head) && !/cams|kfin/i.test(head) ? 'NSDL'
    : /cdsl/i.test(head) && !/cams|kfin/i.test(head) ? 'CDSL'
    : /kfin|karvy/i.test(head) && !/cams/i.test(head) ? 'KFintech' : 'CAMS';
  const holdings = src === 'NSDL' || src === 'CDSL' ? demat(lines) : mfFolios(lines);
  // period end / as-of
  let asOf = null;
  const range = text.match(/(\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{4}|\d{2}[\/-]\d{2}[\/-]\d{4})\s*(?:to|-)\s*(\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{4}|\d{2}[\/-]\d{2}[\/-]\d{4})/i);
  if (range) asOf = allDates(range[2])[0]?.d || null;
  const per = asOf ? null : text.match(/(?:period|statement)\s*(?:from)?[^\n]{0,40}?to\s*([0-9]{1,2}[-\s][A-Za-z]{3}[-\s][0-9]{4}|[0-9]{2}[\/-][0-9]{2}[\/-][0-9]{4})/i);
  if (per) asOf = allDates(per[1])[0]?.d || null;
  if (!asOf) asOf = holdings.map((h) => h.navDate).filter(Boolean).sort().pop() || null;
  const pan = (text.match(/\b([A-Z]{5}\d{4}[A-Z])\b/) || [])[1] || null;
  const totalValue = holdings.reduce((a, h) => a + (h.value || 0), 0);
  const totalCost = holdings.reduce((a, h) => a + (h.cost || 0), 0);
  const consolidated = /consolidated\s*account\s*statement|\bCAS\b/i.test(text);
  return { kind: 'cas', source: src, consolidated, asOf, pan, holdings, totalValue, totalCost, confidence: holdings.length ? 0.9 : 0 };
}

function mfFolios(lines) {
  const out = [];
  let folio = null, amc = null, scheme = null;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const f = ln.match(/folio\s*(?:no|number)?\.?\s*:?\s*([0-9A-Z\/ ]{4,24}?)(?=\s{2,}|\s*(?:pan|kyc|$))/i);
    if (f) folio = f[1].replace(/\s+/g, '').trim();
    if (/mutual\s*fund\s*$/i.test(ln.trim()) && ln.trim().length < 60) amc = norm(ln);
    const isin = ln.match(/ISIN\s*:?\s*(IN[FE][A-Z0-9]{9})/i);
    if (isin) {
      let name = ln.slice(0, ln.search(/-?\s*ISIN/i));
      name = norm(name.replace(/^[A-Z0-9]{2,12}-/, '').replace(/[-\s]+$/, ''));
      scheme = { name, isin: isin[1].toUpperCase() };
    }
    if (/closing\s*unit\s*balance/i.test(ln)) {
      const win = norm(ln + ' ' + (lines[i + 1] || '') + ' ' + (lines[i + 2] || ''));
      const units = num((win.match(new RegExp('closing\\s*unit\\s*balance:?\\s*' + N, 'i')) || [])[1]);
      const navm = win.match(new RegExp('NAV\\s*on\\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4}):?\\s*(?:INR|Rs\\.?|₹)?\\s*' + N, 'i'));
      const cost = num((win.match(new RegExp('cost\\s*value:?\\s*(?:INR|Rs\\.?|₹)?\\s*' + N, 'i')) || [])[1]);
      const mv = num((win.match(new RegExp('market\\s*value\\s*on\\s*[0-9A-Za-z-]+:?\\s*(?:INR|Rs\\.?|₹)?\\s*' + N, 'i')) || [])[1]);
      if (scheme && units != null) {
        const nav = navm ? num(navm[2]) : null;
        out.push({
          kind: 'mf', name: scheme.name || 'Mutual fund', isin: scheme.isin, folio, amc, units,
          nav, navDate: navm ? allDates(navm[1])[0]?.d : null,
          value: mv ?? (nav != null ? units * nav : null), cost,
        });
      }
    }
  }
  return out.filter((h) => h.units > 0.0001);
}

// Demat CAS: rows with an ISIN followed by quantity, price, value (value ≈ qty × price).
function demat(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const m = ln.match(/\b(IN[EF][A-Z0-9]{9})\b/);
    if (!m) continue;
    const after = ln.slice(m.index + 12);
    const nums = [...after.matchAll(/(?<![A-Za-z])(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+\.\d+|\d+)(?![A-Za-z])/g)].map((x) => ({ v: num(x[1]), i: x.index }));
    if (nums.length < 3) continue;
    let pick = null;
    for (let a = nums.length - 3; a >= 0 && !pick; a--) {
      const [q, p, v] = [nums[a].v, nums[a + 1].v, nums[a + 2].v];
      if (q > 0 && p > 0 && v > 0 && Math.abs(q * p - v) / v < 0.02) pick = { q, p, v, at: nums[a].i };
    }
    if (!pick) continue;
    let name = norm(after.slice(0, pick.at).replace(/[^A-Za-z0-9&.,()\- ]/g, ' '));
    if (!name || name.length < 3) name = norm((lines[i - 1] || '').slice(0, 60)) || m[1];
    const isin = m[1];
    const kind = isin.startsWith('INF') ? 'mf' : /\bSGB\b|sovereign gold/i.test(name) ? 'gold' : /ncd|bond|debenture|\bbd\b/i.test(name) ? 'bond' : 'stock';
    out.push({ kind, name: name.slice(0, 70), isin, units: pick.q, nav: pick.p, value: pick.v, cost: null });
  }
  // de-duplicate repeated summary rows
  const seen = new Map();
  for (const h of out) if (!seen.has(h.isin) || seen.get(h.isin).value < h.value) seen.set(h.isin, h);
  return [...seen.values()];
}
