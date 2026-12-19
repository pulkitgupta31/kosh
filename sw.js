// Offline support for the self-hosted version: the app's own files are kept on the device, so Kosh opens
// without a connection. Mail, sign-in and price lookups always go to the network and are never cached.
// Bump VERSION whenever any file changes.
const VERSION = 'kosh-v12';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
  'icons/maskable.svg',
  'js/agenda.js',
  'js/backup.js',
  'js/data/catalog.js',
  'js/data/categories.js',
  'js/data/demo.js',
  'js/doc-inbox.js',
  'js/fin.js',
  'js/forms.js',
  'js/h.js',
  'js/hot.js',
  'js/icons.js',
  'js/ics.js',
  'js/importer.js',
  'js/ingest.js',
  'js/insights.js',
  'js/mail/gmail-api.js',
  'js/mail/gmail-mcp.js',
  'js/mail/imap-bridge.js',
  'js/mail/msg.js',
  'js/mail/oauth.js',
  'js/mail/outlook-api.js',
  'js/mail/queries.js',
  'js/mail/sync.js',
  'js/main.js',
  'js/nav.js',
  'js/pages/cards.js',
  'js/pages/common.js',
  'js/pages/epf.js',
  'js/pages/home.js',
  'js/pages/inbox.js',
  'js/pages/insurance.js',
  'js/pages/invest.js',
  'js/pages/loans.js',
  'js/pages/money.js',
  'js/pages/bank.js',
  'js/pages/offers.js',
  'js/pages/prefs.js',
  'js/pages/subs.js',
  'js/parse/ai.js',
  'js/parse/bankstmt.js',
  'js/parse/cas.js',
  'js/parse/cc.js',
  'js/parse/detect.js',
  'js/parse/epf.js',
  'js/parse/index.js',
  'js/parse/misc.js',
  'js/parse/passwords.js',
  'js/parse/pdf.js',
  'js/parse/sms.js',
  'js/parse/text.js',
  'js/platform.js',
  'js/store.js',
  'js/sms-inbox.js',
  'js/ui.js',
  'js/util.js',
  'vendor/hooks.mjs',
  'vendor/htm.mjs',
  'vendor/pdf.min.mjs',
  'vendor/pdf.worker.min.mjs',
  'vendor/preact.mjs',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !fonts) return; // APIs: straight to the network
  if (url.pathname.includes('/api/')) return; // the mail bridge, when Kosh is served from the same place
  // Stale-while-revalidate: answer from the cache at once, refresh it in the background.
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(req, { ignoreSearch: url.origin === location.origin });
    const net = fetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
      return res;
    }).catch(() => hit || (req.mode === 'navigate' ? c.match('index.html') : Response.error()));
    return hit || net;
  }));
});
