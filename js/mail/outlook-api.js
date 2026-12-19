// Outlook / Microsoft 365 mail through Microsoft Graph (self-hosted Kosh).
import { toDay, htmlToText } from './msg.js';

const API = 'https://graph.microsoft.com/v1.0/me';

async function call(token, pathOrUrl, { raw = false, headers = {} } = {}) {
  const url = pathOrUrl.startsWith('https://') ? pathOrUrl : API + pathOrUrl;
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token, ...headers } });
  if (r.status === 401) throw { code: 'needs_reauth', message: 'Sign in to Outlook again' };
  if (r.status === 429) throw { code: 'rate_limited', message: 'Outlook asked us to slow down. Try again in a minute.' };
  if (!r.ok) throw { code: 'upstream_error', message: `Outlook answered ${r.status}` };
  return raw ? new Uint8Array(await r.arrayBuffer()) : r.json();
}

export async function outlookProfile(token) {
  return call(token, '?$select=mail,userPrincipalName,displayName');
}

const norm = (m) => ({
  id: m.id, threadId: m.conversationId, subject: m.subject || '', from: m.from?.emailAddress?.address || '',
  date: toDay(m.receivedDateTime), snippet: m.bodyPreview || '',
  body: m.body ? (m.body.contentType === 'html' ? htmlToText(m.body.content) : m.body.content) : '',
  attachments: [],
});

export function outlookProvider(account, getToken) {
  return {
    id: account.id,
    label: account.email,
    async search(kql, max = 50) {
      const token = await getToken(account);
      const out = [];
      let next = `/messages?$search=${encodeURIComponent(`"${kql.replace(/"/g, '\\"')}"`)}&$top=${Math.min(50, max)}&$select=id,subject,from,receivedDateTime,hasAttachments,bodyPreview,conversationId`;
      while (next && out.length < max) {
        const j = await call(token, next);
        for (const m of j.value || []) out.push({ ...norm(m), hasAttachments: m.hasAttachments });
        next = j['@odata.nextLink'] || null;
      }
      return out.slice(0, max);
    },
    async message(m0) {
      const token = await getToken(account);
      const m = norm(await call(token, `/messages/${m0.id}?$select=id,subject,from,receivedDateTime,body,bodyPreview,conversationId,hasAttachments`, { headers: { Prefer: 'outlook.body-content-type="text"' } }));
      if (m0.hasAttachments !== false) {
        const a = await call(token, `/messages/${m0.id}/attachments?$select=id,name,contentType,size`);
        m.attachments = (a.value || []).filter((x) => x['@odata.type'] !== '#microsoft.graph.itemAttachment')
          .map((x) => ({ filename: x.name, mimeType: x.contentType, size: x.size, attachmentId: x.id }));
      }
      return m;
    },
    async attachment(m, a) {
      const token = await getToken(account);
      return call(token, `/messages/${m.id}/attachments/${a.attachmentId}/$value`, { raw: true });
    },
  };
}
