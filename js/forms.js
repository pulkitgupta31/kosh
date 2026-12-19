// Add / edit sheets for every kind of record.
import { html } from './h.js';
import * as store from './store.js';
import { FormView, openSheet, confirmBox, toast } from './ui.js';
import { ISSUERS, CARDS, issuerById, catalogById, SPEND_CATS, cardRate } from './data/catalog.js';
import { INSURERS, POLICY_TYPES } from './data/categories.js';
import { HOLDING_KINDS, stmtsFor } from './insights.js';
import { today, CYCLE_LABEL } from './util.js';
import { emi } from './fin.js';

export const CYCLE_OPTS = Object.entries(CYCLE_LABEL).map(([value, l]) => ({ value, label: `Every ${l}` }));
export const FREQ_OPTS = [
  { value: 'yearly', label: 'Yearly' }, { value: 'halfyearly', label: 'Every 6 months' }, { value: 'quarterly', label: 'Quarterly' },
  { value: 'monthly', label: 'Monthly' }, { value: 'single', label: 'Single premium' },
];
export const LOAN_TYPES = [
  { value: 'home', label: 'Home loan' }, { value: 'car', label: 'Car or bike loan' }, { value: 'personal', label: 'Personal loan' },
  { value: 'education', label: 'Education loan' }, { value: 'gold', label: 'Gold loan' }, { value: 'other', label: 'Other loan' },
];
const del = (title, body, run) => async () => {
  if (!(await confirmBox({ title, body, ok: 'Delete', danger: true }))) return false;
  run();
  toast('Deleted', 'good');
  return true;
};

export function openCardForm(card = null) {
  openSheet((close) => html`<${FormView} id=${'card-' + (card?.id || 'new')} title=${card ? 'Edit card' : 'Add a card'} close=${close}
    initial=${card || { issuerId: 'hdfc', network: 'Visa' }}
    fields=${[
      { k: 'issuerId', label: 'Bank', type: 'select', required: true, half: true, options: ISSUERS.map((i) => ({ value: i.id, label: i.name })) },
      { k: 'catalogId', label: 'Card', type: 'select', half: true, placeholder: 'Not in this list', hint: 'Sets reward rates for Offers',
        options: CARDS.map((c) => ({ value: c.id, label: `${issuerById(c.issuer).name} ${c.name}` })) },
      { k: 'name', label: 'Card name', placeholder: 'e.g. Millennia', half: true },
      { k: 'last4', label: 'Last 4 digits', type: 'tel', placeholder: '1234', half: true },
      { k: 'network', label: 'Network', type: 'select', half: true, options: ['Visa', 'Mastercard', 'RuPay', 'American Express', 'Diners Club'] },
      { k: 'limit', label: 'Credit limit', type: 'money', half: true },
      { k: 'billDay', label: 'Statement day', type: 'day', half: true, hint: 'Day of the month' },
      { k: 'dueDay', label: 'Payment due day', type: 'day', half: true },
      { k: 'annualFee', label: 'Annual fee', type: 'money', half: true },
      { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
    ]}
    onSave=${(v) => {
      if (v.last4 && !/^\d{4}$/.test(v.last4)) { toast('Use the last 4 digits of the card number', 'bad'); return false; }
      const cat = v.catalogId ? catalogById(v.catalogId) : null;
      // A card picked from Kosh's list brings its network and fee, unless you set them yourself.
      const fromList = {};
      if (cat && !card && v.network === 'Visa' && cat.network && !/visa/i.test(cat.network)) fromList.network = cat.network === 'Amex' ? 'American Express' : cat.network.split(' / ')[0];
      if (cat && (v.annualFee == null || v.annualFee === '') && cat.fee != null) fromList.annualFee = cat.fee;
      const o = store.put('cards', { ...card, ...v, ...fromList, issuer: issuerById(v.issuerId).name, name: v.name || cat?.name || 'Credit card' });
      toast(card ? 'Card saved' : 'Card added', 'good');
      if (!card) setTimeout(() => (location.hash = '#card-' + o.id), 0);
    }}
    onDelete=${card && del('Delete this card?', 'Its statements are deleted too.', () => {
      for (const s of stmtsFor(card.id)) store.del('stmts', s.id);
      store.del('cards', card.id);
      location.hash = '#cards';
    })}
  />`);
}

export function openStatementForm(card, st = null) {
  openSheet((close) => html`<${FormView} id=${'st-' + (st?.id || card.id)} title=${st ? 'Edit bill' : 'Add a bill'} close=${close}
    note=${st ? '' : 'For a bill that did not come by e-mail. Importing the PDF in Inbox also adds its transactions.'}
    initial=${st || { statementDate: today() }}
    fields=${[
      { k: 'statementDate', label: 'Statement date', type: 'date', required: true, half: true },
      { k: 'dueDate', label: 'Due date', type: 'date', required: true, half: true },
      { k: 'totalDue', label: 'Total due', type: 'money', required: true, half: true },
      { k: 'minDue', label: 'Minimum due', type: 'money', half: true },
      { k: 'paid', label: 'Paid', type: 'toggle' },
    ]}
    onSave=${(v) => { store.put('stmts', { ...st, ...v, cardId: card.id, source: st?.source || 'manual' }); toast('Bill saved', 'good'); }}
    onDelete=${st && del('Delete this bill?', '', () => store.del('stmts', st.id))}
  />`);
}

export function openRatesForm(card) {
  const initial = {};
  for (const c of SPEND_CATS) if (card.rules?.[c.id]?.r != null) initial['r_' + c.id] = card.rules[c.id].r;
  openSheet((close) => html`<${FormView} id=${'rates-' + card.id} title="Reward rates" close=${close}
    note="Your own rates win over Kosh's list. Leave a box empty to use the list's rate (shown as the hint)."
    initial=${initial}
    fields=${SPEND_CATS.map((c) => {
      const base = card.catalogId && catalogById(card.catalogId) ? cardRate({ catalogId: card.catalogId }, c.id) : null;
      return { k: 'r_' + c.id, label: c.label, type: 'percent', half: true, hint: base ? `List: ${base.r}%` : '' };
    })}
    onSave=${(v) => {
      const rules = {};
      for (const c of SPEND_CATS) if (v['r_' + c.id] != null) rules[c.id] = { r: v['r_' + c.id] };
      store.patch('cards', card.id, { rules });
      toast('Rates saved', 'good');
    }}
  />`);
}

export function openLoanForm(loan = null) {
  openSheet((close) => html`<${FormView} id=${'loan-' + (loan?.id || 'new')} title=${loan ? 'Edit loan' : 'Add a loan'} close=${close}
    initial=${loan || { type: 'home' }}
    fields=${[
      { k: 'type', label: 'Type', type: 'select', required: true, half: true, options: LOAN_TYPES },
      { k: 'lender', label: 'Lender', placeholder: 'e.g. HDFC Bank', half: true },
      { k: 'principal', label: 'Loan amount', type: 'money', required: true, half: true },
      { k: 'rate', label: 'Interest rate', type: 'percent', required: true, half: true },
      { k: 'tenure', label: 'Tenure in months', type: 'number', required: true, half: true, hint: '20 years = 240' },
      { k: 'start', label: 'First EMI date', type: 'date', half: true },
      { k: 'emi', label: 'EMI', type: 'money', half: true, hint: 'Leave empty to work it out' },
      { k: 'account', label: 'Account (last 4)', half: true },
      { k: 'outstanding', label: 'Balance today', type: 'money', half: true, hint: 'From your latest statement, if you have it' },
      { k: 'outstandingAsOf', label: 'Balance as of', type: 'date', half: true },
      { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
    ]}
    onSave=${(v) => {
      const o = { ...loan, ...v };
      if (!o.emi) o.emi = Math.round(emi(o.principal, o.rate, o.tenure));
      if (o.outstanding != null && !o.outstandingAsOf) o.outstandingAsOf = today();
      if (!o.start && o.outstanding == null) { toast('Add the first EMI date or your balance today', 'bad'); return false; }
      const saved = store.put('loans', o);
      toast(loan ? 'Loan saved' : 'Loan added', 'good');
      if (!loan) setTimeout(() => (location.hash = '#loan-' + saved.id), 0);
    }}
    onDelete=${loan && del('Delete this loan?', '', () => { store.del('loans', loan.id); location.hash = '#loans'; })}
  />`);
}

export function openPrepayForm(loan) {
  openSheet((close) => html`<${FormView} id=${'pre-' + loan.id} title="Record a prepayment" close=${close}
    initial=${{ date: today() }}
    fields=${[
      { k: 'date', label: 'Date', type: 'date', required: true, half: true },
      { k: 'amount', label: 'Amount', type: 'money', required: true, half: true },
    ]}
    onSave=${(v) => { store.patch('loans', loan.id, { prepayments: [...(loan.prepayments || []), v] }); toast('Prepayment saved', 'good'); }}
  />`);
}

export function openPolicyForm(p = null) {
  openSheet((close) => html`<${FormView} id=${'pol-' + (p?.id || 'new')} title=${p ? 'Edit policy' : 'Add a policy'} close=${close}
    initial=${p || { type: 'health', frequency: 'yearly' }}
    fields=${[
      { k: 'type', label: 'Type', type: 'select', required: true, half: true, options: POLICY_TYPES },
      { k: 'insurer', label: 'Insurer', type: 'select', half: true, options: INSURERS },
      { k: 'plan', label: 'Plan name', half: true },
      { k: 'policyNo', label: 'Policy number', half: true },
      { k: 'sumInsured', label: 'Cover', type: 'money', half: true, hint: 'Sum insured or sum assured' },
      { k: 'premium', label: 'Premium', type: 'money', half: true },
      { k: 'frequency', label: 'Premium paid', type: 'select', required: true, half: true, options: FREQ_OPTS },
      { k: 'nextDue', label: 'Next premium due', type: 'date', half: true },
      { k: 'start', label: 'Start date', type: 'date', half: true },
      { k: 'end', label: 'Cover ends', type: 'date', half: true },
      { k: 'insured', label: 'Who is covered', half: true },
      { k: 'nominee', label: 'Nominee', half: true },
      { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
    ]}
    onSave=${(v) => { store.put('policies', { ...p, ...v }); toast(p ? 'Policy saved' : 'Policy added', 'good'); }}
    onDelete=${p && del('Delete this policy?', '', () => store.del('policies', p.id))}
  />`);
}

export function openSubForm(s = null, preset = null) {
  const cards = store.all('cards');
  openSheet((close) => html`<${FormView} id=${'sub-' + (s?.id || 'new')} title=${s ? 'Edit subscription' : 'Add a subscription'} close=${close}
    initial=${s || { cycle: 'monthly', active: true, ...(preset || {}) }}
    fields=${[
      { k: 'name', label: 'Name', required: true, half: true, placeholder: 'e.g. Netflix' },
      { k: 'amount', label: 'Amount', type: 'money', required: true, half: true },
      { k: 'cycle', label: 'Billed', type: 'select', required: true, half: true, options: CYCLE_OPTS },
      { k: 'nextRenewal', label: 'Next renewal', type: 'date', half: true },
      ...(cards.length ? [{ k: 'cardId', label: 'Paid with', type: 'select', half: true, placeholder: 'Not set', options: cards.map((c) => ({ value: c.id, label: `${c.issuer} ${c.name} ••${c.last4 || ''}` })) }] : []),
      { k: 'active', label: 'Active', type: 'toggle', hint: 'Turn off when you cancel it' },
      { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
    ]}
    onSave=${(v) => { store.put('subs', { ...s, ...v }); toast(s ? 'Saved' : 'Subscription added', 'good'); }}
    onDelete=${s && del('Delete this subscription?', '', () => store.del('subs', s.id))}
  />`);
}

const isUnits = (v) => v.kind === 'mf' || v.kind === 'stock';
const isFd = (v) => v.kind === 'fd';
const isValue = (v) => !isUnits(v) && !isFd(v);
// A bank account (savings or current): kept apart from investments, on Money → Bank accounts.
export function openBankForm(h = null) {
  openSheet((close) => html`<${FormView} id=${'bank-' + (h?.id || 'new')} title=${h ? 'Edit bank account' : 'Add a bank account'} close=${close}
    initial=${h || { kind: 'bank' }}
    fields=${[
      { k: 'bank', label: 'Bank', required: true, half: true, placeholder: 'e.g. HDFC Bank' },
      { k: 'account', label: 'Account number (last 4)', type: 'tel', half: true, hint: 'Bank texts with this ending keep the balance up to date' },
      { k: 'name', label: 'Name', half: true, placeholder: 'e.g. Salary account', hint: 'Leave empty to use the bank and ending' },
      { k: 'value', label: 'Balance', type: 'money', half: true },
      { k: 'asOf', label: 'Balance as of', type: 'date', half: true },
      { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
    ]}
    onSave=${(v) => {
      // Only the last digits are kept, whatever was typed.
      const account = String(v.account || '').replace(/\D/g, '').slice(-4) || undefined;
      const o = { ...h, ...v, kind: 'bank', account, source: h?.source || 'manual' };
      if (!String(v.name || '').trim()) o.name = `${v.bank || 'Bank account'}${account ? ' ••' + account : ''}`;
      const hasValue = o.value != null && o.value !== '';
      if (hasValue && !o.asOf) o.asOf = today();
      // A balance typed by hand is the newest one until the next bank text.
      if (hasValue && (v.value !== h?.value || v.asOf !== h?.asOf)) o.balFrom = 'manual';
      store.put('holdings', o);
      toast(h ? 'Saved' : 'Bank account added', 'good');
    }}
    onDelete=${h && del('Delete this bank account?', 'Its transactions stay in Spending. A new bank text for it adds it again.', () => { store.del('holdings', h.id); if (location.hash === '#bank-' + h.id) location.hash = '#money'; })}
  />`);
}

export function openHoldingForm(h = null, preset = {}) {
  if (h?.kind === 'bank' || preset.kind === 'bank') return openBankForm(h);
  openSheet((close) => html`<${FormView} id=${'hold-' + (h?.id || 'new')} title=${h ? 'Edit investment' : 'Add an investment'} close=${close}
    initial=${h || { kind: 'fd', ...preset }}
    fields=${[
      { k: 'kind', label: 'Type', type: 'select', required: true, half: true, options: HOLDING_KINDS.filter((k) => k.value !== 'bank') },
      { k: 'name', label: 'Name', required: true, half: true, placeholder: 'e.g. SBI fixed deposit' },
      { k: 'units', label: 'Units or shares', type: 'number', half: true, show: isUnits },
      { k: 'nav', label: 'Price per unit', type: 'money', half: true, show: isUnits },
      { k: 'principal', label: 'Amount deposited', type: 'money', half: true, show: isFd },
      { k: 'rate', label: 'Interest rate', type: 'percent', half: true, show: isFd },
      { k: 'start', label: 'Start date', type: 'date', half: true, show: isFd },
      { k: 'maturity', label: 'Maturity date', type: 'date', half: true, show: isFd },
      { k: 'bank', label: 'Bank', half: true, placeholder: 'e.g. HDFC Bank', show: (v) => v.kind === 'bank' },
      { k: 'account', label: 'Account number (last 4)', type: 'tel', half: true, show: (v) => v.kind === 'bank', hint: 'Bank texts with this ending keep the balance up to date' },
      { k: 'value', label: 'Current value', type: 'money', half: true, show: isValue },
      { k: 'asOf', label: 'Value as of', type: 'date', half: true, show: isValue },
      { k: 'cost', label: 'Amount invested', type: 'money', half: true, show: (v) => !isFd(v) && v.kind !== 'bank' && v.kind !== 'cash' },
      { k: 'isin', label: 'ISIN', half: true, show: isUnits, hint: 'Optional, helps update prices' },
      { k: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
    ]}
    onSave=${(v) => {
      const o = { ...h, ...v, source: h?.source || 'manual' };
      if (isValue(v) && !o.asOf && o.value != null && o.value !== '') o.asOf = today();
      // A balance typed by hand is the newest one until the next bank text.
      if (v.kind === 'bank' && (v.value !== h?.value || v.asOf !== h?.asOf)) o.balFrom = 'manual';
      if (isUnits(v) && o.units != null && o.nav != null) { o.value = o.units * o.nav; o.navDate = o.navDate || today(); }
      store.put('holdings', o);
      toast(h ? 'Saved' : 'Investment added', 'good');
    }}
    onDelete=${h && del('Delete this investment?', '', () => store.del('holdings', h.id))}
  />`);
}

export function openEpfForm(e = null) {
  openSheet((close) => html`<${FormView} id=${'epf-' + (e?.id || 'new')} title=${e ? 'Edit EPF account' : 'Add EPF balance'} close=${close}
    note="Copy these from your EPF passbook. Each employer has its own member ID."
    initial=${e || { asOf: today() }}
    fields=${[
      { k: 'establishment', label: 'Employer', half: true },
      { k: 'memberId', label: 'Member ID', half: true },
      { k: 'uan', label: 'UAN', type: 'tel', half: true },
      { k: 'asOf', label: 'Balance as of', type: 'date', half: true },
      { k: 'employee', label: 'Your share', type: 'money', half: true },
      { k: 'employer', label: "Employer's share", type: 'money', half: true },
      { k: 'pension', label: 'Pension (EPS)', type: 'money', half: true },
      { k: 'basic', label: 'Basic pay + DA a month', type: 'money', half: true, hint: 'Used to project growth' },
    ]}
    onSave=${(v) => { store.put('epf', { ...e, ...v, total: undefined, totalAsOf: undefined }); toast('EPF saved', 'good'); }}
    onDelete=${e && del('Delete this EPF account?', '', () => store.del('epf', e.id))}
  />`);
}

export function openOfferForm(o = null) {
  openSheet((close) => html`<${FormView} id=${'offer-' + (o?.id || 'new')} title=${o ? 'Edit offer' : 'Add an offer'} close=${close}
    initial=${o || { issuerId: store.all('cards')[0]?.issuerId || 'hdfc' }}
    fields=${[
      { k: 'issuerId', label: 'Bank', type: 'select', required: true, half: true, options: ISSUERS.map((i) => ({ value: i.id, label: i.name })) },
      { k: 'category', label: 'Spend type', type: 'select', half: true, options: SPEND_CATS.map((c) => ({ value: c.id, label: c.label })) },
      { k: 'title', label: 'Offer', required: true, placeholder: 'e.g. 10% off on Swiggy, up to ₹150' },
      { k: 'value', label: 'Benefit', half: true, placeholder: 'e.g. 10% off' },
      { k: 'validTill', label: 'Valid till', type: 'date', half: true },
      { k: 'url', label: 'Link', type: 'text', placeholder: 'https://' },
      { k: 'notes', label: 'Details', type: 'textarea', rows: 3 },
    ]}
    onSave=${(v) => {
      if (v.url && !/^https:\/\//i.test(v.url)) { toast('Links need to start with https://', 'bad'); return false; }
      store.put('offers', { ...o, ...v, issuer: issuerById(v.issuerId).name, source: o?.source || 'manual' });
      toast('Offer saved', 'good');
    }}
    onDelete=${o && del('Delete this offer?', '', () => store.del('offers', o.id))}
  />`);
}
