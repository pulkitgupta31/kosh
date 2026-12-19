// EPF: provident fund across employers, pension (EPS), monthly contributions, and an estimate of today's balance.
// EPFO has no public API for personal apps, so balances come from the passbook PDF or the EPFO balance SMS.
import { html, useState } from '../h.js';
import * as store from '../store.js';
import { Section, Btn, Stat, Empty, Columns, FilePick, toast, openSheet, FormView, Icon } from '../ui.js';
import { epfBalance } from '../insights.js';
import { openEpfForm } from '../forms.js';
import { importFile, importText } from '../importer.js';
import { parseEPFSms } from '../parse/epf.js';
import { epfProject, epfMonthly } from '../fin.js';
import { inr, fmtDate, fmtMonth, today, sum, by, errText, pct } from '../util.js';
import { PageHead } from './common.js';

const DEFAULT_RATE = 8.25; // FY 2025-26, ratified June 2026

export const epfRate = () => Number(store.settings().epfRate) || DEFAULT_RATE;

function openRateForm() {
  openSheet((close) => html`<${FormView} title="EPF interest rate" close=${close}
    note="Used only for Kosh's estimates. EPFO declares a rate each year; 8.25% is the rate for 2025-26."
    initial=${{ rate: epfRate() }}
    fields=${[{ k: 'rate', label: 'Rate a year', type: 'percent', required: true }]}
    onSave=${(v) => {
      if (v.rate <= 0 || v.rate > 20) { toast('Use a rate between 0 and 20%', 'bad'); return false; }
      store.setSettings({ epfRate: v.rate });
      toast('Rate saved', 'good');
    }} />`);
}

function SmsPaste() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!parseEPFSms(text)) { toast('That does not look like an EPFO balance message', 'bad'); return; }
    setBusy(true);
    try {
      const res = await importText(text, { source: 'paste', subject: 'EPFO balance SMS', date: today(), kind: 'epf' });
      if (res?.doc?.status === 'applied') { toast(res.doc.summary, 'good'); setText(''); }
      else toast('Saved to Inbox to check', 'info');
    } catch (e) {
      toast(errText(e), 'bad');
    }
    setBusy(false);
  };
  return html`<label class="field" for="epf-sms"><span class="lbl">Paste the balance SMS from EPFO</span>
      <textarea id="epf-sms" class="input" rows="4" value=${text} onInput=${(e) => setText(e.target.value)}
        placeholder="Dear member, your passbook balance against … is Rs. …"></textarea></label>
    <div class="dl"><${Btn} kind="primary" icon="check" busy=${busy} disabled=${!text.trim()} onClick=${save}>Update balance</${Btn}></div>`;
}

export function Epf() {
  const t = today();
  const [busy, setBusy] = useState(false);
  const rate = epfRate();
  const accounts = store.all('epf').map((e) => ({ e, b: epfBalance(e) })).sort(by((x) => x.b.asOf || '', -1));
  const current = accounts[0]?.e || null;
  const proj = accounts.map(({ e, b }) => ({ e, b, p: epfProject({ balance: b.value, asOf: b.asOf, basic: e === current ? e.basic : 0, rate }, t) }));
  const balance = sum(accounts, (x) => x.b.value);
  const estimate = sum(proj, (x) => x.p.projected);
  const accrued = sum(proj, (x) => x.p.interest);
  const pension = sum(accounts, (x) => x.e.pension);
  const asOf = accounts.map((x) => x.b.asOf).filter(Boolean).sort().pop();
  const monthly = current?.basic ? epfMonthly(current.basic) : null;

  // Contributions by month, all employers together, last 12 months in the passbooks.
  const byMonth = new Map();
  for (const { e } of accounts) for (const r of e.rows || []) {
    if (r.dr || !r.month) continue;
    const m = byMonth.get(r.month) || { you: 0, er: 0 };
    m.you += r.employee || 0; m.er += r.employer || 0;
    byMonth.set(r.month, m);
  }
  const months = [...byMonth.keys()].sort().slice(-12);

  const onFiles = async (files) => {
    setBusy(true);
    for (const f of files) {
      try {
        const { doc } = await importFile(f);
        if (doc.status === 'applied') toast(doc.summary, 'good', 5000);
        else if (doc.status === 'locked') toast('This PDF is locked. Open it in Inbox to enter its password.', 'bad', 6000);
        else toast('Kosh could not read it. Check it in Inbox.', 'info', 5000);
      } catch (e) { toast(errText(e), 'bad'); }
    }
    setBusy(false);
  };

  return html`
    <${PageHead} back=${{ href: '#money', label: 'Net worth' }} title="EPF" sub="Employees' Provident Fund, across every employer"
      acts=${html`<${FilePick} kind="primary" onFiles=${onFiles}>${busy ? 'Reading…' : 'Import passbook'}</${FilePick}><${Btn} icon="plus" onClick=${() => openEpfForm()}>Add</${Btn}>`} />
    ${!accounts.length ? html`<${Empty} icon="landmark" title="No EPF balance yet"
        body="Import your EPF passbook PDF, paste the balance SMS from EPFO below, or type in the numbers from your passbook." />`
      : html`
      <div class="stats">
        <${Stat} label="Balance" value=${inr(balance)} sub=${asOf ? `As of ${fmtDate(asOf, { year: true })}` : ''} />
        ${estimate - balance >= 1 && html`<${Stat} label="Estimated today" value=${inr(estimate)} sub=${`Includes ${inr(accrued)} interest EPFO credits once a year`} />`}
        ${pension > 0 && html`<${Stat} label="Pension fund (EPS)" value=${inr(pension)} sub="Paid as a monthly pension, not part of the balance" />`}
      </div>

      ${monthly && html`<${Section} title="Every month" sub=${`From basic pay of ${inr(current.basic)}`}>
        <div class="panel"><dl class="kv">
          <dt>You put in (12%)</dt><dd>${inr(monthly.employee)}</dd>
          <dt>Your employer adds to EPF</dt><dd>${inr(monthly.employer)}</dd>
          <dt>Your employer adds to pension (EPS)</dt><dd>${inr(monthly.eps)}</dd>
          <dt>Total into your EPF</dt><dd>${inr(monthly.employee + monthly.employer)}</dd>
        </dl>
        <p class="muted small" style="margin:12px 0 0">EPS gets 8.33% of pay up to ₹15,000 (at most ₹1,250); the rest of your employer's 12% goes to EPF.</p></div>
      </${Section}>`}

      ${months.length > 1 && html`<${Section} title="Contributions" sub="You and your employer, by wage month">
        <div class="panel"><${Columns} colLabel="Into EPF" points=${months.map((m, i) => ({
          label: fmtMonth(m + '-01'), key: m, value: byMonth.get(m).you + byMonth.get(m).er,
          tip: `you ${inr(byMonth.get(m).you)} + employer ${inr(byMonth.get(m).er)}`,
        }))} /></div>
      </${Section}>`}

      <${Section} title=${accounts.length > 1 ? 'Accounts' : 'Account'} sub=${accounts.length > 1 ? 'One member ID for each employer' : ''}>
        ${accounts.map(({ e, b }) => html`<div class="panel" key=${e.id}>
          <div class="sec-h" style="margin-bottom:12px"><div><h3>${e.establishment || 'EPF account'}</h3>
            <p class="muted small">${[e.memberId && `Member ID ${e.memberId}`, e.uan && `UAN ${e.uan}`].filter(Boolean).join(' · ') || 'No member ID yet'}</p></div>
            <${Btn} small icon="edit" onClick=${() => openEpfForm(e)}>Edit</${Btn}></div>
          <dl class="kv">
            ${e.total != null && b.asOf === e.totalAsOf ? html`<dt>Balance from SMS</dt><dd>${inr(e.total)}</dd>`
              : html`<dt>Your share</dt><dd>${inr(e.employee)}</dd><dt>Employer's share</dt><dd>${inr(e.employer)}</dd>`}
            ${e.pension != null && html`<dt>Pension (EPS)</dt><dd>${inr(e.pension)}</dd>`}
            ${e.lastContribution != null && html`<dt>Last contribution</dt><dd>${inr(e.lastContribution)}${e.dueMonth ? ` for ${fmtMonth(e.dueMonth + '-01')}` : ''}</dd>`}
            <dt>As of</dt><dd>${fmtDate(b.asOf, { year: true })}</dd>
          </dl>
        </div>`)}
        <p class="muted small" style="margin-top:10px">Estimates use ${pct(rate, 2)} a year. <a href="#epf" onClick=${(ev) => { ev.preventDefault(); openRateForm(); }}>Change</a></p>
      </${Section}>`}

    <${Section} title="Update your balance">
      <div class="panel"><${SmsPaste} /></div>
    </${Section}>

    <${Section} title="Get your passbook or balance">
      <div class="panel">
        <h3 style="margin-bottom:8px">Passbook PDF</h3>
        <ol class="plain">
          <li>Sign in at passbook.epfindia.gov.in with your UAN and password.</li>
          <li>Pick the member ID for each employer and download the passbook.</li>
          <li>Import the PDF here with <b>Import passbook</b>. Kosh reads your share, your employer's share, pension and every monthly contribution.</li>
        </ol>
        <h3 style="margin:14px 0 8px">Balance by SMS</h3>
        <p>From the mobile number linked to your UAN, give a missed call to <b>9966044425</b>, or send <b>EPFOHO UAN ENG</b> to <b>7738299899</b>. Paste the reply above.</p>
        <p class="muted small" style="margin:0"><${Icon} name="info" size=${16} class="inline-ic" /> Kosh never signs in to EPFO for you. Your UAN password stays with you.</p>
      </div>
    </${Section}>`;
}
