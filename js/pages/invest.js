// Investments: mutual funds and demat holdings from your CAS, plus deposits, PPF, NPS and gold you add. Bank accounts are on Money.
import { html, useState } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Btn, Stat, Empty, Bars, FilePick, toast } from '../ui.js';
import { holdingValue, kindLabel } from '../insights.js';
import { openHoldingForm } from '../forms.js';
import { importFile } from '../importer.js';
import { refreshNavs, navRefreshAvailable } from '../nav.js';
import { inr, fmtDate, today, sum, pct, by, num, errText } from '../util.js';
import { PageHead } from './common.js';

export function Invest() {
  const t = today();
  const [busy, setBusy] = useState(false);
  const [navBusy, setNavBusy] = useState(false);
  // Bank accounts have their own section on Money.
  const all = store.all('holdings').filter((h) => h.kind !== 'bank').map((h) => ({ h, v: holdingValue(h, t) }));
  const value = sum(all, (x) => x.v);
  const withCost = all.filter((x) => x.h.cost > 0 || x.h.kind === 'fd');
  const cost = sum(withCost, (x) => (x.h.kind === 'fd' ? x.h.principal : x.h.cost));
  const gain = sum(withCost, (x) => x.v) - cost;
  const byKind = new Map();
  for (const x of all) byKind.set(x.h.kind, [...(byKind.get(x.h.kind) || []), x]);
  const kinds = [...byKind.entries()].map(([k, list]) => ({ k, list: list.sort(by((x) => x.v, -1)), v: sum(list, (x) => x.v) })).sort(by((g) => g.v, -1));
  const casDate = all.filter((x) => x.h.source === 'cas').map((x) => x.h.asOf).filter(Boolean).sort().pop();
  const onFiles = async (files) => {
    setBusy(true);
    for (const f of files) {
      try {
        const { doc } = await importFile(f);
        if (doc.status === 'applied') toast(doc.summary, 'good', 5000);
        else if (doc.status === 'locked') toast('This PDF is locked. A CAS opens with your PAN; add it in Settings or enter it in Inbox.', 'bad', 6000);
        else toast('Kosh could not read it. Check it in Inbox.', 'info', 5000);
      } catch (e) { toast(errText(e), 'bad'); }
    }
    setBusy(false);
  };
  const refresh = async () => {
    setNavBusy(true);
    try {
      const n = await refreshNavs();
      toast(n ? `Updated prices for ${n} fund${n > 1 ? 's' : ''}` : 'No fund prices could be matched', n ? 'good' : 'info');
    } catch (e) { toast(errText(e), 'bad'); }
    setNavBusy(false);
  };
  return html`
    <${PageHead} back=${{ href: '#money', label: 'Net worth' }} title="Investments" sub=${casDate ? `Fund values from your statement of ${fmtDate(casDate, { year: true })}` : 'Funds, shares, deposits, PPF and NPS'}
      acts=${html`<${FilePick} kind="primary" onFiles=${onFiles}>${busy ? 'Reading…' : 'Import CAS'}</${FilePick}><${Btn} icon="plus" onClick=${() => openHoldingForm()}>Add</${Btn}>`} />
    ${!all.length ? html`<${Empty} icon="trend" title="No investments yet"
        body="Import your Consolidated Account Statement (CAS) to bring in every mutual fund, or add deposits, PPF and NPS by hand. Bank accounts are on Money." />`
      : html`
      <div class="stats">
        <${Stat} label="Total value" value=${inr(value)} />
        ${cost > 0 && html`<${Stat} label="Invested" value=${inr(cost)} sub="Where cost is known" />`}
        ${cost > 0 && html`<${Stat} label="Gain" value=${`${gain >= 0 ? '+' : ''}${inr(gain)}`} tone=${gain >= 0 ? 'good' : 'bad'} sub=${pct((gain / cost) * 100)} />`}
      </div>
      ${kinds.length > 1 && html`<${Section} title="By type"><div class="panel"><${Bars} colLabel="Value" rows=${kinds.map((g) => ({ label: kindLabel(g.k), key: g.k, value: g.v }))} /></div></${Section}>`}
      ${navRefreshAvailable() && all.some((x) => x.h.kind === 'mf') && html`<div class="dl" style="margin:-8px 0 16px"><${Btn} small icon="refresh" busy=${navBusy} onClick=${refresh}>Update fund prices</${Btn}></div>`}
      ${kinds.map((g) => html`<${Section} key=${g.k} title=${kindLabel(g.k)} sub=${inr(g.v)}>
        <${List}>${g.list.map(({ h, v }) => {
          const c = h.kind === 'fd' ? h.principal : h.cost;
          const gp = c > 0 ? ((v - c) / c) * 100 : null;
          const sub = h.kind === 'mf' || h.kind === 'stock' ? `${num(h.units, 3)} units${h.nav ? ` × ${inr(h.nav, { dec: true })}` : ''}${h.folio ? ` · folio ${h.folio}` : ''}`
            : h.kind === 'fd' ? `${h.rate || '?'}% · matures ${fmtDate(h.maturity, { year: true })}` : h.asOf ? `As of ${fmtDate(h.asOf, { year: true })}` : '';
          return html`<${Row} key=${h.id} title=${h.name} sub=${sub} right=${inr(v)} rightSub=${gp != null ? `${gp >= 0 ? '+' : ''}${pct(gp)}` : ''} onClick=${() => openHoldingForm(h)} />`;
        })}</${List}>
      </${Section}>`)}`}
    <${Section} title="Get your CAS">
      <div class="panel">
        <p>A Consolidated Account Statement lists every mutual fund you hold, across all fund houses.</p>
        <ol class="plain">
          <li>Request a "detailed" CAS from CAMS, KFintech or MF Central, for "all funds" and "with zero balance folios" off.</li>
          <li>It arrives by e-mail as a PDF. If Gmail is connected, Kosh finds it on the next sync.</li>
          <li>The PDF opens with your PAN in capitals, or the password you set when asking for it.</li>
        </ol>
        <p class="muted small">Shares in a demat account come in the NSDL or CDSL CAS, which Kosh also reads.</p>
      </div>
    </${Section}>`;
}
