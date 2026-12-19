// PDF → text lines, trying candidate passwords without reloading the file each time.
let libP = null;
async function lib() {
  if (!libP) {
    libP = import('../../vendor/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdf.worker.min.mjs', import.meta.url).href;
      return m;
    });
  }
  return libP;
}
// For Node tests: inject a pdf.js module.
export function setPdfLib(m) {
  libP = Promise.resolve(m);
}

// Returns {doc, password} or throws {code:'password'|'broken'}.
export async function openPdf(bytes, passwords = []) {
  const pdfjs = await lib();
  const data = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes);
  const list = [...new Set(passwords.filter((p) => p != null && p !== ''))];
  let i = 0, tried = 0;
  const task = pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  task.onPassword = (update) => {
    if (i < list.length) { tried++; update(list[i++]); }
    else update(new Error('NEED_PASSWORD'));
  };
  try {
    const doc = await task.promise;
    return { doc, password: tried ? list[i - 1] : null, tried };
  } catch (e) {
    try { await task.destroy(); } catch {}
    if (e && (e.name === 'PasswordException' || /password/i.test(e.message || ''))) {
      throw { code: 'password', tried, message: tried ? `None of ${tried} password guesses worked` : 'This PDF is password protected' };
    }
    throw { code: 'broken', message: 'Could not open this PDF: ' + ((e && e.message) || 'unknown error') };
  }
}

// Rebuild visual lines: group items by baseline, order by x, mark wide gaps with two spaces.
// → lines of text, top to bottom; with cells: true, {lines, cells}, where cells[i] holds line i's pieces and
// where each starts across the page (a bank statement's columns).
export async function pdfLines(doc, { maxPages = 40, cells: withCells = false } = {}) {
  const lines = [], cells = [];
  const n = Math.min(doc.numPages, maxPages);
  for (let p = 1; p <= n; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      const h = Math.abs(it.transform[3]) || it.height || 8;
      let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2, h * 0.35));
      if (!row) rows.push((row = { y, h, items: [] }));
      row.items.push({ x, w: it.width || it.str.length * h * 0.5, s: it.str, h });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      let s = '', end = null;
      for (const it of r.items) {
        if (end != null) {
          const gap = it.x - end;
          if (gap > it.h * 1.2) s += '  ';
          else if (gap > it.h * 0.15 && !s.endsWith(' ') && !it.s.startsWith(' ')) s += ' ';
        }
        s += it.s;
        end = it.x + it.w;
      }
      const t = s.replace(/[ \t]+$/g, '');
      if (t.trim()) { lines.push(t); cells.push(r.items.map((it) => ({ x: Math.round(it.x), s: it.s }))); }
    }
    page.cleanup?.();
  }
  return withCells ? { lines, cells } : lines;
}

export async function readPdf(bytes, passwords = [], opts) {
  const { doc, password, tried } = await openPdf(bytes, passwords);
  try {
    const { lines, cells } = await pdfLines(doc, { ...opts, cells: true });
    return { lines, cells, text: lines.join('\n'), pages: doc.numPages, password, tried };
  } finally {
    try { await doc.destroy(); } catch {}
  }
}
