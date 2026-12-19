// Loans: every loan with what is left to pay; one loan in detail with its schedule and a prepayment calculator.
import { html, useState } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Btn, Stat, Empty, Meter, Columns, TableView, Field, Icon, toast, confirmBox } from '../ui.js';
import { loanStatus, prepayImpact, yearlySplit } from '../fin.js';
import { loanName } from '../agenda.js';
import { openLoanForm, openPrepayForm } from '../forms.js';
import { inr, fmtDate, fmtMonthYear, relDays, today, sum, by, pct, toNum } from '../util.js';
import { PageHead } from './common.js';

const TYPE_LABEL = { home: 'Home loan', car: 'Car or bike loan', personal: 'Personal loan', education: 'Education loan', gold: 'Gold loan', other: 'Loan' };
const months = (n) => (n >= 24 ? `${Math.floor(n / 12)} years${n % 12 ? ` ${n % 12} months` : ''}` : `${n} month${n === 1 ? '' : 's'}`);

export function Loans() {
  const t = today();
  const all = store.all('loans').map((l) => ({ l, s: loanStatus(l, t) }));
  const active = all.filter((x) => !x.l.closed && !x.s.closed).sort(by((x) => x.s.outstanding, -1));
  const done = all.filter((x) => x.l.closed || x.s.closed);
  return html`
    <${PageHead} back=${{ href: '#money', label: 'Net worth' }} title="Loans" sub=${active.length ? `${active.length} active` : 'Home, car, personal and other loans'}
      acts=${html`<${Btn} icon="plus" kind="primary" onClick=${() => openLoanForm()}>Add loan</${Btn}>`} />
    ${!all.length ? html`<${Empty} icon="building" title="No loans"
        body="Add a loan with its amount, rate and tenure, or import a loan statement in Inbox. Kosh works out the EMI schedule and what is left." />`
      : html`
      ${active.length > 0 && html`<div class="stats">
        <${Stat} label="Still to repay" value=${inr(sum(active, (x) => x.s.outstanding))} />
        <${Stat} label="EMIs a month" value=${inr(sum(active, (x) => x.s.emi))} />
        <${Stat} label="Interest still to pay" value=${inr(sum(active, (x) => x.s.interestLeft), { compact: true })} sub="If you pay only EMIs" />
      </div>`}
      ${active.length > 0 && html`<${List}>${active.map(({ l, s }) => html`<${Row} key=${l.id} icon="building" title=${loanName(l)}
          sub=${`${inr(s.emi)} EMI · ${months(s.remaining)} left`} right=${inr(s.outstanding)} rightSub=${`${pct(s.repaidPct, 0)} repaid`} href=${'#loan-' + l.id}>
          <${Meter} value=${s.repaidPct} label=${`${pct(s.repaidPct, 0)} repaid`} />
        </${Row}>`)}</${List}>`}
      ${done.length > 0 && html`<details class="more"><summary>Closed loans (${done.length})</summary>
        <${List}>${done.map(({ l }) => html`<${Row} key=${l.id} icon="check" iconTone="good" title=${loanName(l)} sub=${l.closedOn ? `Closed ${fmtDate(l.closedOn, { year: true })}` : 'Fully repaid'} href=${'#loan-' + l.id} />`)}</${List}>
      </details>`}`}`;
}

function Prepay({ loan, s }) {
  const [amt, setAmt] = useState('');
  const n = toNum(amt);
  const r = n > 0 ? prepayImpact(loan, Math.min(n, s.outstanding)) : null;
  return html`<div class="panel">
    <p style="margin-bottom:12px">Pay extra once, keep the same EMI, and the loan ends sooner.</p>
    <div class="fields"><${Field} f=${{ k: 'pp', label: 'Pay this much extra today', type: 'money', placeholder: '1,00,000' }} v=${amt} set=${setAmt} /></div>
    ${r && html`<div class="stats" style="margin:14px 0 0">
      <${Stat} label="Interest saved" value=${inr(r.interestSaved)} tone="good" />
      <${Stat} label="EMIs fewer" value=${r.monthsSaved} sub=${`Ends ${fmtMonthYear(r.newEnd)} instead of ${fmtMonthYear(s.end)}`} />
    </div>`}
    <div class="dl"><${Btn} small icon="plus" onClick=${() => openPrepayForm(loan)}>Record a prepayment you made</${Btn}></div>
  </div>`;
}

export function LoanPage({ id }) {
  const loan = store.get('loans', id);
  if (!loan) {
    return html`<${PageHead} back=${{ href: '#loans', label: 'Loans' }} title="Loan not found" />
      <${Empty} icon="building" title="This loan is not here" body="It may have been deleted." action=${html`<a class="btn primary" href="#loans">See loans</a>`} />`;
  }
  const t = today();
  const s = loanStatus(loan, t);
  const years = yearlySplit(s.schedule);
  const yEnd = years.map((y) => ({ year: y.year, bal: (s.schedule.filter((r) => r.date.slice(0, 4) === y.year).pop() || {}).balance || 0 }));
  const thisYear = t.slice(0, 4);
  const closed = loan.closed || s.closed;
  const borrowed = loan.originalPrincipal || loan.principal;
  const toggleClosed = async () => {
    if (!loan.closed) {
      if (!(await confirmBox({ title: 'Mark this loan as closed?', body: 'It moves to closed loans and stops counting in what you owe.', ok: 'Mark closed' }))) return;
      store.patch('loans', loan.id, { closed: true, closedOn: t });
      toast('Loan closed', 'good');
    } else {
      store.patch('loans', loan.id, { closed: false, closedOn: null });
      toast('Loan reopened', 'good');
    }
  };
  const removePrepay = (i) => store.patch('loans', loan.id, { prepayments: (loan.prepayments || []).filter((_, k) => k !== i) });
  return html`
    <${PageHead} back=${{ href: '#loans', label: 'Loans' }} title=${loanName(loan)}
      sub=${[TYPE_LABEL[loan.type], loan.account && `Account ••${String(loan.account).slice(-4)}`, loan.rate && `${loan.rate}% a year`].filter(Boolean).join(' · ')}
      acts=${html`<${Btn} icon="edit" onClick=${() => openLoanForm(loan)}>Edit</${Btn}>`} />
    ${closed ? html`<div class="note"><span class="badge b-good">Closed</span><p>${loan.closedOn ? `Closed on ${fmtDate(loan.closedOn, { year: true })}.` : 'Fully repaid on schedule.'}</p></div>`
      : html`
      <div class="stats">
        <${Stat} label="Still to repay" value=${inr(s.outstanding)} />
        <${Stat} label="EMI" value=${inr(s.emi)} sub=${s.nextDate ? `Next on ${fmtDate(s.nextDate)}, ${relDays(s.nextDate, t)}` : ''} />
        <${Stat} label="Ends" value=${fmtMonthYear(s.end)} sub=${`${months(s.remaining)} to go`} />
        <${Stat} label="Interest still to pay" value=${inr(s.interestLeft, { compact: true })} sub=${`${inr(s.interestPaid, { compact: true })} paid so far`} />
      </div>
      <div class="panel" style="margin-bottom:22px">
        <div class="bar-top"><span>${pct(s.repaidPct, 0)} repaid</span><span class="muted">${borrowed ? `of ${inr(borrowed)}` : ''}</span></div>
        <${Meter} value=${s.repaidPct} label=${`${pct(s.repaidPct, 0)} repaid`} />
      </div>`}
    ${s.partial && html`<div class="note"><p>Kosh only has your balance, so this schedule starts at your next EMI. Add the loan amount and first EMI date for the full history.</p></div>`}

    ${!closed && html`<${Section} title="Prepay and save"><${Prepay} loan=${loan} s=${s} /></${Section}>`}

    ${(loan.prepayments || []).length > 0 && html`<${Section} title="Prepayments">
      <${List}>${loan.prepayments.map((p, i) => html`<${Row} key=${i} icon="check" iconTone="good" title=${inr(p.amount)} sub=${fmtDate(p.date, { year: true })}
        right=${html`<button class="icon-btn" aria-label="Remove this prepayment" onClick=${() => removePrepay(i)}><${Icon} name="x" size=${18} /></button>`} />`)}</${List}>
    </${Section}>`}

    ${yEnd.length > 1 && html`<${Section} title="Balance at the end of each year">
      <div class="panel">
        <${Columns} colLabel="Balance" points=${yEnd.map((y) => ({ label: `'${y.year.slice(2)}`, key: y.year, value: y.bal, muted: y.year > thisYear, tip: y.year > thisYear ? 'Projected, EMIs only' : y.year === thisYear ? 'This year' : 'Actual' }))} />
        <${TableView} label="Interest and principal by year" cols=${['Year', 'Principal', 'Interest']}
          rows=${years.map((y) => [y.year, inr(y.principal), inr(y.interest)])} />
      </div>
    </${Section}>`}

    <${Section} title="Details">
      <div class="panel"><dl class="kv">
        <dt>Lender</dt><dd>${loan.lender || '—'}</dd>
        <dt>Amount borrowed</dt><dd>${inr(borrowed)}</dd>
        <dt>Interest rate</dt><dd>${loan.rate != null ? `${loan.rate}%` : '—'}</dd>
        <dt>Tenure</dt><dd>${loan.tenure && !s.partial ? months(loan.tenure) : '—'}</dd>
        <dt>First EMI</dt><dd>${fmtDate(loan.start, { year: true })}</dd>
        ${loan.outstandingAsOf && html`<dt>Balance from statement</dt><dd>${inr(loan.outstanding)} on ${fmtDate(loan.outstandingAsOf, { year: true })}</dd>`}
        <dt>Total interest</dt><dd>${inr(s.totalInterest)}</dd>
      </dl>
      ${loan.notes && html`<p class="muted" style="margin:12px 0 0">${loan.notes}</p>`}
      <${TableView} label="Full EMI schedule" cols=${['#', 'Date', 'EMI', 'Interest', 'Principal', 'Balance']}
        rows=${s.schedule.map((r) => [r.n, fmtDate(r.date, { year: true }), inr(r.emi), inr(r.interest), inr(r.principal + (r.prepay || 0)), inr(r.balance)])} />
      <div class="dl"><${Btn} small icon=${loan.closed ? 'refresh' : 'check'} onClick=${toggleClosed}>${loan.closed ? 'Reopen loan' : 'Mark as closed'}</${Btn}></div>
      </div>
    </${Section}>`;
}
