// Shared components: layout pieces, sheets, dialogs, toasts, forms and charts.
import { html, useState, useEffect, useReducer, useRef, useMemo } from './h.js';
import { Icon } from './icons.js';
import { inr, pct, sum, clamp, toNum, uid, cls, fmtDate } from './util.js';
import { hot, pushSnapshot } from './hot.js';

export { Icon };

// ---------- overlay host: one sheet, one dialog, toasts, tooltip ----------
const ov = { sheet: null, dialog: null, toasts: [], subs: new Set() };
const oemit = () => ov.subs.forEach((f) => f());

export function openSheet(render, opts = {}) {
  ov.sheet = { render, id: uid(), wide: !!opts.wide };
  oemit();
}
export function closeSheet() {
  ov.sheet = null;
  oemit();
}
export function confirmBox({ title, body = '', ok = 'OK', cancel = 'Cancel', danger = false }) {
  return new Promise((res) => {
    ov.dialog = { title, body, ok, cancel, danger, res };
    oemit();
  });
}
export function toast(text, kind = 'info', ms = 3400) {
  const t = { id: uid(), text, kind };
  ov.toasts = [...ov.toasts.slice(-2), t];
  oemit();
  setTimeout(() => {
    ov.toasts = ov.toasts.filter((x) => x.id !== t.id);
    oemit();
  }, ms);
}

function useOverlay() {
  const [, f] = useReducer((x) => x + 1, 0);
  useEffect(() => {
    ov.subs.add(f);
    return () => ov.subs.delete(f);
  }, []);
}

export function Overlays() {
  useOverlay();
  const d = ov.dialog;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (ov.dialog) { ov.dialog.res(false); ov.dialog = null; oemit(); }
      else if (ov.sheet) closeSheet();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const answer = (v) => { d.res(v); ov.dialog = null; oemit(); };
  return html`
    ${ov.sheet && html`<div class="backdrop" onClick=${closeSheet}></div>
      <div class=${cls('sheet', ov.sheet.wide && 'wide')} role="dialog" aria-modal="true" key=${ov.sheet.id}>
        ${ov.sheet.render(closeSheet)}
      </div>`}
    ${d && html`<div class="backdrop top" onClick=${() => answer(false)}></div>
      <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
        <h3 id="dlg-t">${d.title}</h3>
        ${d.body && html`<p>${d.body}</p>`}
        <div class="row-end">
          <button class="btn ghost" onClick=${() => answer(false)}>${d.cancel}</button>
          <button class=${cls('btn', d.danger ? 'danger' : 'primary')} onClick=${() => answer(true)} autofocus>${d.ok}</button>
        </div>
      </div>`}
    <div class="toasts" aria-live="polite">
      ${ov.toasts.map((t) => html`<div class=${'toast ' + t.kind} key=${t.id}>
        <${Icon} name=${t.kind === 'bad' ? 'alert' : t.kind === 'good' ? 'check' : 'info'} size=${18} />${t.text}</div>`)}
    </div>
    <${TipLayer} />`;
}

// Tooltip for any element with data-tip (hover, keyboard focus, or tap).
function TipLayer() {
  const [tip, setTip] = useState(null);
  useEffect(() => {
    if (!tip) return;
    const t = setInterval(() => { if (!tip.el.isConnected) setTip(null); }, 400);
    return () => clearInterval(t);
  }, [tip]);
  useEffect(() => {
    const show = (el) => {
      const r = el.getBoundingClientRect();
      setTip({ el, text: el.dataset.tip, x: r.left + r.width / 2, y: r.top });
    };
    const hide = () => setTip(null);
    addEventListener('hashchange', hide);
    const over = (e) => { const el = e.target.closest?.('[data-tip]'); if (el) show(el); };
    const out = (e) => { if (e.target.closest?.('[data-tip]')) setTip(null); };
    const tap = (e) => { const el = e.target.closest?.('[data-tip]'); if (el && e.pointerType !== 'mouse') show(el); else if (!el) setTip(null); };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', out);
    document.addEventListener('focusin', over);
    document.addEventListener('focusout', out);
    document.addEventListener('pointerdown', tap);
    addEventListener('scroll', () => setTip(null), { passive: true, capture: true });
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
      document.removeEventListener('focusin', over);
      document.removeEventListener('focusout', out);
      document.removeEventListener('pointerdown', tap);
      removeEventListener('hashchange', hide);
    };
  }, []);
  if (!tip) return null;
  const x = clamp(tip.x, 90, innerWidth - 90);
  return html`<div class="tip" role="tooltip" style=${`left:${x}px;top:${Math.max(8, tip.y - 8)}px`}>${tip.text}</div>`;
}

// ---------- layout pieces ----------
export function Section({ title, action, children, sub, id }) {
  return html`<section class="sec" id=${id}>
    ${(title || action) && html`<div class="sec-h"><div><h2>${title}</h2>${sub && html`<p class="muted small">${sub}</p>`}</div>${action}</div>`}
    ${children}
  </section>`;
}

export function Row({ icon, iconTone, title, sub, right, rightSub, onClick, href, tone, chevron, children }) {
  const inner = html`
    ${icon && html`<span class=${cls('row-ic', iconTone && 'ic-' + iconTone)}><${Icon} name=${icon} size=${20} /></span>`}
    <span class="row-main"><span class="row-t">${title}</span>${sub && html`<span class="row-s">${sub}</span>`}${children}</span>
    ${(right != null || rightSub) && html`<span class="row-r"><span class=${cls('row-rt', tone && 'tx-' + tone)}>${right}</span>${rightSub && html`<span class="row-s">${rightSub}</span>`}</span>`}
    ${(chevron || href) && html`<${Icon} name="chevR" size=${18} class="row-chev" />`}`;
  if (href) return html`<a class="row" href=${href}>${inner}</a>`;
  if (onClick) return html`<button class="row" type="button" onClick=${onClick}>${inner}</button>`;
  return html`<div class="row">${inner}</div>`;
}

export const List = ({ children, class: c }) => html`<div class=${cls('list', c)}>${children}</div>`;

export function Empty({ icon = 'info', title, body, action }) {
  return html`<div class="empty">
    <span class="empty-ic"><${Icon} name=${icon} size=${26} /></span>
    <h3>${title}</h3>
    ${body && html`<p>${body}</p>`}
    ${action}
  </div>`;
}

export function Badge({ tone = 'neutral', icon, children }) {
  return html`<span class=${'badge b-' + tone}>${icon && html`<${Icon} name=${icon} size=${14} />`}${children}</span>`;
}

export function Stat({ label, value, sub, tone }) {
  return html`<div class="stat"><span class="stat-l">${label}</span><span class=${cls('stat-v', tone && 'tx-' + tone)}>${value}</span>${sub && html`<span class="stat-s">${sub}</span>`}</div>`;
}

export function Seg({ options, value, onChange, label }) {
  return html`<div class="seg-ctl" role="radiogroup" aria-label=${label}>
    ${options.map((o) => html`<button type="button" role="radio" aria-checked=${o.value === value} class=${o.value === value ? 'on' : ''} onClick=${() => onChange(o.value)}>${o.label}</button>`)}
  </div>`;
}

export function Chips({ options, value, onChange, label }) {
  return html`<div class="chips scroll" role="radiogroup" aria-label=${label}>
    ${options.map((o) => html`<button type="button" role="radio" aria-checked=${o.value === value} class=${cls('chip', o.value === value && 'on')} onClick=${() => onChange(o.value)}>${o.label}</button>`)}
  </div>`;
}

export function Btn({ icon, children, kind = 'ghost', onClick, disabled, type = 'button', small, busy, title }) {
  return html`<button type=${type} class=${cls('btn', kind, small && 'sm')} onClick=${onClick} disabled=${disabled || busy} title=${title}>
    ${busy ? html`<span class="spin"></span>` : icon && html`<${Icon} name=${icon} size=${18} />`}${children && html`<span>${children}</span>`}
  </button>`;
}

export const Spinner = () => html`<span class="spin" aria-label="Loading"></span>`;

export function Progress({ value, max, label }) {
  const p = max ? clamp((value / max) * 100, 0, 100) : 0;
  return html`<div class="prog"><div class="prog-l"><span>${label}</span><span class="muted">${max ? `${value}/${max}` : ''}</span></div>
    <div class="meter" style="--c:var(--s1)"><div style=${`width:${p}%`}></div></div></div>`;
}

// ---------- forms ----------
// field: {k, label, type: text|number|money|percent|day|date|select|textarea|toggle|password|email|tel, options, hint, required, half, show(v), placeholder}
export function FormView({ id, title, fields, initial = {}, onSave, onDelete, saveLabel = 'Save', note, close, extra }) {
  const start = () => {
    const d = id && hot.drafts[id];
    const base = { ...initial };
    for (const f of fields) if (base[f.k] == null && f.default != null) base[f.k] = f.default;
    return d ? { ...base, ...d } : base;
  };
  const [v, setV] = useState(start);
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, val) => {
    setV((o) => {
      const n = { ...o, [k]: val };
      if (id) {
        const draft = {};
        for (const f of fields) if (f.type !== 'password' && n[f.k] !== initial[f.k]) draft[f.k] = n[f.k];
        hot.drafts[id] = draft;
        pushSnapshot();
      }
      return n;
    });
  };
  const done = () => {
    if (id) { delete hot.drafts[id]; pushSnapshot(); }
    close?.();
  };
  const submit = async (e) => {
    e.preventDefault();
    const out = { ...initial };
    const errs = {};
    for (const f of fields) {
      if (f.show && !f.show(v)) continue;
      let val = v[f.k];
      if (['number', 'money', 'percent', 'day'].includes(f.type)) {
        val = toNum(val);
        if (val == null && v[f.k] !== '' && v[f.k] != null) errs[f.k] = 'Enter a number';
        if (f.type === 'day' && val != null && (val < 1 || val > 31)) errs[f.k] = 'Use 1 to 31';
      } else if (f.type === 'toggle') val = !!val;
      else if (typeof val === 'string') val = val.trim();
      if (f.required && (val == null || val === '')) errs[f.k] = 'Required';
      out[f.k] = val === '' ? null : val;
    }
    setErr(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await onSave(out);
      if (r !== false) done();
    } finally {
      setBusy(false);
    }
  };
  return html`<form class="form" onSubmit=${submit} noValidate>
    <div class="sheet-h"><h3>${title}</h3><button type="button" class="icon-btn" aria-label="Close" onClick=${done}><${Icon} name="x" /></button></div>
    <div class="sheet-b">
      ${note && html`<p class="muted small">${note}</p>`}
      <div class="fields">
        ${fields.filter((f) => !f.show || f.show(v)).map((f) => html`<${Field} key=${f.k} f=${f} v=${v[f.k]} set=${(x) => set(f.k, x)} err=${err[f.k]} />`)}
      </div>
      ${extra}
    </div>
    <div class="sheet-f">
      ${onDelete && html`<button type="button" class="btn danger-ghost" onClick=${async () => { if (await onDelete()) done(); }}><${Icon} name="trash" size=${18} /><span>Delete</span></button>`}
      <span class="grow"></span>
      <button type="button" class="btn ghost" onClick=${done}>Cancel</button>
      <button type="submit" class="btn primary" disabled=${busy}>${busy ? html`<span class="spin"></span>` : saveLabel}</button>
    </div>
  </form>`;
}

export function Field({ f, v, set, err }) {
  const id = 'f-' + f.k;
  const common = { id, name: f.k, 'aria-invalid': err ? 'true' : undefined, placeholder: f.placeholder || '' };
  let input;
  if (f.type === 'select') {
    input = html`<select ...${common} value=${v ?? ''} onChange=${(e) => set(e.target.value)}>
      ${!f.required && html`<option value="">${f.placeholder || '—'}</option>`}
      ${f.options.map((o) => (typeof o === 'string' ? html`<option value=${o}>${o}</option>` : html`<option value=${o.value}>${o.label}</option>`))}
    </select>`;
  } else if (f.type === 'textarea') {
    input = html`<textarea ...${common} rows=${f.rows || 4} value=${v ?? ''} onInput=${(e) => set(e.target.value)}></textarea>`;
  } else if (f.type === 'toggle') {
    return html`<label class="toggle-row ${f.half ? 'half' : ''}" for=${id}>
      <span><span class="lbl">${f.label}</span>${f.hint && html`<span class="hint">${f.hint}</span>`}</span>
      <input type="checkbox" class="toggle" id=${id} checked=${!!v} onChange=${(e) => set(e.target.checked)} />
    </label>`;
  } else {
    const t = { money: 'text', number: 'text', percent: 'text', day: 'text' }[f.type] || f.type || 'text';
    const mode = { money: 'decimal', number: 'decimal', percent: 'decimal', day: 'numeric', tel: 'tel', email: 'email' }[f.type];
    input = html`<div class=${cls('inp', f.type === 'money' && 'pre', f.type === 'percent' && 'post')}>
      <input ...${common} type=${t} inputmode=${mode} autocomplete=${f.autocomplete || 'off'} value=${v ?? ''} onInput=${(e) => set(e.target.value)} />
    </div>`;
  }
  return html`<label class=${cls('field', f.half && 'half')} for=${id}>
    <span class="lbl">${f.label}${f.required ? '' : ''}</span>
    ${input}
    ${err ? html`<span class="err">${err}</span>` : f.hint && html`<span class="hint">${f.hint}</span>`}
  </label>`;
}

// ---------- charts (single-series = slot 1; identity never by colour alone) ----------
export function TableView({ cols, rows, label = 'Show as table' }) {
  return html`<details class="tv"><summary>${label}</summary>
    <div class="scroll"><table><thead><tr>${cols.map((c) => html`<th>${c}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr>${r.map((x) => html`<td>${x}</td>`)}</tr>`)}</tbody></table></div></details>`;
}

// Ranked horizontal bars, value at the tip.
export function Bars({ rows, fmt = (x) => inr(x), max, onPick, table = true, colLabel = 'Amount' }) {
  const m = max ?? (Math.max(0, ...rows.map((r) => r.value)) || 1);
  const total = sum(rows, (r) => r.value) || 1;
  return html`<div class="bars">
    ${rows.map((r) => html`<div class=${cls('bar-row', onPick && 'pick')} key=${r.key || r.label} tabindex="0"
        data-tip=${`${r.label}: ${fmt(r.value)} · ${pct((r.value / total) * 100, 0)} of total${r.tip ? ' · ' + r.tip : ''}`}
        onClick=${onPick ? () => onPick(r) : undefined}>
      <div class="bar-top"><span class="bar-l">${r.label}</span><span class="bar-v">${fmt(r.value)}</span></div>
      <div class="bar-track"><div class="bar-fill" style=${`width:${Math.max(1.5, (r.value / m) * 100)}%`}></div></div>
    </div>`)}
  </div>
  ${table && html`<${TableView} cols=${['Item', colLabel, 'Share']} rows=${rows.map((r) => [r.label, fmt(r.value), pct((r.value / total) * 100)])} />`}`;
}

// Columns over time; values printed only on the latest and the highest column.
export function Columns({ points, fmt = (x, c) => inr(x, { compact: c }), height = 150, colLabel = 'Amount' }) {
  const max = Math.max(0, ...points.map((p) => p.value)) || 1;
  const n = points.length, last = n - 1;
  const every = Math.max(1, Math.ceil(n / 7)); // at most ~7 axis labels
  let hi = 0;
  points.forEach((p, i) => { if (p.value > points[hi].value) hi = i; });
  const side = (i) => (n <= 8 ? 'c' : i < n / 2 ? 'l' : 'r');
  return html`<div class="cols" style=${`--h:${height}px`}>
    <div class="cols-plot">
      ${points.map((p, i) => {
        const h = Math.max(p.value > 0 ? 2 : 0, (p.value / max) * 100);
        return html`<div class="col" key=${p.key || p.label} tabindex="0" data-tip=${`${p.label}: ${fmt(p.value, false)}${p.tip ? ' · ' + p.tip : ''}`}>
          ${(i === last || i === hi) && p.value > 0 && html`<span class=${'col-v ' + side(i)} style=${`bottom:calc(${h}% + 4px)`}>${fmt(p.value, true)}</span>`}
          <div class=${cls('col-bar', p.muted && 'muted')} style=${`height:${h}%`}></div>
        </div>`;
      })}
    </div>
    <div class="cols-x">${points.map((p, i) => html`<span key=${i}>${i % every === 0 || (i === last && last % every >= every / 2) ? p.label : ''}</span>`)}</div>
  </div>
  <${TableView} cols=${['Period', colLabel]} rows=${points.map((p) => [p.label, fmt(p.value, false)])} />`;
}

// One whole split into parts (<= 6). Share printed inside when the block is wide enough.
export function SegBar({ parts, fmt = (x) => inr(x, { compact: true }) }) {
  const vis = parts.filter((p) => p.value > 0);
  const total = sum(vis, (p) => p.value) || 1;
  return html`<div class="segbar" role="img" aria-label=${vis.map((p) => `${p.label} ${fmt(p.value)} (${pct((p.value / total) * 100, 0)})`).join(', ')}>
    ${vis.map((p) => {
      const share = (p.value / total) * 100;
      return html`<div class="segbar-b" key=${p.label} tabindex="0" style=${`flex:${p.value} 1 0;background:${p.color}`}
        data-tip=${`${p.label}: ${fmt(p.value)} · ${pct(share, 0)}`}>
        ${share >= 14 && html`<span style=${`color:${p.ink || '#fff'}`}>${Math.round(share)}%</span>`}
      </div>`;
    })}
  </div>
  <ul class="legend">${vis.map((p) => html`<li key=${p.label}><i style=${`background:${p.color}`}></i><span>${p.label}</span><b>${fmt(p.value)}</b></li>`)}</ul>
  <${TableView} cols=${['Part', 'Amount', 'Share']} rows=${vis.map((p) => [p.label, inr(p.value), pct((p.value / total) * 100)])} />`;
}

export function Meter({ value, max = 100, tone = 'accent', label }) {
  const p = max ? clamp((value / max) * 100, 0, 100) : 0;
  const c = { accent: 'var(--s1)', warn: 'var(--warn)', bad: 'var(--bad)', good: 'var(--good)' }[tone] || tone;
  return html`<div class="meter" role="meter" aria-label=${label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(p)} style=${`--c:${c}`}>
    <div style=${`width:${p}%`}></div></div>`;
}
export const utilTone = (p) => (p >= 60 ? 'bad' : p >= 30 ? 'warn' : 'accent');

// Credit-card face: issuer colour, no logos.
export function CardArt({ card, issuerColor, sub, href, compact }) {
  const color = card.color || issuerColor || '#2b3a4a';
  const body = html`
    <div class="ca-top"><span>${card.issuer || 'Card'}</span><span class="ca-net">${card.network || ''}</span></div>
    <div class="ca-name">${card.name || 'Credit card'}</div>
    <div class="ca-bot"><span>${sub || ''}</span><span class="ca-num">•• ${card.last4 || '····'}</span></div>`;
  const style = `--cc:${color}`;
  return href
    ? html`<a class=${cls('cardart', compact && 'compact')} style=${style} href=${href}>${body}</a>`
    : html`<div class=${cls('cardart', compact && 'compact')} style=${style}>${body}</div>`;
}

export function DateText({ d }) {
  return html`<span>${fmtDate(d)}</span>`;
}

// Hidden file input wrapper used for imports.
export function FilePick({ accept = '.pdf,application/pdf', multiple = true, onFiles, children, kind = 'ghost', icon = 'upload' }) {
  const ref = useRef();
  return html`<span>
    <input ref=${ref} type="file" accept=${accept} multiple=${multiple} class="sr" onChange=${(e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) onFiles(fs); }} />
    <${Btn} kind=${kind} icon=${icon} onClick=${() => ref.current.click()}>${children}</${Btn}>
  </span>`;
}

export function useTick(ms = 60000) {
  const [, f] = useReducer((x) => x + 1, 0);
  useEffect(() => {
    const t = setInterval(f, ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function useMemoOnce(f) {
  return useMemo(f, []);
}
