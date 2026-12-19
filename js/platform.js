// Where is Kosh running? Inside a Claude artifact viewer (capabilities via window.claude.use)
// or self-hosted (plain browser: IndexedDB, OAuth, normal downloads).

export const inClaude =
  typeof window !== 'undefined' && !!window.claude && typeof window.claude.use === 'function';
export const selfHosted = !inClaude;

const memo = {};
// Resolve a capability namespace, or null. Never throws.
export function use(name) {
  if (!inClaude) return Promise.resolve(null);
  if (!memo[name]) {
    memo[name] = Promise.resolve()
      .then(() => window.claude.use(name))
      .catch(() => null);
  }
  return memo[name];
}

// Offer a generated file to the viewer.
export async function saveFile(filename, data, mime = 'application/octet-stream') {
  if (inClaude) {
    const dl = await use('downloads');
    if (!dl) throw { code: 'unavailable', message: 'Downloads are not available here' };
    return dl.save({ filename, data });
  }
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { status: 'saved' };
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// Small local key-value store for things that never leave this device (PDF unlock hints, OAuth tokens).
const mem = new Map();
export const local = {
  get(k, fallback = null) {
    try {
      const v = localStorage.getItem('kosh:' + k);
      if (v != null) return JSON.parse(v);
    } catch {}
    return mem.has(k) ? mem.get(k) : fallback;
  },
  set(k, v) {
    mem.set(k, v);
    try {
      localStorage.setItem('kosh:' + k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
  del(k) {
    mem.delete(k);
    try { localStorage.removeItem('kosh:' + k); } catch {}
  },
  ok() {
    try {
      localStorage.setItem('kosh:t', '1');
      localStorage.removeItem('kosh:t');
      return true;
    } catch {
      return false;
    }
  },
};
