// Settings: details that unlock statement PDFs (this device only), Claude, reminders, backup, mail sign-in, your data.
import { html, useState, useReducer } from '../h.js';
import * as store from '../store.js';
import { inClaude, local, saveFile, copyText } from '../platform.js';
import { Section, Btn, Icon, FormView, Field, FilePick, toast, openSheet, closeSheet, confirmBox } from '../ui.js';
import { getProfile, setProfile, candidates } from '../parse/passwords.js';
import { makeBackup, readBackup, isLocked } from '../backup.js';
import { clientIds, setClientIds } from '../mail/oauth.js';
import { bridge, setBridge, pingBridge, cleanUrl } from '../mail/imap-bridge.js';
import { CARDS, issuerById } from '../data/catalog.js';
import { errText } from '../util.js';
import { PageHead, CalendarButton } from './common.js';

const WHERE = {
  cloud: 'Saved privately in your Claude account. It opens on any device where you use this page, and nobody else can see it.',
  local: 'Saved in this browser on this device only. Make a backup now and then.',
  memory: 'Not saved: this viewer gives Kosh no storage, so everything goes when you close it. Make a backup before you leave.',
};
const LABEL = { cards: 'Cards', stmts: 'Card bills', subs: 'Subscriptions', policies: 'Policies', holdings: 'Investments', epf: 'EPF accounts', loans: 'Loans', offers: 'Offers', docs: 'Inbox items', mail: 'Mailboxes' };

function UnlockForm() {
  const p = getProfile();
  const kept = local.ok();
  const n = candidates({ profile: p, last4s: store.all('cards').map((c) => c.last4).filter(Boolean) }).length;
  const open = () => openSheet((close) => html`<${FormView} title="Unlock details" close=${close}
    note="Banks lock statement PDFs with a password made from these. Kosh tries the usual combinations on every PDF. They never leave this device."
    initial=${{ ...p, extra: (p.extra || []).join('\n') }}
    fields=${[
      { k: 'name', label: 'Name as on your cards', autocomplete: 'off', placeholder: 'e.g. Rahul Sharma' },
      { k: 'dob', label: 'Date of birth', type: 'date', half: true },
      { k: 'mobile', label: 'Mobile number', type: 'tel', half: true },
      { k: 'pan', label: 'PAN', half: true, placeholder: 'ABCDE1234F', hint: 'CAS and many bank PDFs open with it' },
      { k: 'extra', label: 'Other passwords you know', type: 'textarea', rows: 3, hint: 'One per line, tried first' },
    ]}
    onSave=${(v) => {
      const pan = String(v.pan || '').toUpperCase().replace(/\s/g, '');
      if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) { toast('A PAN looks like ABCDE1234F', 'bad'); return false; }
      setProfile({ name: v.name || '', dob: v.dob || '', mobile: v.mobile || '', pan, extra: String(v.extra || '').split('\n').map((s) => s.trim()).filter(Boolean) });
      toast('Saved on this device', 'good');
    }} />`);
  const filled = [p.name, p.dob, p.pan, p.mobile].filter(Boolean).length + ((p.extra || []).length ? 1 : 0);
  return html`<div class="panel">
    <p>${filled ? `Kosh tries ${n} likely passwords on every locked PDF.` : 'Add your details so Kosh can open password-protected statements by itself.'}</p>
    ${!kept && html`<p class="muted small">This viewer does not let Kosh keep them between visits, so you may need to add them again next time.</p>`}
    <div class="btns"><${Btn} kind=${filled ? 'ghost' : 'primary'} icon="lock" onClick=${open}>${filled ? 'Edit unlock details' : 'Add unlock details'}</${Btn}>
      ${filled > 0 && html`<${Btn} icon="trash" onClick=${async () => {
        if (await confirmBox({ title: 'Forget unlock details?', body: 'Locked PDFs will ask for their password again.', ok: 'Forget', danger: true })) { setProfile({ name: '', dob: '', pan: '', mobile: '', extra: [] }); local.del('pwHits'); toast('Forgotten', 'good'); }
      }}>Forget them</${Btn}>`}</div>
  </div>`;
}

function Toggle({ id, label, hint, on, set }) {
  return html`<label class="toggle-row" for=${id}><span><span class="lbl">${label}</span>${hint && html`<span class="hint">${hint}</span>`}</span>
    <input type="checkbox" class="toggle" id=${id} checked=${on} onChange=${(e) => set(e.target.checked)} /></label>`;
}

function Backup() {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { filename, data } = await makeBackup(pass);
      await saveFile(filename, data, 'application/json');
      toast(pass ? 'Locked backup ready. Keep the passphrase safe.' : 'Backup ready', 'good', 5000);
    } catch (e) { toast(errText(e), 'bad'); }
    setBusy(false);
  };
  const restore = async (files) => {
    try {
      const text = await files[0].text();
      let obj = null;
      try { obj = JSON.parse(text); } catch { throw new Error('This file is not a Kosh backup'); }
      if (isLocked(obj)) { openSheet(() => html`<${Unlock} text=${text} />`); return; }
      await apply(await readBackup(text));
    } catch (e) { toast(errText(e), 'bad'); }
  };
  return html`<div class="panel">
    <p>A backup is one file with everything Kosh knows. Lock it with a passphrase if you store it in the cloud or send it anywhere.</p>
    <div class="fields"><${Field} f=${{ k: 'bpass', label: 'Passphrase (optional)', type: 'password', autocomplete: 'new-password', hint: 'Without it, the file can never be opened' }} v=${pass} set=${setPass} /></div>
    <div class="dl"><${Btn} kind="primary" icon="download" busy=${busy} onClick=${save}>Download backup</${Btn}>
      <${FilePick} accept=".json,application/json" multiple=${false} onFiles=${restore}>Restore a backup</${FilePick}></div>
  </div>`;
}

async function apply(json) {
  if (store.isDemo()) { toast('Exit the sample data first', 'bad'); return; }
  if (!(await confirmBox({ title: 'Restore this backup?', body: 'Its records are added to what is here; records with the same ID are replaced.', ok: 'Restore' }))) return;
  const n = store.importAll(json);
  toast(`Restored ${n} records`, 'good');
}

function Unlock({ text }) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const json = await readBackup(text, pass); closeSheet(); await apply(json); } catch (e) { toast(errText(e), 'bad'); }
    setBusy(false);
  };
  return html`<div class="form">
    <div class="sheet-h"><h3>Locked backup</h3><button type="button" class="icon-btn" aria-label="Close" onClick=${closeSheet}><${Icon} name="x" /></button></div>
    <div class="sheet-b"><div class="fields"><${Field} f=${{ k: 'upass', label: 'Passphrase', type: 'password' }} v=${pass} set=${setPass} /></div></div>
    <div class="sheet-f"><span class="grow"></span><button type="button" class="btn ghost" onClick=${closeSheet}>Cancel</button>
      <${Btn} kind="primary" busy=${busy} disabled=${!pass} onClick=${go}>Open</${Btn}></div>
  </div>`;
}

function SignInApps() {
  const ids = clientIds();
  const uri = location.origin + location.pathname;
  const open = () => openSheet((close) => html`<${FormView} title="Mail sign-in apps" close=${close}
    note="Your own Google and Microsoft app IDs, so Kosh can ask you to sign in. The README walks through making them."
    initial=${ids}
    fields=${[
      { k: 'google', label: 'Google OAuth client ID', placeholder: '….apps.googleusercontent.com' },
      { k: 'microsoft', label: 'Microsoft application (client) ID', placeholder: '00000000-0000-0000-0000-000000000000' },
    ]}
    onSave=${(v) => { setClientIds({ google: v.google || '', microsoft: v.microsoft || '' }); toast('Saved on this device', 'good'); }} />`);
  return html`<div class="panel">
    <dl class="kv"><dt>Google</dt><dd>${ids.google ? 'Set' : 'Not set'}</dd><dt>Microsoft</dt><dd>${ids.microsoft ? 'Set' : 'Not set'}</dd></dl>
    <p class="small" style="margin:12px 0 4px">Redirect address to register with both:</p>
    <p class="pre" style="margin:0">${uri}</p>
    <div class="dl"><${Btn} kind="primary" icon="edit" onClick=${open}>Set app IDs</${Btn}><${Btn} icon="copy" onClick=${async () => toast((await copyText(uri)) ? 'Copied' : 'Copy it by hand', 'info')}>Copy address</${Btn}></div>
  </div>`;
}

function MailBridge() {
  const [, redraw] = useReducer((x) => x + 1, 0);
  const b = bridge();
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true);
    try { await pingBridge(); toast('The mail bridge works', 'good'); } catch (e) { toast(errText(e), 'bad', 6000); }
    setBusy(false);
  };
  const open = () => openSheet((close) => html`<${FormView} title="Mail bridge" close=${close}
    note="Your own copy of Kosh's mail bridge, deployed to Vercel, reads Yahoo, AOL and iCloud Mail for Kosh. The README walks through it. Both stay on this device."
    initial=${b}
    fields=${[
      { k: 'url', label: 'Bridge address', type: 'url', placeholder: 'https://your-kosh.vercel.app/api/imap', hint: 'https:// only' },
      { k: 'key', label: 'Bridge key', type: 'password', autocomplete: 'off', hint: 'The same KOSH_BRIDGE_KEY you set on Vercel' },
    ]}
    onSave=${(v) => {
      try { cleanUrl(v.url); } catch (e) { toast(errText(e), 'bad'); return false; }
      if (v.url && String(v.key || '').length < 16) { toast('The key is at least 16 characters', 'bad'); return false; }
      setBridge(v);
      redraw();
      toast('Saved on this device', 'good');
    }} />`);
  return html`<div class="panel">
    <p>Yahoo, AOL and iCloud Mail have no sign-in for web apps, so Kosh reads them through a small bridge you deploy yourself.</p>
    <dl class="kv"><dt>Address</dt><dd>${b.url || 'Not set'}</dd><dt>Key</dt><dd>${b.key ? 'Set' : 'Not set'}</dd></dl>
    <p class="small" style="margin:12px 0 4px">Allow this site on the bridge (KOSH_ALLOWED_ORIGINS):</p>
    <p class="pre" style="margin:0">${location.origin}</p>
    <div class="dl"><${Btn} kind="primary" icon="edit" onClick=${open}>${b.url ? 'Change bridge' : 'Set up bridge'}</${Btn}>
      ${b.url && b.key && html`<${Btn} icon="refresh" busy=${busy} onClick=${test}>Test it</${Btn}>`}</div>
  </div>`;
}

function Data() {
  const c = store.counts();
  const mode = store.status.mode;
  const wipe = async () => {
    if (store.isDemo()) { store.exitDemo(); location.hash = '#home'; return; }
    if (!(await confirmBox({ title: 'Delete everything?', body: 'Every card, bill, investment, loan, policy and Inbox item is deleted. This cannot be undone. Download a backup first if you might want it.', ok: 'Delete everything', danger: true }))) return;
    store.clearAll();
    toast('Everything is deleted', 'good');
    location.hash = '#home';
  };
  return html`<div class="panel">
    <p>${store.isDemo() ? 'You are looking at sample data. None of it is saved.' : WHERE[mode] || WHERE.memory}</p>
    <dl class="kv">${Object.entries(LABEL).filter(([k]) => c[k]).map(([k, l]) => html`<dt key=${k}>${l}</dt><dd>${c[k]}</dd>`)}</dl>
    <p class="muted small" style="margin:12px 0 0">Statement PDFs are never kept: Kosh saves what it reads from them. PDF unlock details and mail sign-ins stay on this device.</p>
    <div class="dl"><${Btn} icon="trash" kind="danger-ghost" onClick=${wipe}>${store.isDemo() ? 'Exit sample data' : 'Delete everything'}</${Btn}></div>
  </div>`;
}

export function Prefs() {
  const s = store.settings();
  const checked = CARDS.filter((x) => x.src);
  return html`
    <${PageHead} back=${{ href: '#home', label: 'Home' }} title="Settings" />
    <${Section} title="Unlock details" sub="Stay on this device"><${UnlockForm} /></${Section}>

    <${Section} title="Reading documents">
      <div class="panel">
        <${Toggle} id="auto-apply" label="Save what Kosh is sure about" hint="Off: every document waits in Inbox for you to check" on=${s.autoApply !== false} set=${(v) => store.setSettings({ autoApply: v })} />
        ${inClaude && html`<${Toggle} id="ai-auto2" label="Ask Claude about anything Kosh cannot read" hint="Sends that document's text to Claude, using your Claude plan" on=${!!s.aiAuto} set=${(v) => store.setSettings({ aiAuto: v })} />`}
        <label class="field" for="nm" style="margin-top:8px"><span class="lbl">Your first name</span>
          <div class="inp"><input id="nm" value=${s.name || ''} placeholder="Shown on Home" autocomplete="given-name" onChange=${(e) => store.setSettings({ name: e.target.value.trim() })} /></div></label>
      </div>
    </${Section}>

    <${Section} title="Reminders">
      <div class="panel">
        <p>One calendar file with every card bill, EMI, premium, renewal and maturity for the next 12 months, each with a reminder the evening before. Open it on your phone to add them to your calendar. Make a fresh one after big changes.</p>
        <${CalendarButton} small=${false} kind="primary" />
      </div>
    </${Section}>

    <${Section} title="Backup"><${Backup} /></${Section}>

    ${!inClaude && html`<${Section} title="Mail sign-in" sub="Self-hosted only"><${SignInApps} /></${Section}>`}
    ${!inClaude && html`<${Section} title="Yahoo, AOL and iCloud" sub="Self-hosted only"><${MailBridge} /></${Section}>`}

    <${Section} title="Your data"><${Data} /></${Section}>

    <${Section} title="About">
      <div class="panel small">
        <p>Kosh is a personal money tracker. It is not made by, or connected to, any bank, card company, insurer, EPFO or app. It reads documents you already receive; it cannot move money.</p>
        <p>Card reward rates come from each bank's own pages, checked in December 2026. Banks change them often, so tap <b>Reward rates</b> on a card to use your own.</p>
        <ul class="plain">${checked.map((x) => html`<li key=${x.id}><a href=${x.src} target="_blank" rel="noopener noreferrer">${issuerById(x.issuer).name} ${x.name}</a></li>`)}</ul>
        <p style="margin:10px 0 0">Built with Preact and htm (MIT and Apache-2.0) and PDF.js (Apache-2.0).</p>
      </div>
    </${Section}>`;
}
