// Subscriptions: what renews when, what it costs a month and a year, and charges in card statements that look like subscriptions.
import { html } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Btn, Stat, Empty, Icon, toast } from '../ui.js';
import { activeSubs, subsMonthly, nextRenewal, recurring } from '../insights.js';
import { cardName } from '../agenda.js';
import { openSubForm } from '../forms.js';
import { inr, fmtDate, relDays, today, by, rollForward, CYCLE_LABEL, diffDays } from '../util.js';
import { PageHead } from './common.js';

const per = (c) => CYCLE_LABEL[c] || 'month';

export function Subs() {
  const t = today();
  const active = activeSubs().map((s) => ({ s, d: nextRenewal(s, t) })).sort(by((x) => x.d || '9999'));
  const stopped = store.all('subs').filter((s) => s.active === false);
  const dismissed = new Set(store.settings().notSubs || []);
  const found = recurring().filter((r) => !dismissed.has(r.name));
  const monthly = subsMonthly();
  const card = (id) => { const c = id && store.get('cards', id); return c ? `${cardName(c)} ••${c.last4 || ''}` : ''; };
  const track = (r) => openSubForm(null, { name: r.name, amount: r.amount, cycle: r.cycle || 'monthly', cardId: r.cardId, nextRenewal: rollForward(r.last, r.cycle || 'monthly', t) });
  const notSub = (r) => {
    store.setSettings({ notSubs: [...dismissed, r.name] });
    toast(`Kosh will not suggest ${r.name} again`, 'info');
  };
  return html`
    <${PageHead} back=${{ href: '#money', label: 'Net worth' }} title="Subscriptions" sub="Streaming, apps, memberships and anything that renews"
      acts=${html`<${Btn} icon="plus" kind="primary" onClick=${() => openSubForm()}>Add</${Btn}>`} />
    ${!active.length && !found.length ? html`<${Empty} icon="repeat" title="No subscriptions yet"
        body="Connect Gmail in Inbox and Kosh finds receipts from Netflix, Spotify, YouTube and others. Charges in your card statements show up here too." />`
      : html`
      ${active.length > 0 && html`<div class="stats">
        <${Stat} label="A month" value=${inr(monthly)} sub=${`${active.length} active`} />
        <${Stat} label="A year" value=${inr(monthly * 12)} />
      </div>`}
      ${active.length > 0 && html`<${Section} title="Active" sub="Next renewal first">
        <${List}>${active.map(({ s, d }) => {
          const n = d ? diffDays(t, d) : null;
          return html`<${Row} key=${s.id} icon="repeat" iconTone=${n != null && n <= 3 ? 'warn' : 'teal'} title=${s.name}
            sub=${[d ? `Renews ${fmtDate(d)}, ${relDays(d, t)}` : 'Renewal date not set', card(s.cardId)].filter(Boolean).join(' · ')}
            right=${inr(s.amount, { dec: s.amount % 1 !== 0 })} rightSub=${`a ${per(s.cycle)}`} onClick=${() => openSubForm(s)} chevron />`;
        })}</${List}>
      </${Section}>`}
      ${found.length > 0 && html`<${Section} title="Found in your card statements" sub="Charges that look like subscriptions you are not tracking">
        <${List}>${found.map((r) => html`<div class="row" key=${r.name}>
          <span class="row-ic ic-claret"><${Icon} name="sparkle" size=${20} /></span>
          <span class="row-main"><span class="row-t">${r.name}</span>
            <span class="row-s">${inr(r.amount, { dec: r.amount % 1 !== 0 })} last on ${fmtDate(r.last)}${r.count > 1 ? ` · ${r.count} charges` : ''}${card(r.cardId) ? ' · ' + card(r.cardId) : ''}</span>
            <span class="btns" style="margin-top:8px"><${Btn} small kind="primary" icon="plus" onClick=${() => track(r)}>Track</${Btn}><${Btn} small onClick=${() => notSub(r)}>Not a subscription</${Btn}></span>
          </span>
        </div>`)}</${List}>
      </${Section}>`}`}
    ${stopped.length > 0 && html`<details class="more"><summary>Cancelled (${stopped.length})</summary>
      <${List}>${stopped.map((s) => html`<${Row} key=${s.id} icon="x" title=${s.name} sub=${`Was ${inr(s.amount)} a ${per(s.cycle)}`} onClick=${() => openSubForm(s)} chevron />`)}</${List}>
    </details>`}
    <p class="muted small" style="margin-top:18px">Cancelling happens in each service's own app or website. Turn off <b>Active</b> here once you have.</p>`;
}
