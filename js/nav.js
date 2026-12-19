// Latest mutual fund prices from the free mfapi.in service. Only where the page may reach other sites
// (self-hosted); inside a Claude artifact prices update when you import a new CAS.
import * as store from './store.js';
import { inClaude } from './platform.js';
import { today } from './util.js';

export const navRefreshAvailable = () => !inClaude;

const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Price service answered ' + r.status);
  return r.json();
};
const parseDay = (d) => {
  const m = String(d || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : today();
};

export async function refreshNavs() {
  let n = 0;
  for (const h of store.all('holdings').filter((x) => x.kind === 'mf')) {
    try {
      let code = h.schemeCode;
      if (!code && h.isin) {
        const q = h.name.replace(/\b(direct|regular|plan|growth|option|fund|idcw|-)\b/gi, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 4).join(' ');
        const found = await get('https://api.mfapi.in/mf/search?q=' + encodeURIComponent(q));
        for (const f of (found || []).slice(0, 8)) {
          const j = await get(`https://api.mfapi.in/mf/${f.schemeCode}/latest`);
          if (j?.meta && (j.meta.isin_growth === h.isin || j.meta.isin_div_reinvestment === h.isin)) { code = f.schemeCode; break; }
        }
      }
      if (!code) continue;
      const j = await get(`https://api.mfapi.in/mf/${code}/latest`);
      const nav = Number(j?.data?.[0]?.nav);
      if (!nav) continue;
      store.put('holdings', { ...h, schemeCode: code, nav, navDate: parseDay(j.data[0].date), value: h.units * nav });
      n++;
    } catch {
      /* skip this fund */
    }
  }
  return n;
}
