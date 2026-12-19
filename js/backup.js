// Backup file: plain JSON, or locked with a passphrase (PBKDF2-SHA256 → AES-GCM 256).
import { exportAll } from './store.js';
import { bytesToB64, b64ToBytes, today } from './util.js';

const ITER = 310000;
const te = new TextEncoder(), td = new TextDecoder();

async function keyFrom(pass, salt) {
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function makeBackup(passphrase = '') {
  const json = JSON.stringify(exportAll());
  const filename = `kosh-backup-${today()}.json`;
  if (!passphrase) return { filename, data: json };
  if (!crypto?.subtle) throw new Error('This browser cannot encrypt files');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(passphrase, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(json)));
  const out = { app: 'kosh', enc: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: ITER, salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(ct) };
  return { filename, data: JSON.stringify(out) };
}

export const isLocked = (obj) => !!(obj && obj.app === 'kosh' && obj.enc === 'AES-GCM');

export async function readBackup(text, passphrase = '') {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('This file is not a Kosh backup'); }
  if (!isLocked(obj)) return obj;
  if (!passphrase) throw Object.assign(new Error('This backup is locked with a passphrase'), { code: 'locked' });
  const key = await keyFrom(passphrase, b64ToBytes(obj.salt));
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(obj.iv) }, key, b64ToBytes(obj.data));
    return JSON.parse(td.decode(pt));
  } catch {
    throw Object.assign(new Error('Wrong passphrase'), { code: 'wrong' });
  }
}
