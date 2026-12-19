// Money: net worth split into what you own and owe, monthly commitments, and the way into every section.
import { html } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Stat, SegBar, Bars, Btn } from '../ui.js';
import { netWorth, subsMonthly, activeSubs, epfTotal, openCards, cardInfo, isInvestment, holdingValue } from '../insights.js';
import { loanName, cardName } from '../agenda.js';
import { inr, today, sum, perMonth, fmtDate, by } from '../util.js';
import { openBankForm } from '../forms.js';
import { accountTxns } from '../ingest.js';
import { PageHead } from './common.js';

export function Money() {
  const t = today();
  const nw = netWorth(t);
  const emis = sum(nw.loans, (x) => x.s.emi);
  const premiums = sum(store.all('policies').filter((p) => p.frequency !== 'single'), (p) => perMonth(p.premium, p.frequency));
  const subs = subsMonthly();
  const commit = [
    { label: 'Loan EMIs', value: emis, key: 'emi' },
    { label: 'Insurance premiums', value: premiums, key: 'ins', tip: 'Yearly premiums spread over 12 months' },
    { label: 'Subscriptions', value: subs, key: 'subs' },
  ].filter((x) => x.value > 0);
  const cards = openCards().map((c) => ({ c, i: cardInfo(c, t) })).filter((x) => x.i.due > 0);
  const epf = epfTotal();
  const count = (col) => store.all(col).length;
  const inv = store.all('holdings').filter(isInvestment);
  const banks = store.all('holdings').filter((h) => h.kind === 'bank').sort(by((h) => Number(h.value) || 0, -1));
  const FROM = { text: 'bank text', statement: 'statement', manual: 'typed in' };
  const known = (h) => h.value != null && h.value !== '' && !isNaN(h.value);
  const unknown = banks.filter((h) => !known(h)).length;
  const bankSub = [inr(sum(banks, (h) => Number(h.value) || 0)), unknown && `${unknown} balance${unknown === 1 ? '' : 's'} not known yet`].filter(Boolean).join(' · ');
  return html`
    <${PageHead} title="Net worth" sub="Everything you own, minus everything you owe" />
    <div class="stats">
      <${Stat} label="Net worth" value=${inr(nw.total)} />
      <${Stat} label="You own" value=${inr(nw.assets)} />
      <${Stat} label="You owe" value=${inr(nw.owed)} tone=${nw.owed > 0 ? 'bad' : undefined} />
    </div>

    ${nw.assets > 0 && html`<${Section} title="What you own">
      <div class="panel"><${SegBar} parts=${nw.groups.map((g) => ({ label: g.label, value: g.value, color: g.color, ink: g.ink }))} /></div>
    </${Section}>`}

    ${(nw.loans.length > 0 || cards.length > 0) && html`<${Section} title="What you owe">
      <${List}>
        ${nw.loans.map(({ loan, s }) => html`<${Row} key=${loan.id} icon="building" title=${loanName(loan)} sub=${`${inr(s.emi)} EMI · ${s.remaining} months left`} right=${inr(s.outstanding)} href=${'#loan-' + loan.id} />`)}
        ${cards.map(({ c, i }) => html`<${Row} key=${c.id} icon="card" title=${`${cardName(c)} bill`} sub="Unpaid card bill" right=${inr(i.due)} href=${'#card-' + c.id} />`)}
      </${List}>
    </${Section}>`}

    ${commit.length > 0 && html`<${Section} title="Every month" sub=${`${inr(sum(commit, (x) => x.value))} goes out before you spend anything`}>
      <div class="panel"><${Bars} colLabel="A month" rows=${commit} /></div>
    </${Section}>`}

    <${Section} title="Bank accounts" sub=${banks.length ? bankSub : 'Savings and current accounts, kept apart from investments'}
      action=${html`<${Btn} small icon="plus" onClick=${() => openBankForm()}>Add</${Btn}>`}>
      ${banks.length > 0 ? html`<${List}>${banks.map((h) => {
        const n = accountTxns(h.id).length;
        return html`<${Row} key=${h.id} icon="landmark" title=${h.name}
          sub=${[known(h) ? [h.asOf && `As of ${fmtDate(h.asOf)}`, FROM[h.balFrom] && `from a ${FROM[h.balFrom]}`.replace('from a typed in', 'typed in')].filter(Boolean).join(', ') : 'Balance not known yet',
            n ? `${n} transaction${n === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')}
          right=${known(h) ? inr(h.value, { dec: true }) : '—'} href=${'#bank-' + h.id} />`;
      })}</${List}>`
        : html`<p class="muted">Accounts appear here from your bank's texts, or add one yourself.</p>`}
    </${Section}>

    <${Section} title="Sections">
      <${List}>
        <${Row} icon="trend" title="Investments" sub=${`${inv.length} holding${inv.length === 1 ? '' : 's'}`} right=${inr(sum(inv, (h) => holdingValue(h, t)), { compact: true })} href="#invest" />
        <${Row} icon="landmark" title="EPF" sub=${epf.count ? `${epf.count} account${epf.count > 1 ? 's' : ''}` : 'Provident fund'} right=${inr(epf.value, { compact: true })} href="#epf" />
        <${Row} icon="building" title="Loans" sub=${`${nw.loans.length} active`} right=${inr(nw.loanOut, { compact: true })} href="#loans" />
        <${Row} icon="shield" title="Insurance" sub=${`${count('policies')} policies`} right=${premiums ? `${inr(premiums * 12, { compact: true })}/yr` : ''} href="#insurance" />
        <${Row} icon="repeat" title="Subscriptions" sub=${`${activeSubs().length} active`} right=${`${inr(subs)}/mo`} href="#subs" />
        <${Row} icon="card" title="Cards" sub=${`${openCards().length} cards`} right=${inr(nw.cardDue)} href="#cards" />
      </${List}>
    </${Section}>`;
}
