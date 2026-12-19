// Statement PDF passwords follow a handful of patterns built from name, date of birth, PAN,
// mobile and card digits. We generate the likely ones and let pdf.js try them all.
import { local } from '../platform.js';

export function getProfile() {
  return local.get('unlock', { name: '', dob: '', pan: '', mobile: '', extra: [] });
}
export function setProfile(p) {
  return local.set('unlock', p);
}
// Remember which password opened a sender's PDFs, so it is tried first next time.
export function remember(key, password) {
  if (!key || !password) return;
  const m = local.get('pwHits', {});
  m[key] = password;
  local.set('pwHits', m);
}
const hitFor = (key) => (key ? local.get('pwHits', {})[key] : null);

const cases = (s) => [s.toUpperCase(), s.toLowerCase(), s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()];

export function candidates({ profile = getProfile(), last4s = [], key = '', typed = [] } = {}) {
  const out = [];
  const add = (x) => { if (x && !out.includes(x)) out.push(x); };
  typed.forEach(add);
  add(hitFor(key));
  (profile.extra || []).forEach(add);

  const name = String(profile.name || '').replace(/[^A-Za-z ]/g, ' ').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  const first = parts[0] || '';
  const compact = parts.join('');
  const n4 = (first.length >= 4 ? first : compact).slice(0, 4);
  const lastName = parts.length > 1 ? parts[parts.length - 1] : '';

  let dd = '', mm = '', yyyy = '', yy = '';
  const dm = String(profile.dob || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (dm) { yyyy = dm[1]; mm = dm[2]; dd = dm[3]; yy = yyyy.slice(2); }
  const ddmm = dd + mm, ddmmyyyy = dd + mm + yyyy, ddmmyy = dd + mm + yy;
  const pan = String(profile.pan || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const mob = String(profile.mobile || '').replace(/\D/g, '').slice(-10);
  const l4s = [...new Set(last4s.filter((x) => /^\d{4}$/.test(String(x))))];

  if (n4 && dm) for (const n of cases(n4)) { add(n + ddmm); add(n + ddmmyyyy); add(n + ddmmyy); }
  if (n4) for (const l of l4s) for (const n of cases(n4)) add(n + l);
  if (dm) { add(ddmmyyyy); add(ddmmyy); add(ddmm); add(yyyy + mm + dd); }
  if (dm) for (const l of l4s) { add(ddmmyyyy + l); add(ddmm + l); add(ddmmyy + l); add(l + ddmm); }
  if (pan) { add(pan); add(pan.toLowerCase()); }
  if (pan && dm) { add(pan + ddmmyyyy); add(pan.toLowerCase() + ddmmyyyy); add(pan.slice(0, 5) + ddmm); }
  if (mob) { add(mob); add(mob.slice(-4)); add(mob.slice(-5)); add(mob.slice(-6)); }
  if (mob && dm) { add(mob.slice(-5) + ddmmyy); add(mob.slice(-4) + ddmm); add(ddmm + mob.slice(-4)); }
  if (first && dm) for (const n of cases(first)) { add(n + ddmm); add(n + yyyy); }
  if (n4 && yyyy) for (const n of cases(n4)) add(n + yyyy);
  if (lastName && dm) for (const n of cases(lastName.slice(0, 4))) add(n + ddmm);
  if (compact && dm) add(compact.toUpperCase().slice(0, 4) + mm + dd);
  return out;
}
