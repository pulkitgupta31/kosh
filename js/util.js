// Small helpers shared by every module: ids, dates (local, never UTC), money formatting.

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- dates: stored as 'YYYY-MM-DD' in local time ----------
export function iso(d) {
  if (!(d instanceof Date) || isNaN(d)) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const today = () => iso(new Date());

export function toDate(s) {
  if (!s || typeof s !== 'string') return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}
export function addDays(s, n) {
  const d = toDate(s);
  if (!d) return null;
  d.setDate(d.getDate() + n);
  return iso(d);
}
export function addMonths(s, n) {
  const d = toDate(s);
  if (!d) return null;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return iso(d);
}
// b - a in whole days
export function diffDays(a, b) {
  const x = toDate(a), y = toDate(b);
  if (!x || !y) return null;
  return Math.round((y - x) / 864e5);
}
export function monthsBetween(a, b) {
  const x = toDate(a), y = toDate(b);
  if (!x || !y) return 0;
  return (y.getFullYear() - x.getFullYear()) * 12 + (y.getMonth() - x.getMonth()) - (y.getDate() < x.getDate() ? 1 : 0);
}
// Next date on/after `from` whose day-of-month is `day` (clamped to month length).
export function nextOnDay(day, from = today()) {
  const f = toDate(from);
  if (!f || !day) return null;
  for (let k = 0; k < 3; k++) {
    const y = f.getFullYear(), m = f.getMonth() + k;
    const last = new Date(y, m + 1, 0).getDate();
    const d = new Date(y, m, Math.min(day, last));
    if (d >= f) return iso(d);
  }
  return null;
}
export const CYCLES = { weekly: 0.25, monthly: 1, quarterly: 3, halfyearly: 6, yearly: 12 };
export const CYCLE_LABEL = { weekly: 'week', monthly: 'month', quarterly: 'quarter', halfyearly: '6 months', yearly: 'year' };
// Roll a date forward by its cycle until it is on/after `from`.
export function rollForward(date, cycle = 'monthly', from = today()) {
  if (!date) return null;
  let d = date, guard = 0;
  while (d < from && guard++ < 600) {
    d = cycle === 'weekly' ? addDays(d, 7) : addMonths(d, CYCLES[cycle] || 1);
  }
  return d;
}
export function perMonth(amount, cycle = 'monthly') {
  const m = CYCLES[cycle] || 1;
  return (Number(amount) || 0) / m;
}

export function fmtDate(s, { year = 'auto' } = {}) {
  const d = toDate(s);
  if (!d) return '—';
  const showYear = year === true || (year === 'auto' && d.getFullYear() !== new Date().getFullYear());
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${showYear ? ' ' + d.getFullYear() : ''}`;
}
export function fmtMonth(s) {
  const d = toDate(s);
  return d ? `${MONTHS[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}` : '—';
}
export function fmtMonthYear(s) {
  const d = toDate(s);
  return d ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '—';
}
export function relDays(s, from = today()) {
  const n = diffDays(from, s);
  if (n == null) return '';
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (n > 1) return n < 60 ? `in ${n} days` : `in ${Math.round(n / 30)} months`;
  return -n < 60 ? `${-n} days ago` : `${Math.round(-n / 30)} months ago`;
}
export function ago(ms) {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

// ---------- numbers & money (Indian grouping) ----------
const nf0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function short(v) {
  const s = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}
export function inr(n, { dec = false, compact = false, sign = false } = {}) {
  if (n == null || n === '' || isNaN(n)) return '—';
  n = Number(n);
  const neg = n < 0, a = Math.abs(n);
  let s;
  if (compact && a >= 1e7) s = short(a / 1e7) + ' Cr';
  else if (compact && a >= 1e5) s = short(a / 1e5) + ' L';
  else if (compact && a >= 1e4) s = short(a / 1e3) + 'K';
  else s = (dec ? nf2 : nf0).format(a);
  return (neg ? '−' : sign && a > 0 ? '+' : '') + '₹' + s;
}
export const num = (n, d = 0) =>
  n == null || isNaN(n) ? '—' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: d }).format(n);
export const pct = (n, d = 1) => (n == null || !isFinite(n) ? '—' : `${(+n).toFixed(d).replace(/\.0+$/, '')}%`);
export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const toNum = (v) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[₹,\s]/g, '').replace(/^rs\.?/i, ''));
  return isFinite(n) ? n : null;
};

export function groupBy(arr, f) {
  const m = new Map();
  for (const x of arr) {
    const k = f(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}
export const by = (f, dir = 1) => (a, b) => {
  const x = f(a), y = f(b);
  return (x > y ? 1 : x < y ? -1 : 0) * dir;
};
export const cls = (...a) => a.filter(Boolean).join(' ');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const last4 = (s) => (String(s || '').match(/(\d{4})\D*$/) || [])[1] || '';
export const titleCase = (s) =>
  String(s || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());

export function b64ToBytes(b64) {
  const s = atob(String(b64).replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export function bytesToB64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}
export function errText(e) {
  if (!e) return 'Something went wrong';
  if (typeof e === 'string') return e;
  return e.message || e.code || String(e);
}
