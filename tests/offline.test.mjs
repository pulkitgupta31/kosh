// Every file the app loads must be in the service worker's offline list, or an installed copy breaks offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const listed = new Set([...sw.matchAll(/^\s*'([^']+)',$/gm)].map((m) => m[1]));
const walk = (dir) => readdirSync(new URL(dir, root)).flatMap((n) => {
  const p = `${dir}/${n}`;
  return statSync(new URL(p, root)).isDirectory() ? walk(p) : [p];
});

test('sw.js lists every app file', () => {
  const app = [...walk('js'), ...walk('css'), ...walk('icons'), ...walk('vendor').filter((p) => p.endsWith('.mjs')), 'index.html', 'manifest.webmanifest'];
  const missing = app.filter((p) => !listed.has(p));
  assert.deepEqual(missing, [], 'add these to FILES in sw.js and bump VERSION');
});

test('sw.js lists no file that is not there', () => {
  const gone = [...listed].filter((p) => p !== './' && !(() => { try { return statSync(new URL(p, root)).isFile(); } catch { return false; } })());
  assert.deepEqual(gone, []);
});
