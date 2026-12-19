// Gmail REST API with an OAuth token (self-hosted Kosh, one provider per signed-in account).
import { b64ToBytes } from '../util.js';
import { fromGmailApi } from './msg.js';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

async function call(token, path, params = {}) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 401 || r.status === 403) throw { code: 'needs_reauth', message: 'Sign in to Gmail again' };
  if (r.status === 429) throw { code: 'rate_limited', message: 'Gmail asked us to slow down. Try again in a minute.' };
  if (!r.ok) throw { code: 'upstream_error', message: `Gmail answered ${r.status}` };
  return r.json();
}

export async function gmailProfile(token) {
  return call(token, '/profile');
}

export function gmailApiProvider(account, getToken) {
  return {
    id: account.id,
    label: account.email,
    async search(q, max = 50) {
      const token = await getToken(account);
      const out = [];
      let pageToken = null;
      do {
        const j = await call(token, '/messages', { q, maxResults: Math.min(100, max - out.length), pageToken });
        for (const m of j.messages || []) out.push({ id: m.id, threadId: m.threadId });
        pageToken = j.nextPageToken;
      } while (pageToken && out.length < max);
      return out;
    },
    async message(m0) {
      const token = await getToken(account);
      return fromGmailApi(await call(token, `/messages/${m0.id}`, { format: 'full' }));
    },
    async attachment(m, a) {
      const token = await getToken(account);
      const j = await call(token, `/messages/${m.id}/attachments/${a.attachmentId}`);
      return b64ToBytes(j.data);
    },
  };
}
