// Small pieces shared by the pages.
import { html, useState, useEffect } from '../h.js';
import { Icon, Btn, toast } from '../ui.js';
import { saveFile } from '../platform.js';
import { buildICS } from '../ics.js';
import { errText } from '../util.js';

export function PageHead({ title, sub, acts, back }) {
  return html`${back && html`<a class="back" href=${back.href}><${Icon} name="chevL" size=${20} />${back.label}</a>`}
    <div class="page-h"><div class="t"><h1>${title}</h1>${sub && html`<p>${sub}</p>`}</div>${acts && html`<div class="acts">${acts}</div>`}</div>`;
}

export const CAT_ICON = {
  online: 'tag', amazon: 'tag', flipkart: 'tag', food: 'bolt', grocery: 'home', dining: 'heart', travel: 'plane', cabs: 'car', fuel: 'car',
  bills: 'file', upi: 'link', movies: 'eye', intl: 'external', other: 'card',
  groceries: 'home', shopping: 'tag', entertainment: 'eye', health: 'heart', education: 'file', insurance: 'shield', rent: 'home', emi: 'landmark',
  cash: 'wallet', fees: 'alert', investment: 'trend', transfer: 'link', payment: 'check',
};

export const STATE_TONE = { overdue: 'bad', today: 'warn', soon: 'warn', later: undefined, done: 'good' };

// "Add to calendar": a .ics file of every due date for the next year.
export function CalendarButton({ small = true, kind = 'ghost' }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const { text, count } = buildICS({ months: 12 });
      if (!count) { toast('Nothing with a due date yet', 'info'); return; }
      await saveFile('kosh-reminders.ics', text, 'text/calendar');
      toast(`Calendar file with ${count} reminders is ready`, 'good');
    } catch (e) {
      toast(errText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return html`<${Btn} icon="calendar" small=${small} kind=${kind} busy=${busy} onClick=${go}>Add to calendar</${Btn}>`;
}

export function useAsync(fn, deps = []) {
  const [st, setSt] = useState({ loading: true, value: null, error: null });
  useEffect(() => {
    let live = true;
    setSt((s) => ({ ...s, loading: true }));
    Promise.resolve().then(fn).then(
      (value) => live && setSt({ loading: false, value, error: null }),
      (error) => live && setSt({ loading: false, value: null, error }),
    );
    return () => { live = false; };
  }, deps);
  return st;
}
