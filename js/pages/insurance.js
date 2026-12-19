// Insurance: every policy, what it covers, what it costs a year, and when it renews.
import { html } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Btn, Stat, Empty, Bars, Badge, openSheet, closeSheet, Icon } from '../ui.js';
import { policyNext } from '../insights.js';
import { policyName } from '../agenda.js';
import { POLICY_TYPES, policyIcon } from '../data/categories.js';
import { openPolicyForm } from '../forms.js';
import { inr, fmtDate, relDays, today, sum, by, diffDays, CYCLES } from '../util.js';
import { PageHead } from './common.js';

const typeLabel = (t) => (POLICY_TYPES.find((x) => x.value === t) || { label: 'Other' }).label;
const FREQ = { yearly: 'a year', halfyearly: 'every 6 months', quarterly: 'a quarter', monthly: 'a month', single: 'once' };
export const yearlyPremium = (p) => (p.frequency === 'single' ? 0 : ((Number(p.premium) || 0) * 12) / (CYCLES[p.frequency] || 12));

function renewBadge(d, t) {
  if (!d) return null;
  const n = diffDays(t, d);
  if (n < 0) return html`<${Badge} tone="bad" icon="alert">Date passed</${Badge}>`;
  if (n <= 30) return html`<${Badge} tone="warn" icon="clock">${n === 0 ? 'Today' : `In ${n} days`}</${Badge}>`;
  return null;
}

function openPolicy(p) {
  const t = today();
  const d = policyNext(p, t);
  openSheet(() => html`<div class="form">
    <div class="sheet-h"><h3>${policyName(p)}</h3><button type="button" class="icon-btn" aria-label="Close" onClick=${closeSheet}><${Icon} name="x" /></button></div>
    <div class="sheet-b">
      <div class="pill-row" style="margin-bottom:12px"><${Badge} tone="teal" icon=${policyIcon(p.type)}>${typeLabel(p.type)}</${Badge}>${renewBadge(d, t)}</div>
      <dl class="kv">
        <dt>Insurer</dt><dd>${p.insurer || '—'}</dd>
        <dt>Policy number</dt><dd>${p.policyNo || '—'}</dd>
        <dt>Cover</dt><dd>${inr(p.sumInsured)}</dd>
        <dt>Premium</dt><dd>${p.premium != null ? `${inr(p.premium)} ${FREQ[p.frequency] || ''}` : '—'}</dd>
        <dt>${p.frequency === 'single' ? 'Cover ends' : 'Next premium'}</dt><dd>${d ? `${fmtDate(d, { year: true })} (${relDays(d, t)})` : '—'}</dd>
        ${p.start && html`<dt>Started</dt><dd>${fmtDate(p.start, { year: true })}</dd>`}
        ${p.end && html`<dt>Cover ends</dt><dd>${fmtDate(p.end, { year: true })}</dd>`}
        ${p.insured && html`<dt>Covered</dt><dd>${p.insured}</dd>`}
        ${p.nominee && html`<dt>Nominee</dt><dd>${p.nominee}</dd>`}
      </dl>
      ${p.notes && html`<p class="muted" style="margin:12px 0 0">${p.notes}</p>`}
    </div>
    <div class="sheet-f"><span class="grow"></span>
      <button type="button" class="btn ghost" onClick=${closeSheet}>Close</button>
      <button type="button" class="btn primary" onClick=${() => openPolicyForm(p)}>Edit</button>
    </div>
  </div>`);
}

export function Insurance() {
  const t = today();
  const pols = store.all('policies');
  const life = sum(pols.filter((p) => p.type === 'term' || p.type === 'life'), (p) => p.sumInsured);
  const health = sum(pols.filter((p) => p.type === 'health'), (p) => p.sumInsured);
  const premiums = sum(pols, yearlyPremium);
  const next = pols.map((p) => ({ p, d: policyNext(p, t) })).filter((x) => x.d).sort(by((x) => x.d));
  const upcoming = next.filter((x) => diffDays(t, x.d) >= -60 && diffDays(t, x.d) <= 60);
  const byType = POLICY_TYPES.map((ty) => ({ ty, list: pols.filter((p) => (p.type || 'other') === ty.value) })).filter((g) => g.list.length);
  const coverRows = byType.map((g) => ({ label: g.ty.label, key: g.ty.value, value: sum(g.list, (p) => p.sumInsured) })).filter((r) => r.value > 0);
  return html`
    <${PageHead} back=${{ href: '#money', label: 'Net worth' }} title="Insurance" sub=${pols.length ? `${pols.length} polic${pols.length === 1 ? 'y' : 'ies'}` : 'Life, health, motor and other policies'}
      acts=${html`<${Btn} icon="plus" kind="primary" onClick=${() => openPolicyForm()}>Add policy</${Btn}>`} />
    ${!pols.length ? html`<${Empty} icon="shield" title="No policies yet"
        body="Import a policy schedule or premium receipt in Inbox, or add a policy by hand. Kosh reminds you before each renewal." />`
      : html`
      <div class="stats">
        ${life > 0 && html`<${Stat} label="Life cover" value=${inr(life, { compact: true })} />`}
        ${health > 0 && html`<${Stat} label="Health cover" value=${inr(health, { compact: true })} />`}
        <${Stat} label="Premiums a year" value=${inr(premiums)} />
      </div>
      ${upcoming.length > 0 && html`<${Section} title="Renewals" sub="60 days either side of today">
        <${List}>${upcoming.map(({ p, d }) => html`<${Row} key=${p.id} icon=${policyIcon(p.type)} iconTone=${diffDays(t, d) < 0 ? 'bad' : diffDays(t, d) <= 30 ? 'warn' : 'teal'}
          title=${policyName(p)} sub=${`${fmtDate(d, { year: true })} · ${relDays(d, t)}`} right=${p.premium != null ? inr(p.premium) : ''} onClick=${() => openPolicy(p)} />`)}</${List}>
      </${Section}>`}
      ${coverRows.length > 1 && html`<${Section} title="Cover by type"><div class="panel"><${Bars} colLabel="Cover" rows=${coverRows} fmt=${(x) => inr(x, { compact: true })} /></div></${Section}>`}
      ${byType.map((g) => html`<${Section} key=${g.ty.value} title=${g.ty.label}>
        <${List}>${g.list.sort(by((p) => policyNext(p, t) || '9')).map((p) => html`<${Row} key=${p.id} icon=${policyIcon(p.type)}
          title=${policyName(p)} sub=${[p.insurer, p.policyNo].filter(Boolean).join(' · ') || typeLabel(p.type)}
          right=${p.sumInsured ? inr(p.sumInsured, { compact: true }) : ''} rightSub=${p.premium != null ? `${inr(p.premium)} ${FREQ[p.frequency] || ''}` : ''}
          onClick=${() => openPolicy(p)} chevron />`)}</${List}>
      </${Section}>`)}`}`;
}
