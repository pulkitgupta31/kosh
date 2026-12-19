// Inbox: where documents come in. Gmail (through Claude's connector, or your own sign-in when self-hosted),
// PDFs you pick or drop, and pasted text. Anything Kosh is unsure about waits here for a quick check.
import { html, useState, useEffect, useReducer } from '../h.js';
import * as store from '../store.js';
import { inClaude, use } from '../platform.js';
import { Section, Row, List, Btn, Badge, Icon, FilePick, Progress, FormView, Field, Spinner, toast, openSheet, closeSheet, confirmBox } from '../ui.js';
import { sync, onSync, syncAll } from '../mail/sync.js';
import { gmailStatus, debug as mcpDebug } from '../mail/gmail-mcp.js';
import { accounts, startGoogle, startMicrosoft, removeAccount, clientIds, tokenValid, upsertAccount } from '../mail/oauth.js';
import { SERVICES, serviceName, bridgeReady, checkMailbox } from '../mail/imap-bridge.js';
import { importFile, importText, importBankTexts, importBankTextsFile, unlock, aiRead, saveReviewed, ignoreDoc, undoDoc, forgetDoc, canReopen } from '../importer.js';
import { splitMessages, parseBankSms } from '../parse/sms.js';
import { checkTexts, textsLine, lastCheck } from '../sms-inbox.js';
import { TXN_CATS } from '../data/categories.js';
import { parseText } from '../parse/index.js';
import { KIND_LABEL } from '../parse/detect.js';
import { canApply, pairTransfers } from '../ingest.js';
import { POLICY_TYPES } from '../data/categories.js';
import { SPEND_CATS } from '../data/catalog.js';
import { CYCLE_OPTS, FREQ_OPTS, LOAN_TYPES } from '../forms.js';
import { inr, fmtDate, ago, errText, by, sum, today } from '../util.js';
import { PageHead, useAsync } from './common.js';

const SOURCE = { email: 'from e-mail', upload: 'file', paste: 'pasted', sms: 'bank texts', share: 'shared from iPhone' };
const PENDING = ['locked', 'review', 'failed'];
const DONE = ['applied', 'ignored', 'undone'];
const WHERE = { cc: (a) => '#card-' + (a.find((x) => x.col === 'cards')?.id || ''), cas: () => '#invest', epf: () => '#epf', insurance: () => '#insurance', loan: (a) => '#loan-' + (a.find((x) => x.col === 'loans')?.id || ''), sub: () => '#subs', offer: () => '#offers', bank: () => '#invest' };

const STOP_TEXT = {
  needs_reauth: 'Gmail needs you to sign in again. Reconnect it in Claude\u2019s connector settings, then look again.',
  not_granted: 'Kosh was not allowed to read Gmail. Tap Look for statements and allow it when Claude asks.',
  consent_required: 'Allow Kosh to use Gmail when Claude asks, then look again.',
  server_not_connected: 'Gmail is not connected to Claude yet. Add the Gmail connector in Claude, then look again.',
  selection_required: 'Choose which Gmail connector Kosh should use when Claude asks.',
  rate_limited: 'Gmail is busy right now. Wait a minute and look again.',
  blocked_by_policy: 'Your organisation does not allow this connector here.',
  capability_disabled: 'Connectors are turned off for this page.',
};
// The connector texts are about Claude's Gmail connector; self-hosted, each mailbox says what went wrong itself.
const stopText = (s) => (inClaude && STOP_TEXT[s.code]) || `${s.provider}: ${s.message}`;

const signIn = (a) => (a.provider === 'outlook' ? startMicrosoft({ loginHint: a.email })
  : a.provider === 'imap' ? addImap({ service: a.service, email: a.email })
  : startGoogle({ loginHint: a.email }));
const signInLabel = (a) => (a.provider === 'imap' ? `New app password for ${a.email}` : `Sign in to ${a.email}`);
const providerName = (a) => (a.provider === 'outlook' ? 'Outlook' : a.provider === 'imap' ? serviceName(a) : 'Gmail');

// Yahoo, AOL and iCloud: an app password, checked through the mail bridge before it is kept on this device.
const mailboxWatchers = new Set(); // the mailbox list redraws when one is added from a sheet
function addImap(initial = {}) {
  openSheet((close) => html`<${FormView} title=${initial.email ? 'New app password' : 'Add Yahoo, AOL or iCloud'} close=${close} saveLabel="Check and add"
    note="Kosh reads this mailbox through your mail bridge with an app password, never your main password. The app password stays on this device."
    initial=${{ service: 'yahoo', ...initial }}
    fields=${[
      { k: 'service', label: 'Mail service', type: 'select', required: true, options: Object.entries(SERVICES).map(([value, s]) => ({ value, label: s.label })) },
      { k: 'email', label: 'E-mail address', type: 'email', required: true, autocomplete: 'email', placeholder: 'you@yahoo.com' },
      { k: 'pass', label: 'App password', type: 'password', required: true, autocomplete: 'off', hint: Object.values(SERVICES).map((s) => `${s.short}: ${s.passwordHelp.split(' → ').slice(1).join(' → ')}`).join('. ') },
    ]}
    onSave=${async (v) => {
      const email = String(v.email || '').toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter the whole e-mail address', 'bad'); return false; }
      const pass = String(v.pass || '').replace(/\s+/g, '');
      try {
        await checkMailbox({ service: v.service, email, pass });
      } catch (e) {
        toast(errText(e), 'bad', 6000);
        return false;
      }
      upsertAccount({ provider: 'imap', service: v.service, email, pass });
      mailboxWatchers.forEach((f) => f());
      toast(`${email} added`, 'good');
    }} />`);
}

function useSync() {
  const [, f] = useReducer((x) => x + 1, 0);
  useEffect(() => onSync(f), []);
  return sync;
}

// ---------- mail ----------
function SyncResult({ r }) {
  if (!r) return null;
  const parts = [`${r.messages} new e-mail${r.messages === 1 ? '' : 's'} checked`];
  if (r.saved) parts.push(`${r.saved} saved`);
  if (r.review) parts.push(`${r.review} to check`);
  if (r.locked) parts.push(`${r.locked} locked`);
  return html`<div class=${'note' + (r.stopped ? ' warn' : '')} role="status" style="margin:12px 0 0">
    <${Icon} name=${r.stopped ? 'alert' : 'check'} />
    <div><p>${r.stopped ? stopText(r.stopped) : parts.join(' · ')}</p>
      ${r.stopped?.account && html`<${Btn} small onClick=${() => signIn(r.stopped.account)}>${signInLabel(r.stopped.account)}</${Btn}>`}
      ${r.errors.length > 0 && html`<details class="more"><summary>${r.errors.length} could not be read</summary>
        <ul class="plain small">${r.errors.slice(0, 20).map((e, i) => html`<li key=${i}>${e}</li>`)}</ul></details>`}
    </div>
  </div>`;
}

function SyncProgress({ s }) {
  if (!s.running) return null;
  const p = s.progress;
  return html`<div style="margin-top:12px">${p ? html`<${Progress} label=${`${p.step} (${p.qi} of ${p.qn})`} value=${p.done} max=${p.total} />` : html`<p class="muted"><${Spinner} /> Starting…</p>`}</div>`;
}

function AiToggle() {
  const on = !!store.settings().aiAuto;
  return html`<label class="toggle-row" for="ai-auto" style="margin-top:8px">
    <span><span class="lbl">Ask Claude about anything Kosh cannot read</span>
      <span class="hint">Sends that document's text to Claude, using your Claude plan. Off: those wait here for you.</span></span>
    <input type="checkbox" class="toggle" id="ai-auto" checked=${on} onChange=${(e) => store.setSettings({ aiAuto: e.target.checked })} />
  </label>`;
}

function ClaudeMail() {
  const s = useSync();
  const [check, setCheck] = useState(0);
  const st = useAsync(() => gmailStatus(), [check, s.running]);
  const ms = store.get('mail', 'gmail-mcp');
  const state = st.value?.state;
  const run = (full) => syncAll({ full, ai: !!store.settings().aiAuto });
  const canRun = !s.running && state !== 'unavailable';
  return html`<div class="panel">
    <div class="sec-h" style="margin:0"><div><h3>Gmail</h3>
      <p class="muted small">${st.loading ? 'Checking the connector…'
        : state === 'connected' || state === 'unknown' ? (ms?.lastSync ? `Last looked ${ago(ms.lastSync)}` : 'Connected through Claude. Not searched yet.')
        : state === 'needs_reauth' ? 'Needs you to sign in again'
        : state === 'unavailable' ? 'Connectors are not available in this viewer'
        : state === 'error' ? errText(st.value.error) : 'Not connected yet'}</p></div>
      ${state === 'connected' ? html`<${Badge} tone="good" icon="check">Connected</${Badge}>` : state === 'needs_reauth' ? html`<${Badge} tone="warn" icon="alert">Sign in again</${Badge}>` : null}
    </div>
    ${(state === 'not_connected' || state === 'error') && html`<ol class="steps" style="margin-top:14px">
      <li><span>In Claude, open <b>Settings</b>, then <b>Connectors</b>, and connect <b>Gmail</b>.</span></li>
      <li><span>Come back here and tap <b>Look for statements</b>. Claude asks once whether Kosh may use Gmail.</span></li>
    </ol>`}
    ${state === 'needs_reauth' && html`<p style="margin-top:12px">Reconnect Gmail in Claude's connector settings, then tap Check again.</p>`}
    <div class="dl">
      <${Btn} kind="primary" icon="search" busy=${s.running} disabled=${!canRun} onClick=${() => run(false)}>Look for statements</${Btn}>
      ${state !== 'connected' && !st.loading && html`<${Btn} icon="refresh" onClick=${() => setCheck((x) => x + 1)}>Check again</${Btn}>`}
    </div>
    <${SyncProgress} s=${s} />
    ${!s.running && html`<${SyncResult} r=${s.result} />`}
    <${AiToggle} />
    <details class="more"><summary>More</summary>
      <p class="small">Kosh searches for card statements, CAS, EPF, insurance, loan and subscription e-mails from the last 12 months the first time, then only newer mail.</p>
      <${Btn} small icon="refresh" disabled=${!canRun} onClick=${() => run(true)}>Search the last 12 months again</${Btn}>
      <${Debug} />
    </details>
  </div>
  <div class="panel">
    <h3 style="margin-bottom:6px">More than one mailbox?</h3>
    <p>Claude connects one Gmail. In each of your other mailboxes, add a rule that forwards mail from your banks, card issuers, insurers, CAMS, KFintech and EPFO to that Gmail. Forwarded statements are found here like any other.</p>
    <p class="muted small" style="margin:0">The self-hosted version of Kosh signs in to several Gmail and Outlook accounts directly. Ask Claude for its files.</p>
  </div>`;
}

function OwnMail() {
  const s = useSync();
  const [, f] = useReducer((x) => x + 1, 0);
  useEffect(() => { mailboxWatchers.add(f); return () => mailboxWatchers.delete(f); }, []);
  const list = accounts();
  const ids = clientIds();
  const go = (fn) => { try { fn(); } catch (e) { toast(errText(e), 'bad', 5000); } };
  const remove = async (a) => {
    if (!(await confirmBox({ title: `Remove ${a.email}?`, body: 'Kosh stops reading it. Records already saved stay.', ok: 'Remove', danger: true }))) return;
    removeAccount(a.id);
    store.del('mail', a.id);
    f();
  };
  return html`<div class="panel">
    <h3 style="margin-bottom:10px">Mailboxes</h3>
    ${list.length ? html`<div class="list" style="box-shadow:none;margin:0 -16px;border-radius:0">${list.map((a) => {
      const ms = store.get('mail', a.id);
      const ok = tokenValid(a);
      return html`<div class="row" key=${a.id}>
        <span class="row-ic ic-teal"><${Icon} name="mail" /></span>
        <span class="row-main"><span class="row-t">${a.email}</span>
          <span class="row-s">${providerName(a)} · ${ms?.lastSync ? `looked ${ago(ms.lastSync)}` : 'not searched yet'}${ok ? '' : ' · sign in again'}</span></span>
        ${!ok && html`<${Btn} small onClick=${() => go(() => signIn(a))}>Sign in</${Btn}>`}
        <button class="icon-btn" aria-label=${`Remove ${a.email}`} onClick=${() => remove(a)}><${Icon} name="trash" size=${18} /></button>
      </div>`;
    })}</div>` : html`<p class="muted">Sign in to each mailbox that gets your statements. Kosh only reads mail; it never sends or deletes.</p>`}
    <div class="dl">
      ${list.length > 0 && html`<${Btn} kind="primary" icon="search" busy=${s.running} onClick=${() => syncAll()}>Look for statements</${Btn}>`}
      <${Btn} icon="plus" disabled=${!ids.google} onClick=${() => go(() => startGoogle())}>Add Gmail</${Btn}>
      <${Btn} icon="plus" disabled=${!ids.microsoft} onClick=${() => go(() => startMicrosoft())}>Add Outlook</${Btn}>
      <${Btn} icon="plus" disabled=${!bridgeReady()} onClick=${() => addImap()}>Add Yahoo</${Btn}>
    </div>
    ${(!ids.google || !ids.microsoft) && html`<p class="muted small" style="margin:10px 0 0">To add ${!ids.google && !ids.microsoft ? 'mailboxes' : !ids.google ? 'Gmail' : 'Outlook'}, put your own sign-in app ID in <a href="#prefs">Settings</a> first. The README explains the five-minute setup.</p>`}
    ${!bridgeReady() && html`<p class="muted small" style="margin:10px 0 0">Yahoo, AOL and iCloud Mail need your own mail bridge. Set it up in <a href="#prefs">Settings</a>; the README explains how.</p>`}
    <p class="muted small" style="margin:10px 0 0">Google signs Kosh out after an hour and Microsoft after about a day; tap Sign in when it asks.</p>
    <${SyncProgress} s=${s} />
    ${!s.running && html`<${SyncResult} r=${s.result} />`}
  </div>`;
}

function Debug() {
  const d = mcpDebug;
  return html`<details class="more"><summary>Connector details</summary>
    <div class="small">
      <p>Tools the connector offers: ${d.tools.join(', ') || 'not listed yet'}</p>
      <p>Searching with ${d.searchTool || '—'}, reading with ${d.readTool || '—'}</p>
      ${Object.keys(d.shapes).length > 0 && html`<pre class="pre">${JSON.stringify(d.shapes, null, 1)}</pre>`}
      ${d.errors.length > 0 && html`<p style="margin-top:8px">Recent errors</p><pre class="pre">${d.errors.join('\n')}</pre>`}
    </div></details>`;
}

// ---------- files & pasted text ----------
async function importMany(files) {
  const n = { applied: 0, review: 0, locked: 0, failed: 0, same: 0 };
  let last = null;
  for (const f of files) {
    try {
      const { doc, skipped } = await importFile(f);
      if (skipped) n.same++;
      else n[doc.status] = (n[doc.status] || 0) + 1;
      last = doc;
    } catch (e) {
      n.failed++;
      toast(`${f.name}: ${errText(e)}`, 'bad', 5000);
    }
  }
  if (files.length === 1 && last) {
    if (last.status === 'applied') toast(last.summary, 'good', 5000);
    else if (PENDING.includes(last.status)) openDoc(last.id);
    return;
  }
  const parts = [n.applied && `${n.applied} saved`, n.review && `${n.review} to check`, n.locked && `${n.locked} locked`, n.failed && `${n.failed} could not be read`, n.same && `${n.same} already here`].filter(Boolean);
  toast(parts.join(' · ') || 'Nothing new', n.applied ? 'good' : 'info', 5000);
}

function Drop({ onFiles, busy }) {
  const [over, setOver] = useState(false);
  return html`<div class=${'drop' + (over ? ' over' : '')}
      onDragOver=${(e) => { e.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)}
      onDrop=${(e) => { e.preventDefault(); setOver(false); const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) onFiles(fs); }}>
    <p style="margin:0 0 10px;color:var(--ink);font-weight:600">${busy ? 'Reading…' : 'Drop statement PDFs here'}</p>
    <div class="btns" style="justify-content:center">
      <${FilePick} kind="primary" onFiles=${onFiles}>Choose PDFs</${FilePick}>
      <${Btn} icon="file" onClick=${openPaste}>Paste text</${Btn}>
    </div>
    <p class="small" style="margin:10px 0 0">Card statements, CAS, EPF passbook, policy schedules, loan statements. Kosh reads them in this page and keeps what it finds, never the file.</p>
  </div>`;
}

function PasteSheet({ close }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const first = text.trim().split('\n')[0].slice(0, 80);
      // Several bank texts pasted together are read one by one.
      const msgs = splitMessages(text);
      if (msgs.length > 1 && msgs.filter((m) => parseBankSms(m.text, m)).length > 1) {
        const r = await importBankTexts(text, { name: 'Pasted bank texts' });
        toast(bankTextsToast(r), r.doc ? 'good' : 'info', 6000);
        if (r.doc) close();
        setBusy(false);
        return;
      }
      const res = await importText(text, { source: 'paste', name: 'Pasted text', subject: first });
      const d = res?.doc;
      if (d?.status === 'applied') { toast(d.summary, 'good', 5000); close(); }
      else if (d) openDoc(d.id);
    } catch (e) {
      toast(errText(e), 'bad');
    }
    setBusy(false);
  };
  return html`<div class="form">
    <div class="sheet-h"><h3>Paste text</h3><button type="button" class="icon-btn" aria-label="Close" onClick=${close}><${Icon} name="x" /></button></div>
    <div class="sheet-b">
      <p class="muted small">An e-mail, an SMS from your bank or EPFO, a receipt, or text copied from a statement.</p>
      <label class="field" for="paste-t"><span class="lbl">Text</span>
        <textarea id="paste-t" class="input" rows="9" value=${text} onInput=${(e) => setText(e.target.value)}></textarea></label>
    </div>
    <div class="sheet-f"><span class="grow"></span><button type="button" class="btn ghost" onClick=${close}>Cancel</button>
      <${Btn} kind="primary" busy=${busy} disabled=${!text.trim()} onClick=${go}>Read it</${Btn}></div>
  </div>`;
}
const openPaste = () => openSheet((close) => html`<${PasteSheet} close=${close} />`);

// ---------- bank texts (the iPhone Shortcut's file) ----------
function bankTextsToast(r) {
  const parts = [r.doc && r.doc.summary.replace(/ from bank texts$/, ' added'), r.same && `${r.same} already here`,
    r.other && `${r.other} not bank alert${r.other === 1 ? '' : 's'}`, r.failed && `${r.failed} could not be saved`].filter(Boolean);
  return parts.join(' · ') || 'No texts in this file';
}

function BankTexts() {
  const [busy, setBusy] = useState(false);
  const spends = store.all('spends').sort(by((x) => x.date || '', -1));
  const month = today().slice(0, 7);
  const thisMonth = spends.filter((x) => (x.date || '').startsWith(month) && !x.cr && x.cat !== 'transfer');
  const accounts = store.all('holdings').filter((h) => h.kind === 'bank' && (h.balFrom === 'text' || (h.source === 'sms' && h.value == null))).sort(by((h) => h.asOf || '', -1));
  const pick = async (files) => {
    setBusy(true);
    try { toast(bankTextsToast(await importBankTextsFile(files[0])), 'good', 6000); } catch (e) { toast(errText(e), 'bad', 6000); }
    setBusy(false);
  };
  const [checking, setChecking] = useState(false);
  const fromBridge = !inClaude && bridgeReady();
  const last = fromBridge ? lastCheck() : null;
  const check = async () => {
    setChecking(true);
    try {
      const r = await checkTexts();
      toast(textsLine(r) || 'No new bank texts', textsLine(r) ? 'good' : 'info', 5000);
    } catch (e) {
      toast(errText(e), 'bad', 6000);
    }
    setChecking(false);
  };
  const remove = async (x) => {
    const what = x.cr ? `${inr(x.amount, { dec: true })} from ${x.desc}` : `${inr(x.amount, { dec: true })} at ${x.desc}`;
    if (!(await confirmBox({ title: x.cr ? 'Delete this money in?' : 'Delete this spend?', body: `${what}, ${fmtDate(x.date)}. Importing the same text again will not bring it back. Account balances stay as they are.`, ok: 'Delete', danger: true }))) return;
    store.del('spends', x.id);
    pairTransfers();
  };
  const sub = (x) => [fmtDate(x.date), x.cat === 'transfer' ? (x.cr ? 'Transfer in' : 'Transfer out') : x.cr ? 'Money in' : TXN_CATS[x.cat] || 'Other',
    x.last4 ? `${x.via === 'card' ? 'card' : x.bank || 'account'} ••${x.last4}` : x.bank].filter(Boolean).join(' · ');
  return html`<div class="panel">
    <p style="margin-top:0">Card spends, UPI payments, money in, account balances and card bills from your bank's texts. On iPhone, a Shortcut sends each bank text to your bridge, and Kosh collects the new ones whenever you open it. The Shortcut can also save them to a file in iCloud Drive, which you can choose here (the steps are in Kosh's README). Kosh skips texts it already has.</p>
    ${fromBridge && html`<p class="muted small">${!last ? 'Texts from your bridge: not checked yet.'
      : last.ok ? `Texts from your bridge: checked ${ago(last.at)}${last.added ? `, ${last.added} new` : ''}.`
      : `Texts from your bridge: ${last.message}`}</p>`}
    <div class="btns">
      ${fromBridge && html`<${Btn} kind="primary" icon="refresh" busy=${checking} onClick=${check}>Check for new texts</${Btn}>`}
      <${FilePick} kind=${fromBridge ? undefined : 'primary'} icon="file" accept=".txt,text/plain" multiple=${false} onFiles=${pick}>${busy ? 'Reading…' : 'Import texts file'}</${FilePick}>
      <${Btn} icon="file" onClick=${openPaste}>Paste texts</${Btn}>
    </div>
    ${accounts.length > 0 && html`<div class="hr"></div>
      <p class="muted small">Account balances from the latest texts</p>
      <${List}>${accounts.map((h) => html`<${Row} key=${h.id} icon="landmark" title=${h.name} sub=${h.value == null ? 'Balance not known yet' : `As of ${fmtDate(h.asOf)}`} right=${h.value == null ? '' : inr(h.value, { dec: true })} href=${'#bank-' + h.id} />`)}</${List}>`}
    ${spends.length > 0 && html`<div class="hr"></div>
      <p class="muted small">${thisMonth.length} spent this month, ${inr(sum(thisMonth, (x) => x.amount))}. Tap one to delete it.</p>
      <${List}>${spends.slice(0, 8).map((x) => html`<${Row} key=${x.id} icon=${x.cat === 'transfer' ? 'link' : x.cr ? 'trend' : 'tag'} title=${x.desc}
        sub=${sub(x)} right=${`${x.cr ? '+' : ''}${inr(x.amount, { dec: true })}`} onClick=${() => remove(x)} />`)}</${List}>`}
  </div>`;
}

// ---------- one document ----------
const F = (k, label, o = {}) => ({ k, label, half: true, ...o });
const REVIEW = {
  cc: [F('issuer', 'Bank', { required: true }), F('cardName', 'Card'), F('last4', 'Last 4 digits', { type: 'tel' }), F('statementDate', 'Statement date', { type: 'date', required: true }),
    F('dueDate', 'Due date', { type: 'date', required: true }), F('totalDue', 'Total due', { type: 'money', required: true }), F('minDue', 'Minimum due', { type: 'money' }), F('creditLimit', 'Credit limit', { type: 'money' })],
  cas: [F('source', 'From'), F('asOf', 'As of', { type: 'date' })],
  epf: [F('establishment', 'Employer'), F('memberId', 'Member ID'), F('uan', 'UAN', { type: 'tel' }), F('asOf', 'As of', { type: 'date' }), F('employee', 'Your share', { type: 'money' }),
    F('employer', "Employer's share", { type: 'money' }), F('pension', 'Pension (EPS)', { type: 'money' })],
  epfSms: [F('total', 'Balance', { type: 'money', required: true }), F('uan', 'UAN')],
  insurance: [F('insurer', 'Insurer'), F('type', 'Type', { type: 'select', options: POLICY_TYPES, required: true }), F('plan', 'Plan'), F('policyNo', 'Policy number'),
    F('sumInsured', 'Cover', { type: 'money' }), F('premium', 'Premium', { type: 'money' }), F('frequency', 'Premium paid', { type: 'select', options: FREQ_OPTS }),
    F('nextDue', 'Next premium due', { type: 'date' }), F('end', 'Cover ends', { type: 'date' })],
  loan: [F('lender', 'Lender'), F('type', 'Type', { type: 'select', options: LOAN_TYPES, required: true }), F('account', 'Account'), F('principal', 'Loan amount', { type: 'money' }),
    F('outstanding', 'Balance', { type: 'money' }), F('rate', 'Interest rate', { type: 'percent' }), F('emi', 'EMI', { type: 'money' }), F('tenure', 'Tenure in months', { type: 'number' }),
    F('nextDue', 'Next EMI', { type: 'date' })],
  sub: [F('name', 'Name', { required: true }), F('amount', 'Amount', { type: 'money', required: true }), F('cycle', 'Billed', { type: 'select', options: CYCLE_OPTS, required: true }),
    F('date', 'Charged on', { type: 'date' }), F('nextRenewal', 'Next renewal', { type: 'date' })],
  offer: [F('issuer', 'Bank'), F('title', 'Offer', { required: true, half: false }), F('value', 'Benefit'), F('validTill', 'Valid till', { type: 'date' }),
    F('category', 'Spend type', { type: 'select', options: SPEND_CATS.map((c) => ({ value: c.id, label: c.label })) })],
  bank: [F('bank', 'Bank'), F('account', 'Account (last 4)'), F('closing', 'Balance', { type: 'money', required: true }), F('asOf', 'As of', { type: 'date' })],
  credit: [F('desc', 'From', { required: true }), F('amount', 'Amount', { type: 'money', required: true }), F('date', 'Date', { type: 'date', required: true }),
    F('bank', 'Bank'), F('last4', 'Account (last 4)', { type: 'tel', required: true }), F('balance', 'Balance after', { type: 'money' })],
  balance: [F('bank', 'Bank'), F('last4', 'Account (last 4)', { type: 'tel', required: true }), F('balance', 'Balance', { type: 'money', required: true }), F('date', 'As of', { type: 'date' })],
  spend: [F('desc', 'Paid to', { required: true }), F('amount', 'Amount', { type: 'money', required: true }), F('date', 'Date', { type: 'date', required: true }),
    F('cat', 'Category', { type: 'select', options: Object.entries(TXN_CATS).map(([value, label]) => ({ value, label })) }), F('last4', 'Card or account (last 4)', { type: 'tel' })],
};
const KINDS = ['cc', 'cas', 'epf', 'insurance', 'loan', 'sub', 'offer', 'bank'];

function useClaude() {
  const [can, setCan] = useState(false);
  useEffect(() => { let live = true; use('sample').then((s) => live && setCan(!!s)); return () => { live = false; }; }, []);
  return can;
}

function SheetFrame({ title, children, foot }) {
  return html`<div class="form">
    <div class="sheet-h"><h3>${title}</h3><button type="button" class="icon-btn" aria-label="Close" onClick=${closeSheet}><${Icon} name="x" /></button></div>
    <div class="sheet-b">${children}</div>
    ${foot && html`<div class="sheet-f">${foot}</div>`}
  </div>`;
}

function Meta({ doc }) {
  const kind = doc.kind && doc.kind !== 'unknown' ? KIND_LABEL[doc.kind] : doc.status === 'locked' ? 'Locked PDF' : 'Document';
  return html`<p class="muted small">${[kind, SOURCE[doc.source], doc.from, fmtDate(doc.date, { year: true })].filter(Boolean).join(' · ')}</p>`;
}

function DocSheet({ id }) {
  const doc = store.get('docs', id);
  const canAi = useClaude();
  const [busy, setBusy] = useState(null);
  const [pw, setPw] = useState('');
  if (!doc) return html`<${SheetFrame} title="Document"><p>This document is no longer here.</p></${SheetFrame}>`;
  const run = (what, f) => async () => {
    setBusy(what);
    try { await f(); } catch (e) { toast(errText(e), 'bad', 6000); }
    setBusy(null);
  };
  const askClaude = run('ai', async () => {
    const d = await aiRead(id);
    if (d.status === 'applied') { toast(d.summary, 'good', 5000); closeSheet(); }
    else toast('Claude read it. Check the details and save.', 'info');
  });
  const reopenable = !!doc.text || canReopen(doc);
  const aiBtn = canAi && reopenable && html`<${Btn} icon="sparkle" busy=${busy === 'ai'} onClick=${askClaude}>Read with Claude</${Btn}>`;
  const forget = () => { forgetDoc(id); closeSheet(); };

  if (doc.status === 'locked') {
    const unlockIt = run('pw', async () => {
      const d = await unlock(id, pw);
      setPw('');
      if (d.status === 'applied') { toast(d.summary, 'good', 5000); closeSheet(); }
    });
    const repick = async (files) => {
      setBusy('pick');
      try {
        const { doc: nd } = await importFile(files[0]);
        if (nd.id !== id) forgetDoc(id);
        if (nd.status === 'applied') { toast(nd.summary, 'good', 5000); closeSheet(); } else openDoc(nd.id);
      } catch (e) { toast(errText(e), 'bad'); }
      setBusy(null);
    };
    return html`<${SheetFrame} title=${doc.name} foot=${html`<button type="button" class="btn danger-ghost" onClick=${forget}><${Icon} name="trash" size=${18} /><span>Remove</span></button><span class="grow"></span>
        ${canReopen(doc) && html`<${Btn} kind="primary" icon="lock" busy=${busy === 'pw'} disabled=${!pw} onClick=${unlockIt}>Unlock</${Btn}>`}`}>
      <${Meta} doc=${doc} />
      <p>This PDF has a password. ${doc.tried ? `Kosh tried ${doc.tried} likely ones from your unlock details.` : ''}</p>
      ${canReopen(doc) ? html`<div class="fields"><${Field} f=${{ k: 'pdfpw', label: 'Password', type: 'password', autocomplete: 'off' }} v=${pw} set=${setPw} /></div>`
        : html`<p>Choose the file again to unlock it.</p><${FilePick} onFiles=${repick}>${busy === 'pick' ? 'Reading…' : 'Choose file'}</${FilePick}>`}
      <p class="muted small" style="margin-top:12px">Most statements open with a mix of your name, date of birth, PAN, mobile or card digits. Add yours in <a href="#prefs" onClick=${closeSheet}>Settings</a> and Kosh tries them on every PDF. The password that works is remembered on this device for that sender.</p>
    </${SheetFrame}>`;
  }

  if (doc.status === 'review' && doc.result && canApply(doc.result)) {
    const r = doc.result;
    const fields = r.kind === 'epf' && r.fromSms ? REVIEW.epfSms : REVIEW[r.kind];
    return html`<${FormView} id=${'rev-' + id} title=${`Check: ${KIND_LABEL[r.kind]}`} close=${closeSheet} initial=${r} fields=${fields} saveLabel="Save"
      note=${`${doc.name} · ${[SOURCE[doc.source], fmtDate(doc.date, { year: true })].filter(Boolean).join(' · ')}. Fix anything that looks wrong, then save.`}
      onSave=${(v) => {
        try { const d = saveReviewed(id, { ...r, ...v, kind: r.kind }); toast(d.summary, 'good', 5000); } catch (e) { toast(errText(e), 'bad'); return false; }
      }}
      extra=${html`
        ${r.kind === 'cas' && (r.holdings || []).length > 0 && html`<div class="hr"></div><p><b>${r.holdings.length} holdings</b>, ${inr(r.totalValue ?? r.holdings.reduce((a, h) => a + (h.value || 0), 0))}</p>
          <ul class="plain small">${r.holdings.slice(0, 8).map((h, i) => html`<li key=${i}>${h.name}: ${inr(h.value)}</li>`)}</ul>`}
        ${r.kind === 'cc' && (r.txns || []).length > 0 && html`<p class="muted small" style="margin-top:10px">${r.txns.length} transactions will be saved with it.</p>`}
        <div class="hr"></div>
        <div class="btns">${aiBtn}<${Btn} icon="x" onClick=${() => { ignoreDoc(id); closeSheet(); }}>Ignore</${Btn}></div>`} />`;
  }

  if (doc.status === 'review' || doc.status === 'failed') {
    const asKind = (k) => {
      const r = parseText(doc.text, { kind: k, subject: doc.subject, from: doc.from, filename: doc.filename });
      const res = canApply(r) ? r : { kind: k, confidence: 0 };
      store.put('docs', { ...doc, kind: k, result: res });
    };
    return html`<${SheetFrame} title=${doc.name} foot=${html`<button type="button" class="btn danger-ghost" onClick=${forget}><${Icon} name="trash" size=${18} /><span>Remove</span></button><span class="grow"></span>
        <${Btn} onClick=${() => { ignoreDoc(id); closeSheet(); }}>Ignore</${Btn}>`}>
      <${Meta} doc=${doc} />
      <p>${doc.status === 'failed' ? `Kosh could not read this: ${doc.error || 'unknown problem'}.` : 'Kosh could not tell what this is.'}</p>
      ${doc.text && html`<label class="field" for="as-kind" style="margin:10px 0"><span class="lbl">It is a…</span>
        <select id="as-kind" class="input" value="" onChange=${(e) => e.target.value && asKind(e.target.value)}>
          <option value="">Choose</option>${KINDS.map((k) => html`<option value=${k}>${KIND_LABEL[k]}</option>`)}</select>
        <span class="hint">Kosh reads it again as that, and you fill in anything it missed.</span></label>`}
      ${aiBtn ? html`<div class="btns">${aiBtn}</div>` : !canAi ? null : html`<p class="muted small">Choose the file again to have Claude read it.</p>`}
      ${doc.text && html`<details class="more"><summary>Text Kosh found</summary><pre class="pre">${doc.text.slice(0, 4000)}</pre></details>`}
    </${SheetFrame}>`;
  }

  // applied, ignored, undone, skipped
  const undo = async () => {
    if (!(await confirmBox({ title: 'Undo this import?', body: 'Records it created are deleted. Records it only updated keep their new values.', ok: 'Undo', danger: true }))) return;
    const n = undoDoc(id);
    toast(n ? `Removed ${n} record${n === 1 ? '' : 's'}` : 'Nothing to remove', 'good');
  };
  const where = doc.status === 'applied' && WHERE[doc.kind] ? WHERE[doc.kind](doc.appliedTo || []) : null;
  return html`<${SheetFrame} title=${doc.name} foot=${html`<button type="button" class="btn danger-ghost" onClick=${forget}><${Icon} name="trash" size=${18} /><span>Remove from list</span></button><span class="grow"></span>
      ${doc.status === 'applied' && (doc.appliedTo || []).length > 0 && html`<${Btn} icon="refresh" onClick=${undo}>Undo</${Btn}>`}
      ${where && !where.endsWith('-') && html`<a class="btn primary" href=${where} onClick=${closeSheet}>Open</a>`}`}>
    <${Meta} doc=${doc} />
    <p>${doc.status === 'applied' ? doc.summary : doc.status === 'ignored' ? 'You chose to ignore this.' : doc.status === 'undone' ? 'This import was undone.' : 'Kosh did not find a statement, policy or receipt in this e-mail.'}</p>
    ${doc.unlocked && html`<p class="muted small">Unlocked with your saved details.</p>`}
  </${SheetFrame}>`;
}
export const openDoc = (id) => openSheet(() => html`<${DocSheet} id=${id} key=${id} />`);

// ---------- the page ----------
const STATUS_ROW = {
  locked: { icon: 'lock', tone: 'warn', sub: 'Locked with a password' },
  review: { icon: 'eye', tone: 'teal', sub: 'Check before saving' },
  failed: { icon: 'alert', tone: 'bad', sub: 'Could not be read' },
  applied: { icon: 'check', tone: 'good' },
  ignored: { icon: 'x', tone: undefined, sub: 'Ignored' },
  undone: { icon: 'refresh', tone: undefined, sub: 'Undone' },
};

export function Inbox() {
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const docs = store.all('docs').sort(by((d) => d.updatedAt || 0, -1));
  const pending = docs.filter((d) => PENDING.includes(d.status));
  const done = docs.filter((d) => DONE.includes(d.status));
  const skipped = docs.filter((d) => d.status === 'skipped').length;
  const onFiles = async (files) => { setBusy(true); try { await importMany(files); } finally { setBusy(false); } };
  const row = (d) => {
    const s = STATUS_ROW[d.status] || STATUS_ROW.review;
    const sub = d.status === 'applied' ? [KIND_LABEL[d.kind], SOURCE[d.source], fmtDate(d.date)].filter(Boolean).join(' · ')
      : [d.status === 'review' && d.kind && d.kind !== 'unknown' ? `Check: ${KIND_LABEL[d.kind]}` : s.sub, SOURCE[d.source], fmtDate(d.date)].filter(Boolean).join(' · ');
    return html`<${Row} key=${d.id} icon=${s.icon} iconTone=${s.tone} title=${d.status === 'applied' ? d.summary || d.name : d.name} sub=${sub} onClick=${() => openDoc(d.id)} chevron />`;
  };
  return html`
    <${PageHead} title="Inbox" sub="Statements, policies and receipts from your e-mail and files"
      acts=${html`<${FilePick} onFiles=${onFiles}>${busy ? 'Reading…' : 'Import PDF'}</${FilePick}>`} />
    ${pending.length > 0 && html`<${Section} title="Needs a look" sub=${`${pending.length} waiting`}><${List}>${pending.map(row)}</${List}></${Section}>`}
    <${Section} title="E-mail">${inClaude ? html`<${ClaudeMail} />` : html`<${OwnMail} />`}</${Section}>
    <${Section} title="Files"><${Drop} onFiles=${onFiles} busy=${busy} /></${Section}>
    <${Section} title="Bank texts"><${BankTexts} /></${Section}>
    ${done.length > 0 && html`<${Section} title="Done" sub="Tap one to see it or undo it">
      <${List}>${(all ? done : done.slice(0, 25)).map(row)}</${List}>
      ${done.length > 25 && !all && html`<div class="dl"><${Btn} small onClick=${() => setAll(true)}>Show all ${done.length}</${Btn}></div>`}
    </${Section}>`}
    ${skipped > 0 && html`<p class="muted small">${skipped} e-mail${skipped === 1 ? '' : 's'} had nothing Kosh could use and were skipped.</p>`}`;
}
