// Cards: every card with its bill and how much of the limit is used; one card in detail.
import { html, useState } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Badge, Btn, Icon, Empty, Stat, Meter, utilTone, CardArt, Columns, Bars, Chips, toast } from '../ui.js';
import { openCards, cardInfo, stmtsFor, cardSpendsSinceBill } from '../insights.js';
import { catalogById, SPEND_CATS, cardRate, offersSearchUrl } from '../data/catalog.js';
import { TXN_CATS } from '../data/categories.js';
import { openCardForm, openStatementForm, openRatesForm } from '../forms.js';
import { inr, fmtDate, fmtMonth, fmtMonthYear, relDays, today, sum, pct, by } from '../util.js';
import { PageHead, CAT_ICON } from './common.js';

const STATE_BADGE = {
  overdue: ['bad', 'alert', 'Overdue'], soon: ['warn', 'clock', 'Due soon'], open: ['teal', 'calendar', 'Due'], paid: ['good', 'check', 'Paid'],
  none: ['neutral', 'info', 'No bill yet'], stale: ['neutral', 'clock', 'Old bill'],
};
export function StateBadge({ state }) {
  const [tone, icon, label] = STATE_BADGE[state] || STATE_BADGE.none;
  return html`<${Badge} tone=${tone} icon=${icon}>${label}</${Badge}>`;
}

export function Cards() {
  const t = today();
  const cards = openCards();
  const closed = store.all('cards').filter((c) => c.closed);
  const infos = cards.map((c) => ({ c, i: cardInfo(c, t) }));
  const totalDue = sum(infos, (x) => x.i.due);
  const limit = sum(infos, (x) => x.i.limit || 0);
  const used = sum(infos, (x) => (x.i.limit ? x.i.used : 0));
  const util = limit ? (used / limit) * 100 : null;
  return html`
    <${PageHead} title="Cards" sub=${cards.length ? `${cards.length} card${cards.length > 1 ? 's' : ''}` : 'Your credit cards and bills'}
      acts=${html`<${Btn} icon="plus" kind="primary" onClick=${() => openCardForm()}>Add card</${Btn}>`} />
    ${!cards.length ? html`<${Empty} icon="card" title="No cards yet" body="Import a card statement in Inbox and the card appears here with its bill. Or add one by hand."
        action=${html`<div class="btns" style="justify-content:center"><a class="btn primary" href="#inbox">Go to Inbox</a><${Btn} icon="plus" onClick=${() => openCardForm()}>Add card</${Btn}></div>`} />`
      : html`
      <div class="stats">
        <${Stat} label="To pay now" value=${inr(totalDue)} sub=${`${infos.filter((x) => x.i.due > 0).length} unpaid bill${infos.filter((x) => x.i.due > 0).length === 1 ? '' : 's'}`} />
        <${Stat} label="Total limit" value=${inr(limit, { compact: true })} sub=${util != null ? `${pct(util, 0)} used` : 'Add limits to see usage'} />
      </div>
      ${util != null && html`<div class="panel" style="margin-bottom:18px">
        <div class="prog-l"><span><b>Credit used</b></span><span class="muted">${inr(used)} of ${inr(limit)}</span></div>
        <${Meter} value=${used} max=${limit} tone=${utilTone(util)} label="Credit used across cards" />
        <p class="muted small" style="margin:8px 0 0">Keeping this under 30% helps your credit score.</p>
      </div>`}
      <div class="cards-list">
        ${infos.map(({ c, i }) => html`<a class="cc-item" href=${'#card-' + c.id} key=${c.id}>
          <${CardArt} card=${c} issuerColor=${i.color} compact />
          <div class="info">
            <span class="row-t">${c.issuer} ${c.name}</span>
            <span class="amt">${i.st ? inr(i.st.paid ? 0 : i.total, { dec: true }) : '—'}</span>
            <span class="pill-row"><${StateBadge} state=${i.state} />${i.dueDate && !i.st?.paid && html`<span class="row-s">${fmtDate(i.dueDate)} · ${relDays(i.dueDate, t)}</span>`}</span>
            ${i.util != null && html`<${Meter} value=${i.util} max=${100} tone=${utilTone(i.util)} label=${`${Math.round(i.util)}% of limit used`} />`}
          </div>
          <${Icon} name="chevR" class="row-chev" />
        </a>`)}
      </div>`}
    ${closed.length > 0 && html`<${Section} title="Closed cards"><${List}>${closed.map((c) => html`<${Row} icon="card" title=${`${c.issuer} ${c.name}`} sub=${`••${c.last4 || '····'}`} href=${'#card-' + c.id} />`)}</${List}></${Section}>`}`;
}

export function CardPage({ id }) {
  const card = store.get('cards', id);
  const [sel, setSel] = useState(null);
  if (!card) return html`<${PageHead} back=${{ href: '#cards', label: 'Cards' }} title="Card not found" /><p class="muted">It may have been deleted.</p>`;
  const t = today();
  const i = cardInfo(card, t);
  const stmts = stmtsFor(card.id);
  const st = (sel && stmts.find((s) => s.id === sel)) || stmts[0] || null;
  const cat = card.catalogId ? catalogById(card.catalogId) : null;
  const rates = SPEND_CATS.map((c) => ({ c, r: cardRate(card, c.id) })).filter((x) => x.r && x.r.r > 0).sort(by((x) => x.r.r, -1));
  const togglePaid = (s) => {
    store.patch('stmts', s.id, { paid: !s.paid, paidOn: !s.paid ? t : undefined });
    toast(s.paid ? 'Marked as not paid' : 'Marked as paid', 'good');
  };
  const txns = (st?.txns || []).slice().sort(by((x) => x.date, -1));
  const since = cardSpendsSinceBill(card.id);
  const stCats = st ? catsOf(st) : [];
  return html`
    <${PageHead} back=${{ href: '#cards', label: 'Cards' }} title=${`${card.issuer} ${card.name}`}
      sub=${`${card.network || 'Card'} ending ${card.last4 || '····'}${card.closed ? ' · closed' : ''}`}
      acts=${html`<${Btn} icon="edit" onClick=${() => openCardForm(card)}>Edit</${Btn}>`} />
    <div class="grid2">
      <div>
        <${CardArt} card=${card} issuerColor=${i.color} sub=${i.limit ? `Limit ${inr(i.limit, { compact: true })}` : ''} />
        <div class="panel" style="margin-top:14px">
          ${st ? html`
            <div class="pill-row" style="justify-content:space-between"><h3>Latest bill</h3><${StateBadge} state=${i.state} /></div>
            <div class="big-num" style="margin:8px 0 2px">${inr(st.totalDue, { dec: true })}</div>
            <p class="muted">${st.paid ? `Paid${st.paidOn ? ' on ' + fmtDate(st.paidOn) : ''}` : `Due ${fmtDate(st.dueDate, { year: true })} · ${relDays(st.dueDate, t)}`}</p>
            <dl class="kv">
              ${st.minDue != null && html`<dt>Minimum due</dt><dd>${inr(st.minDue, { dec: true })}</dd>`}
              <dt>Statement date</dt><dd>${fmtDate(st.statementDate, { year: true })}</dd>
              ${st.rewardPoints != null && html`<dt>Reward points</dt><dd>${st.rewardPoints.toLocaleString('en-IN')}</dd>`}
            </dl>
            <div class="dl">
              <${Btn} kind=${st.paid ? 'ghost' : 'primary'} icon=${st.paid ? 'x' : 'check'} onClick=${() => togglePaid(st)}>${st.paid ? 'Mark not paid' : 'Mark as paid'}</${Btn}>
              <${Btn} icon="edit" onClick=${() => openStatementForm(card, st)}>Edit bill</${Btn}>
            </div>`
          : html`<h3>No bill yet</h3><p class="muted">Import this card's statement PDF in Inbox, or add the bill yourself.</p>`}
          <div class="dl"><${Btn} icon="plus" small onClick=${() => openStatementForm(card)}>Add a bill</${Btn}></div>
        </div>
        ${i.util != null && html`<div class="panel" style="margin-top:12px">
          <div class="prog-l"><span><b>${pct(i.util, 0)} of limit used</b></span><span class="muted">${inr(i.used)} of ${inr(i.limit)}</span></div>
          <${Meter} value=${i.util} max=${100} tone=${utilTone(i.util)} label="Limit used" />
        </div>`}
      </div>
      <div>
        <${Section} title="What it earns" sub=${cat ? (cat.checked ? `From the bank's site, checked ${fmtMonthYear(cat.checked + '-01')}` : 'From Kosh\'s list, not yet checked against the bank\'s site') : 'Set the rates you know'}
          action=${html`<${Btn} small icon="edit" onClick=${() => openRatesForm(card)}>Rates</${Btn}>`}>
          ${rates.length ? html`<${List}>${rates.slice(0, 8).map(({ c, r }) => html`<${Row} icon=${CAT_ICON[c.id] || 'tag'} title=${c.label} sub=${r.n || (r.src === 'yours' ? 'Your rate' : '')} right=${`${r.r}%`} />`)}</${List}>`
            : html`<p class="muted">No rates yet. Pick the card from Kosh's list in Edit, or set your own rates.</p>`}
          ${(cat?.perks?.length > 0 || cat?.cashback) && html`<div class="panel" style="margin-top:10px"><h3 style="margin-bottom:6px">Perks</h3><ul class="plain">${cat.cashback && html`<li>Rewards paid as: ${cat.cashback}</li>`}${(cat.perks || []).map((p) => html`<li>${p}</li>`)}</ul></div>`}
          <div class="dl">
            ${cat?.src && html`<a class="btn sm" href=${cat.src} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${16} />Bank's card page</a>`}
            <a class="btn sm ghost" href=${offersSearchUrl(card.issuer, `${card.issuer} ${card.name}`)} target="_blank" rel="noopener noreferrer"><${Icon} name="search" size=${16} />Search current offers</a>
          </div>
        </${Section}>
      </div>
    </div>

    ${since.length > 0 && html`<${Section} title="Since the last bill" sub=${`${inr(sum(since, (x) => x.amount), { dec: true })} from your bank's texts`}>
      <${List}>${since.slice(0, 30).map((x) => html`<${Row} key=${x.id} icon=${CAT_ICON[x.cat] || 'tag'} title=${x.desc} sub=${`${fmtDate(x.date)} · ${TXN_CATS[x.cat] || 'Other'}`}
        right=${inr(x.amount, { dec: true })} />`)}</${List}>
      ${since.length > 30 && html`<p class="muted small">Showing 30 of ${since.length}.</p>`}
    </${Section}>`}

    ${stmts.length > 0 && html`<${Section} title="Bills">
      <div class="panel">
        <${Columns} colLabel="Bill" points=${stmts.slice(0, 12).reverse().map((s) => ({ label: fmtMonth(s.statementDate).split(' ')[0], key: s.id, value: Math.max(0, Number(s.totalDue) || 0), tip: fmtDate(s.statementDate, { year: true }) }))} />
      </div>
      <div style="margin-top:12px"><${Chips} label="Choose a bill" value=${st?.id} onChange=${setSel}
        options=${stmts.slice(0, 12).map((s) => ({ value: s.id, label: fmtMonth(s.statementDate) }))} /></div>
      ${st && html`<div class="grid2">
        <div>${stCats.length > 0 ? html`<div class="panel"><h3 style="margin-bottom:10px">Spending in this bill</h3><${Bars} colLabel="Spent" rows=${stCats.map((c) => ({ label: TXN_CATS[c.cat] || c.cat, key: c.cat, value: c.value }))} /></div>`
          : html`<p class="muted">This bill has no transactions. Importing the statement PDF adds them.</p>`}</div>
        <div>${txns.length > 0 && html`<${List}>${txns.slice(0, 60).map((x, k) => html`<${Row} key=${k} icon=${CAT_ICON[x.cat] || 'tag'} title=${x.desc} sub=${`${fmtDate(x.date)} · ${TXN_CATS[x.cat] || 'Other'}`}
            right=${`${x.cr ? '+' : ''}${inr(x.amount, { dec: true })}`} tone=${x.cr ? 'good' : undefined} />`)}</${List}>
          ${txns.length > 60 && html`<p class="muted small">Showing 60 of ${txns.length}.</p>`}`}</div>
      </div>`}
    </${Section}>`}

    <div class="dl" style="margin-top:8px">
      <${Btn} icon=${card.closed ? 'refresh' : 'x'} onClick=${() => { store.patch('cards', card.id, { closed: !card.closed }); toast(card.closed ? 'Card reopened' : 'Card marked as closed', 'good'); }}>${card.closed ? 'Reopen card' : 'I closed this card'}</${Btn}>
    </div>`;
}

function catsOf(st) {
  const m = new Map();
  for (const x of st.txns || []) {
    if (['payment', 'transfer', 'investment'].includes(x.cat)) continue;
    m.set(x.cat || 'other', (m.get(x.cat || 'other') || 0) + (x.cr ? -x.amount : x.amount));
  }
  return [...m.entries()].filter(([, v]) => v > 0).map(([cat, value]) => ({ cat, value })).sort(by((r) => r.value, -1)).slice(0, 8);
}
