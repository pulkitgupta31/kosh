// App shell: hash routes, navigation, loading state, demo banner. Boots inside claude.hot when present.
import { html, render, useState, useEffect, useReducer } from './h.js';
import * as store from './store.js';
import { inClaude } from './platform.js';
import { restoreHot, pushSnapshot } from './hot.js';
import { Overlays, Icon, toast, Btn } from './ui.js';
import { handleRedirect } from './mail/oauth.js';
import { checkTexts, textsLine } from './sms-inbox.js';
import { checkDocs, docsLine } from './doc-inbox.js';
import { addAccountsFromTextsOnce } from './ingest.js';
import { Home } from './pages/home.js';
import { Cards, CardPage } from './pages/cards.js';
import { Offers } from './pages/offers.js';
import { Money } from './pages/money.js';
import { BankPage } from './pages/bank.js';
import { Invest } from './pages/invest.js';
import { Epf } from './pages/epf.js';
import { Loans, LoanPage } from './pages/loans.js';
import { Insurance } from './pages/insurance.js';
import { Subs } from './pages/subs.js';
import { Inbox } from './pages/inbox.js';
import { Prefs } from './pages/prefs.js';

const PAGES = { home: Home, cards: Cards, card: CardPage, offers: Offers, money: Money, bank: BankPage, invest: Invest, epf: Epf, loans: Loans, loan: LoanPage, insurance: Insurance, subs: Subs, inbox: Inbox, prefs: Prefs };
const TABS = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'cards', label: 'Cards', icon: 'card', also: ['card'] },
  { id: 'offers', label: 'Offers', icon: 'tag' },
  { id: 'money', label: 'Money', icon: 'wallet', also: ['bank', 'invest', 'epf', 'loans', 'loan', 'insurance', 'subs'] },
  { id: 'inbox', label: 'Inbox', icon: 'inbox' },
];
const SIDE = [
  { id: 'home', label: 'Home', icon: 'home' }, { id: 'cards', label: 'Cards', icon: 'card', also: ['card'] }, { id: 'offers', label: 'Card offers', icon: 'tag' },
  { id: 'money', label: 'Net worth', icon: 'wallet', also: ['bank'] }, { id: 'invest', label: 'Investments', icon: 'trend' }, { id: 'epf', label: 'EPF', icon: 'landmark' },
  { id: 'loans', label: 'Loans', icon: 'building', also: ['loan'] }, { id: 'insurance', label: 'Insurance', icon: 'shield' }, { id: 'subs', label: 'Subscriptions', icon: 'repeat' },
  { id: 'inbox', label: 'Inbox', icon: 'inbox' },
];

export function parseRoute(hash) {
  const h = String(hash || '').replace(/^#/, '');
  const m = h.match(/^(card|loan|bank)-([a-z0-9]+)$/i);
  if (m) return { page: m[1], id: m[2] };
  return { page: PAGES[h] && h !== 'card' && h !== 'loan' && h !== 'bank' ? h : 'home' };
}
const isOn = (item, page) => item.id === page || (item.also || []).includes(page);
const needsReview = () => store.all('docs').filter((d) => d.status === 'review' || d.status === 'locked').length;

function Side({ page }) {
  const n = needsReview();
  return html`<nav class="side" aria-label="Sections">
    <div class="brand">Kosh</div>
    ${SIDE.map((t) => html`<a href=${'#' + t.id} aria-current=${isOn(t, page) ? 'page' : undefined}>
      <${Icon} name=${t.icon} /> <span>${t.label}</span>${t.id === 'inbox' && n > 0 && html`<span class="count">${n}</span>`}</a>`)}
    <span class="sp"></span>
    <a href="#prefs" aria-current=${page === 'prefs' ? 'page' : undefined}><${Icon} name="sliders" /> <span>Settings</span></a>
  </nav>`;
}

function Tabs({ page }) {
  const n = needsReview();
  return html`<nav class="tabs" aria-label="Sections">
    ${TABS.map((t) => html`<a href=${'#' + t.id} aria-current=${isOn(t, page) ? 'page' : undefined}>
      <${Icon} name=${t.icon} size=${22} />${t.id === 'inbox' && n > 0 && html`<span class="dot" aria-label=${`${n} to check`}></span>`}<span>${t.label}</span></a>`)}
  </nav>`;
}

function DemoBanner() {
  return html`<div class="banner" role="status"><${Icon} name="eye" /><span>Sample data. None of this is yours.</span>
    <${Btn} small onClick=${() => { store.exitDemo(); location.hash = '#home'; }}>Exit sample</${Btn}></div>`;
}

function Loading() {
  return html`<div class="boot" style="min-height:60vh"><p>Kosh</p><p class="muted">Opening your money…</p></div>`;
}

function App() {
  const [, force] = useReducer((x) => x + 1, 0);
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => store.subscribe(force), []);
  useEffect(() => {
    const f = () => {
      setRoute(parseRoute(location.hash));
      pushSnapshot();
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  const Page = PAGES[route.page] || Home;
  const s = store.status;
  return html`<div class="app">
    <${Side} page=${route.page} />
    <main class="main" id="main">
      ${store.isDemo() && html`<${DemoBanner} />`}
      ${s.note && html`<div class="note warn" role="status"><${Icon} name="info" /><p>${s.note}</p></div>`}
      ${s.error && html`<div class="note bad" role="alert"><${Icon} name="alert" /><p>${s.error}</p></div>`}
      ${s.ready ? html`<${Page} id=${route.id} key=${route.page + (route.id || '')} />` : html`<${Loading} />`}
    </main>
    <${Tabs} page=${route.page} />
    <${Overlays} />
  </div>`;
}

// Bank texts and shared PDFs (such as the EPF passbook) waiting on your bridge (self-hosted only): collected
// quietly when Kosh opens and whenever you switch back to it, with a toast when something is new.
function autoTexts() {
  if (inClaude) return;
  checkTexts({ auto: true }).then((r) => { const line = textsLine(r); if (line) toast(line, 'good', 5000); }).catch(() => {});
  checkDocs({ auto: true }).then((r) => {
    const line = docsLine(r);
    if (line) toast(line, r.applied ? 'good' : 'info', 6000);
    if (r?.docs.some((d) => d.status === 'applied' && d.kind === 'epf') && location.hash !== '#epf') location.hash = '#epf';
  }).catch(() => {});
}

async function start(hotData) {
  restoreHot(hotData || {});
  let oauth = null;
  if (!inClaude) {
    try { oauth = await handleRedirect(); } catch (e) { oauth = { error: e.message }; }
  }
  render(html`<${App} />`, document.getElementById('app'));
  pushSnapshot();
  store.init().then(() => {
    // Bank accounts named in texts saved before Kosh listed every account (once; quietly if none).
    try {
      const n = addAccountsFromTextsOnce().length;
      if (n) toast(`Added ${n} bank account${n === 1 ? '' : 's'} from your bank texts. See Money.`, 'good', 5000);
    } catch { /* a bad record never stops the app from opening */ }
    autoTexts();
  });
  if (!inClaude) {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoTexts(); });
    window.addEventListener('focus', autoTexts);
  }
  if (oauth?.error) setTimeout(() => toast(oauth.error, 'bad', 5000), 300);
  if (oauth?.account) setTimeout(() => toast(`Connected ${oauth.account.email}`, 'good'), 300);
  if (!inClaude && 'serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
