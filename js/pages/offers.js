// Offers: the best of your cards for each kind of spend, current offers (from e-mail, added by you,
// or found on the web by Claude), and each card's perks.
import { html, useState, useEffect } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Btn, Icon, Empty, Chips, toast, openSheet } from '../ui.js';
import { openCards } from '../insights.js';
import { SPEND_CATS, cardRate, catalogById, issuerById, offersSearchUrl } from '../data/catalog.js';
import { openOfferForm } from '../forms.js';
import { use } from '../platform.js';
import { fmtDate, fmtMonthYear, relDays, today, by, errText, uid } from '../util.js';
import { PageHead, CAT_ICON } from './common.js';

const cardLabel = (c) => `${c.issuer} ${c.name}`;
const SOURCE = { email: 'From your e-mail', manual: 'Added by you', web: 'Found on the web by Claude', sample: 'Sample' };

export function Offers() {
  const t = today();
  const cards = openCards();
  const [cat, setCat] = useState('all');
  const best = SPEND_CATS.map((c) => {
    const ranked = cards.map((card) => ({ card, r: cardRate(card, c.id) })).filter((x) => x.r && x.r.r > 0).sort(by((x) => x.r.r, -1));
    return { c, ranked };
  }).filter((x) => x.ranked.length);
  const issuers = new Set(cards.map((c) => c.issuerId));
  const offers = store.all('offers')
    .filter((o) => !o.validTill || o.validTill >= t)
    .filter((o) => !cards.length || !o.issuerId || issuers.has(o.issuerId))
    .filter((o) => cat === 'all' || o.category === cat)
    .sort(by((o) => o.validTill || '9999'));
  const expired = store.all('offers').filter((o) => o.validTill && o.validTill < t);
  const cats = [...new Set(store.all('offers').map((o) => o.category).filter(Boolean))];
  return html`
    <${PageHead} title="Offers" sub="What your cards give you, in one place"
      acts=${html`<${Btn} icon="plus" onClick=${() => openOfferForm()}>Add offer</${Btn}>`} />

    ${!cards.length && html`<${Empty} icon="tag" title="Add your cards first" body="Kosh shows the best card for each kind of spend once it knows which cards you have."
      action=${html`<a class="btn primary" href="#cards">Go to Cards</a>`} />`}

    ${best.length > 0 && html`<${Section} title="Which card to use" sub="Highest reward rate among your cards">
      <${List}>${best.map(({ c, ranked }) => {
        const top = ranked[0], second = ranked[1];
        return html`<${Row} key=${c.id} icon=${CAT_ICON[c.id] || 'tag'} iconTone="teal" title=${c.label}
          sub=${`${cardLabel(top.card)}${top.r.n ? ' · ' + top.r.n : ''}${second ? ` · next best ${second.card.name} ${second.r.r}%` : ''}`}
          right=${`${top.r.r}%`} rightSub=${top.r.src === 'yours' ? 'your rate' : ''} href=${'#card-' + top.card.id} />`;
      })}</${List}>
      <p class="muted small" style="margin-top:8px">Rates come from Kosh's card list or the rates you set on a card. Banks change them often, so check big purchases on the bank's site.</p>
    </${Section}>`}

    ${cards.length > 0 && html`<${Section} title="Current offers" action=${html`<${FindOffers} cards=${cards} />`}>
      ${cats.length > 1 && html`<${Chips} label="Filter offers" value=${cat} onChange=${setCat}
        options=${[{ value: 'all', label: 'All' }, ...SPEND_CATS.filter((c) => cats.includes(c.id)).map((c) => ({ value: c.id, label: c.label }))]} />`}
      ${offers.length ? html`<${List}>${offers.map((o) => html`<${Row} key=${o.id} icon=${CAT_ICON[o.category] || 'gift'} iconTone="claret" title=${o.title}
          sub=${[o.issuer, o.validTill ? `till ${fmtDate(o.validTill)} (${relDays(o.validTill, t)})` : null, SOURCE[o.source]].filter(Boolean).join(' · ')}
          right=${o.value || ''} onClick=${() => openOffer(o)} />`)}</${List}>`
        : html`<p class="muted">No current offers saved. Kosh picks them up from your banks' e-mails when you sync Gmail, or ask Claude to look for this month's offers.</p>`}
      ${expired.length > 0 && html`<details class="more"><summary>${expired.length} expired offer${expired.length > 1 ? 's' : ''}</summary>
        <${List}>${expired.map((o) => html`<${Row} key=${o.id} icon="clock" title=${o.title} sub=${`${o.issuer || ''} · ended ${fmtDate(o.validTill)}`} onClick=${() => openOffer(o)} />`)}</${List}>
        <div class="dl"><${Btn} small icon="trash" onClick=${() => { expired.forEach((o) => store.del('offers', o.id)); toast('Expired offers removed', 'good'); }}>Remove expired</${Btn}></div></details>`}
    </${Section}>`}

    ${cards.length > 0 && html`<${Section} title="Perks on your cards">
      <${List}>${cards.map((c) => {
        const cat0 = c.catalogId ? catalogById(c.catalogId) : null;
        return html`<${Row} key=${c.id} icon="gift" title=${cardLabel(c)} sub=${cat0?.perks?.length ? `${cat0.perks.join(' · ')} · ${cat0.checked ? `checked ${fmtMonthYear(cat0.checked + '-01')}` : 'not checked yet'}` : 'Pick this card from Kosh\'s list (Edit card) to see its perks.'}
          href=${'#card-' + c.id} />`;
      })}</${List}>
      <div class="dl">${[...issuers].map((iid) => {
        const iss = issuerById(iid);
        return html`<a class="btn sm ghost" key=${iid} href=${offersSearchUrl(iss.name)} target="_blank" rel="noopener noreferrer"><${Icon} name="search" size=${16} />${iss.name} offers</a>`;
      })}</div>
    </${Section}>`}`;
}

function openOffer(o) {
  const link = o.url && /^https:\/\//i.test(o.url) ? o.url : o.messageId && o.source === 'email' ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(o.messageId)}` : null;
  openSheet((close) => html`<div class="form">
    <div class="sheet-h"><h3>${o.title}</h3><button class="icon-btn" aria-label="Close" onClick=${close}><${Icon} name="x" /></button></div>
    <div class="sheet-b">
      <dl class="kv">
        ${o.value && html`<dt>Benefit</dt><dd>${o.value}</dd>`}
        ${o.issuer && html`<dt>Bank</dt><dd>${o.issuer}</dd>`}
        ${o.card && html`<dt>Card</dt><dd>${o.card}</dd>`}
        ${o.validTill && html`<dt>Valid till</dt><dd>${fmtDate(o.validTill, { year: true })}</dd>`}
        <dt>Source</dt><dd>${SOURCE[o.source] || 'Saved'}</dd>
      </dl>
      ${o.notes && html`<p style="margin-top:12px">${o.notes}</p>`}
      ${o.source === 'web' && html`<p class="muted small" style="margin-top:12px">Claude found this on the web. Check the terms on the bank's page before you rely on it.</p>`}
    </div>
    <div class="sheet-f">
      <${Btn} kind="danger-ghost" icon="trash" onClick=${() => { store.del('offers', o.id); close(); toast('Offer removed', 'good'); }}>Remove</${Btn}>
      <span class="grow"></span>
      ${o.source !== 'web' && o.source !== 'email' && html`<${Btn} icon="edit" onClick=${() => openOfferForm(o)}>Edit</${Btn}>`}
      ${link && html`<a class="btn primary" href=${link} target="_blank" rel="noopener noreferrer"><${Icon} name="external" size=${18} />${o.source === 'email' ? 'Open e-mail' : 'Open page'}</a>`}
    </div>
  </div>`);
}

// Ask Claude (with web search) for this month's offers on the user's cards. Only card names are sent.
function FindOffers({ cards }) {
  const [can, setCan] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    use('sample').then(async (s) => {
      if (!s) return live && setCan(false);
      try { const l = await s.limits(); live && setCan(!!l?.webSearch); } catch { live && setCan(false); }
    });
    return () => { live = false; };
  }, []);
  if (!can) return null;
  const run = async () => {
    setBusy(true);
    try {
      const s = await use('sample');
      const list = [...new Set(cards.map((c) => `${c.issuer} ${c.name} credit card`))];
      const prompt = [
        `Today is ${today()}. Search the web for current offers and discounts on these Indian credit cards: ${list.join('; ')}.`,
        'Prefer the banks\' own offer pages. Only include offers that are valid now and name a clear benefit (a % off, cashback, or a flat ₹ amount).',
        'Reply with ONLY JSON: {"offers":[{"card":string,"bank":string,"title":string,"value":string,"category":"online|amazon|flipkart|food|grocery|dining|travel|cabs|fuel|bills|upi|movies|intl|other","validTill":"YYYY-MM-DD"|null,"url":"https://..."}]}',
        'At most 4 offers per card. Use null when the end date is not stated. Every offer needs the https URL of the page that states it.',
      ].join('\n');
      const out = await s.json(prompt, { modelTier: 'default', webSearch: true });
      const got = (out?.offers || []).filter((o) => o && o.title && typeof o.url === 'string' && /^https:\/\//i.test(o.url));
      let added = 0;
      for (const o of got) {
        const card = cards.find((c) => `${o.card} ${o.bank}`.toLowerCase().includes(String(c.name).toLowerCase())) || cards.find((c) => String(o.bank || '').toLowerCase().includes(String(c.issuer).split(' ')[0].toLowerCase()));
        const dup = store.all('offers').some((x) => x.title === o.title && x.url === o.url);
        if (dup) continue;
        store.put('offers', {
          id: 'w' + uid(), title: String(o.title).slice(0, 140), value: o.value ? String(o.value).slice(0, 60) : null,
          category: SPEND_CATS.some((c) => c.id === o.category) ? o.category : null,
          validTill: /^\d{4}-\d{2}-\d{2}$/.test(o.validTill || '') ? o.validTill : null, url: o.url,
          issuer: card?.issuer || o.bank || null, issuerId: card?.issuerId || null, card: o.card || null, source: 'web',
        });
        added++;
      }
      toast(added ? `Claude found ${added} offer${added > 1 ? 's' : ''}` : 'Claude found no new offers with a source', added ? 'good' : 'info', 5000);
    } catch (e) {
      toast(e?.code === 'rate_limited' ? 'Claude is busy. Try again in a few minutes.' : e?.code === 'not_granted' ? 'Claude was not allowed to search.' : errText(e), 'bad', 5000);
    } finally {
      setBusy(false);
    }
  };
  return html`<${Btn} small icon="sparkle" busy=${busy} onClick=${run}>${busy ? 'Searching…' : 'Find offers with Claude'}</${Btn}>`;
}
