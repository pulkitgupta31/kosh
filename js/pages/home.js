// Home: net worth band, what is due next, alerts, card spending, and a tile for every section.
import { html, useState } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Btn, Icon, Columns, Bars, FilePick, toast } from '../ui.js';
import { netWorth, alerts, spendByMonth, spendByCat, openCards, cardInfo, subsMonthly, activeSubs, epfTotal, holdingValue, policyNext, isInvestment } from '../insights.js';
import { agenda } from '../agenda.js';
import { demoData } from '../data/demo.js';
import { importFile } from '../importer.js';
import { openCardForm } from '../forms.js';
import { inr, fmtDate, fmtMonth, relDays, today, addDays, sum } from '../util.js';
import { TXN_CATS } from '../data/categories.js';
import { CalendarButton, STATE_TONE } from './common.js';
import { inClaude } from '../platform.js';

const hasData = () => ['cards', 'holdings', 'loans', 'policies', 'subs', 'epf', 'spends'].some((c) => store.all(c).length);

export function Home() {
  if (!hasData()) return html`<${Welcome} />`;
  const t = today();
  const nw = netWorth(t);
  const due = agenda({ days: 30, back: 30, t });
  const week = due.filter((x) => x.days >= 0 && x.days <= 7 && x.amount);
  const al = alerts(t);
  const months = spendByMonth(6, t);
  const cats = spendByCat(addDays(t, -90), t).slice(0, 6);
  const cards = openCards();
  const dueCards = sum(cards, (c) => cardInfo(c, t).due);
  const inv = store.all('holdings').filter(isInvestment);
  const invValue = sum(inv, (h) => holdingValue(h, t));
  const epf = epfTotal();
  const loans = nw.loans;
  const pols = store.all('policies');
  const nextPol = pols.map((p) => policyNext(p, t)).filter((d) => d && d >= t).sort()[0];
  const name = store.settings().name;
  return html`
    <section class="hero" aria-label="Net worth">
      <a class="icon-btn" href="#prefs" aria-label="Settings"><${Icon} name="sliders" /></a>
      <div class="hl">${name ? `${name}'s net worth` : 'Net worth'}</div>
      <div class="hv">${inr(nw.total, { compact: Math.abs(nw.total) >= 1e7 })}</div>
      <div class="hs"><span>You own <b>${inr(nw.assets, { compact: true })}</b></span><span>You owe <b>${inr(nw.owed, { compact: true })}</b></span></div>
      <div class="hn"><${Icon} name="calendar" size=${18} />
        ${week.length ? html`<span>${week.length} payment${week.length > 1 ? 's' : ''} in the next 7 days, ${inr(sum(week, (x) => x.amount))} in all</span>` : html`<span>Nothing due in the next 7 days</span>`}
      </div>
    </section>

    ${al.length > 0 && html`<${Section} title="Needs a look">
      <${List}>${al.slice(0, 5).map((a) => html`<${Row} icon=${a.icon} iconTone=${a.tone === 'info' ? 'teal' : a.tone === 'serious' ? 'warn' : a.tone} title=${a.text} href=${a.href} />`)}</${List}>
    </${Section}>`}

    <${Section} title="Coming up" sub="Next 30 days" action=${html`<${CalendarButton} />`}>
      ${due.length ? html`<${List}>${due.slice(0, 7).map((x) => html`<${Row} key=${x.key} icon=${x.icon} iconTone=${x.state === 'overdue' ? 'bad' : x.state === 'soon' || x.state === 'today' ? 'warn' : 'teal'}
          title=${x.title} sub=${`${fmtDate(x.date)} · ${relDays(x.date, t)}${x.estimate ? ' · usual due day' : ''}`}
          right=${x.amount != null ? inr(x.amount, { dec: x.amount % 1 !== 0 }) : '—'} tone=${STATE_TONE[x.state]} href=${x.href} />`)}</${List}>`
        : html`<p class="muted">Nothing due in the next 30 days.</p>`}
    </${Section}>

    ${months.some((m) => m.value > 0) && html`<${Section} title="Spending" sub=${store.all('spends').length ? 'From card statements and bank texts' : 'From your card statements'}>
      <div class="panel">
        <${Columns} colLabel="Spent" points=${months.map((m, i) => ({ label: fmtMonth(m.month + '-01').split(' ')[0], key: m.month, value: m.value, muted: i === months.length - 1, tip: i === months.length - 1 ? 'This month so far' : '' }))} />
        ${cats.length > 0 && html`<div class="hr"></div><h3 style="margin-bottom:10px">Where it went, last 90 days</h3>
          <${Bars} colLabel="Spent" rows=${cats.map((c) => ({ label: TXN_CATS[c.cat] || c.cat, key: c.cat, value: c.value }))} />`}
      </div>
    </${Section}>`}

    <${Section} title="Everything">
      <div class="tiles">
        <${Tile} href="#cards" icon="card" label="Cards" value=${inr(dueCards)} sub=${`${cards.length} card${cards.length === 1 ? '' : 's'} · due now`} />
        <${Tile} href="#invest" icon="trend" label="Investments" value=${inr(invValue, { compact: true })} sub=${`${inv.length} holding${inv.length === 1 ? '' : 's'}`} />
        <${Tile} href="#epf" icon="landmark" label="EPF" value=${inr(epf.value, { compact: true })} sub=${epf.count ? 'Provident fund' : 'Not added yet'} />
        <${Tile} href="#loans" icon="building" label="Loans" value=${inr(nw.loanOut, { compact: true })} sub=${loans.length ? `${inr(sum(loans, (x) => x.s.emi))} EMI a month` : 'No loans'} />
        <${Tile} href="#insurance" icon="shield" label="Insurance" value=${`${pols.length} polic${pols.length === 1 ? 'y' : 'ies'}`} sub=${nextPol ? `Next renewal ${fmtDate(nextPol)}` : pols.length ? 'No renewal date set' : 'Add your policies'} />
        <${Tile} href="#subs" icon="repeat" label="Subscriptions" value=${inr(subsMonthly())} sub=${`${activeSubs().length} active · a month`} />
      </div>
    </${Section}>`;
}

function Tile({ href, icon, label, value, sub }) {
  return html`<a class="tile" href=${href}><span class="tl"><${Icon} name=${icon} size=${18} />${label}</span><span class="tv">${value}</span><span class="ts">${sub}</span></a>`;
}

function Welcome() {
  const [busy, setBusy] = useState(false);
  const onFiles = async (files) => {
    setBusy(true);
    let saved = 0, review = 0;
    for (const f of files) {
      try {
        const { doc } = await importFile(f);
        if (doc.status === 'applied') saved++; else review++;
      } catch (e) {
        review++;
      }
    }
    setBusy(false);
    toast(saved ? `Saved ${saved} document${saved > 1 ? 's' : ''}${review ? `, ${review} to check in Inbox` : ''}` : 'Check your documents in Inbox', saved ? 'good' : 'info', 5000);
    if (review) location.hash = '#inbox';
  };
  return html`
    <div class="top-acts"><a class="icon-btn" href="#prefs" aria-label="Settings"><${Icon} name="sliders" /></a></div>
    <section class="hero" aria-label="Welcome">
      <div class="hl">Kosh</div>
      <div class="hv" style="font-size:clamp(40px,10vw,64px)">All your money, one page.</div>
      <div class="hs"><span>Cards, bills, loans, insurance, investments, EPF and subscriptions, read from your statements.</span></div>
    </section>
    <${Section} title="Get started">
      <ol class="steps panel">
        <li><div><b>Bring in your statements.</b> ${inClaude ? 'Kosh searches your Gmail for card statements, policies, receipts and offers.' : 'Connect your Gmail or Outlook accounts, or upload PDFs.'}
          <div class="dl"><a class="btn primary" href="#inbox">${inClaude ? 'Connect Gmail' : 'Connect e-mail'}</a>
          <${FilePick} onFiles=${onFiles} icon="upload">${busy ? 'Reading…' : 'Upload PDFs'}</${FilePick}></div></div></li>
        <li><div><b>Help Kosh open locked PDFs.</b> Banks lock statements with your name, date of birth or PAN. Add them once in Settings; they stay on this device.
          <div class="dl"><a class="btn" href="#prefs">Add unlock details</a></div></div></li>
        <li><div><b>Fill the gaps.</b> Add a card, loan, policy or investment by hand any time.
          <div class="dl"><${Btn} icon="plus" onClick=${() => openCardForm()}>Add a card</${Btn}><a class="btn ghost" href="#money">See all sections</a></div></div></li>
      </ol>
    </${Section}>
    <${Section} title="Just looking?">
      <div class="panel">
        <p>Open Kosh with a made-up person's cards, loans and investments to see how it works. Nothing is saved.</p>
        <${Btn} icon="eye" kind="primary" onClick=${() => store.enterDemo(demoData())}>Explore with sample data</${Btn}>
      </div>
    </${Section}>`;
}
