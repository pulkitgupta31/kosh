// One bank account: its balance, and every money-in and money-out Kosh has for it from bank texts and alert
// e-mails, month by month. Tap a transaction for its details.
import { html, useState } from '../h.js';
import * as store from '../store.js';
import { Section, Row, List, Btn, Stat, Icon, openSheet, confirmBox, toast } from '../ui.js';
import { openBankForm } from '../forms.js';
import { accountTxns, findBankAccount, pairTransfers } from '../ingest.js';
import { TXN_CATS } from '../data/categories.js';
import { inr, fmtDate, fmtMonthYear, sum, today } from '../util.js';
import { PageHead, CAT_ICON } from './common.js';

const FROM = { text: 'a bank text', statement: 'a statement', manual: 'typed in' };
const SOURCE = { sms: 'Bank text', email: 'Alert e-mail', upload: 'File', paste: 'Pasted text' };
const known = (h) => h.value != null && h.value !== '' && !isNaN(h.value);
const PAGE = 100;

// The other side of a transfer between your own accounts, as a short name.
function otherSide(x) {
  const o = x.transferWith && store.get('spends', x.transferWith);
  if (!o) return null;
  const acc = findBankAccount(o.bank, o.last4);
  return acc ? acc.name : `${o.bank || 'account'}${o.last4 ? ' ••' + o.last4 : ''}`;
}
const label = (x) => (x.cat === 'transfer' ? (x.cr ? 'Transfer in' : 'Transfer out') : TXN_CATS[x.cat] || (x.cr ? 'Money in' : 'Other'));

// Months, newest first, each with its transactions and what came in and went out.
export function byMonth(txns) {
  const m = new Map();
  for (const x of txns) {
    const k = (x.date || '').slice(0, 7) || 'unknown';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return [...m.entries()].map(([month, list]) => ({
    month, list, in: sum(list.filter((x) => x.cr), (x) => x.amount), out: sum(list.filter((x) => !x.cr), (x) => x.amount),
  }));
}

function TxnSheet({ x, acc, close }) {
  const other = otherSide(x);
  const remove = async () => {
    if (!(await confirmBox({ title: x.cr ? 'Delete this money in?' : 'Delete this spend?', body: `${inr(x.amount, { dec: true })} ${x.cr ? 'from' : 'at'} ${x.desc}, ${fmtDate(x.date)}. Importing the same text again will not bring it back. The account's balance stays as it is.`, ok: 'Delete', danger: true }))) return;
    store.del('spends', x.id);
    pairTransfers();
    toast('Deleted', 'good');
    close();
  };
  return html`<div class="form">
    <div class="sheet-h"><h3>${x.desc}</h3><button type="button" class="icon-btn" aria-label="Close" onClick=${close}><${Icon} name="x" /></button></div>
    <div class="sheet-b">
      <div class="big-num ${x.cr ? 'tx-good' : ''}" style="margin:4px 0 12px">${x.cr ? '+' : '−'}${inr(x.amount, { dec: true })}</div>
      <dl class="kv">
        <dt>Date</dt><dd>${fmtDate(x.date, { year: true })}</dd>
        <dt>${x.cr ? 'From' : 'To'}</dt><dd>${x.desc}</dd>
        <dt>Type</dt><dd>${label(x)}</dd>
        ${other && html`<dt>${x.cr ? 'From your account' : 'To your account'}</dt><dd>${other}</dd>`}
        <dt>Account</dt><dd>${acc.name}</dd>
        <dt>Paid by</dt><dd>${x.via === 'upi' ? 'UPI' : x.via === 'atm' ? 'Cash withdrawal' : 'Bank transfer or debit'}</dd>
        <dt>Saved from</dt><dd>${SOURCE[x.source] || 'Bank text'}</dd>
      </dl>
    </div>
    <div class="sheet-f"><${Btn} icon="trash" onClick=${remove}>Delete</${Btn}><span class="grow"></span>
      <button type="button" class="btn ghost" onClick=${close}>Close</button></div>
  </div>`;
}

export function BankPage({ id }) {
  const [shown, setShown] = useState(PAGE);
  const acc = store.get('holdings', id);
  if (!acc || acc.kind !== 'bank') return html`<${PageHead} back=${{ href: '#money', label: 'Money' }} title="Account not found" /><p class="muted">It may have been deleted.</p>`;
  const txns = accountTxns(acc.id);
  const month = today().slice(0, 7);
  const thisMonth = txns.filter((x) => (x.date || '').startsWith(month));
  const months = byMonth(txns.slice(0, shown));
  const open = (x) => openSheet((close) => html`<${TxnSheet} x=${x} acc=${acc} close=${close} />`);
  return html`
    <${PageHead} back=${{ href: '#money', label: 'Money' }} title=${acc.name}
      sub=${[acc.bank && acc.name !== `${acc.bank} ••${acc.account}` ? acc.bank : null, acc.account && `Account ending ${acc.account}`].filter(Boolean).join(' · ')}
      acts=${html`<${Btn} icon="edit" onClick=${() => openBankForm(acc)}>Edit</${Btn}>`} />
    <div class="stats">
      <${Stat} label="Balance" value=${known(acc) ? inr(acc.value, { dec: true }) : 'Not known yet'}
        sub=${known(acc) ? [acc.asOf && `As of ${fmtDate(acc.asOf)}`, FROM[acc.balFrom] && `from ${FROM[acc.balFrom]}`].filter(Boolean).join(', ') : 'Tap Edit to type it, or wait for a text that shows it'} />
      <${Stat} label="In this month" value=${inr(sum(thisMonth.filter((x) => x.cr), (x) => x.amount))} tone="good" />
      <${Stat} label="Out this month" value=${inr(sum(thisMonth.filter((x) => !x.cr), (x) => x.amount))} />
    </div>
    ${txns.length === 0 && html`<p class="muted">No transactions for this account yet. They come from your bank's texts and alert e-mails.</p>`}
    ${months.map((m) => html`<${Section} key=${m.month} title=${m.month === 'unknown' ? 'No date' : fmtMonthYear(m.month + '-01')}
      sub=${[m.in && `${inr(m.in, { dec: true })} in`, m.out && `${inr(m.out, { dec: true })} out`].filter(Boolean).join(' · ')}>
      <${List}>${m.list.map((x) => html`<${Row} key=${x.id} icon=${CAT_ICON[x.cat] || (x.cr ? 'check' : 'tag')} title=${x.desc}
        sub=${[fmtDate(x.date), label(x), otherSide(x)].filter(Boolean).join(' · ')}
        right=${`${x.cr ? '+' : '−'}${inr(x.amount, { dec: true })}`} tone=${x.cr ? 'good' : undefined} onClick=${() => open(x)} />`)}</${List}>
    </${Section}>`)}
    ${txns.length > shown && html`<div class="dl"><${Btn} onClick=${() => setShown(shown + PAGE)}>Show older (${txns.length - shown} more)</${Btn}></div>`}`;
}
