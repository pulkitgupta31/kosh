// Sign-in for the self-hosted version: Google (token in the redirect) and Microsoft (PKCE code flow).
// Tokens stay on this device only.
import { local } from '../platform.js';
import { uid, bytesToB64 } from '../util.js';
import { gmailProfile } from './gmail-api.js';
import { outlookProfile } from './outlook-api.js';

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const MS_SCOPE = 'openid email offline_access https://graph.microsoft.com/Mail.Read';
const MS_BASE = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const redirectUri = () => location.origin + location.pathname;

export const accounts = () => local.get('accounts', []);
const saveAccounts = (list) => local.set('accounts', list);
export function removeAccount(id) {
  saveAccounts(accounts().filter((a) => a.id !== id));
}
export function upsertAccount(a) {
  const list = accounts();
  const i = list.findIndex((x) => x.provider === a.provider && x.email === a.email);
  if (i >= 0) list[i] = { ...list[i], ...a, id: list[i].id };
  else list.push({ ...a, id: a.id || 'a' + uid() });
  saveAccounts(list);
  return list.find((x) => x.provider === a.provider && x.email === a.email);
}
export const clientIds = () => local.get('clientIds', { google: '', microsoft: '' });
export const setClientIds = (v) => local.set('clientIds', v);

const b64url = (bytes) => bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = (n = 48) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export function startGoogle({ loginHint = '', silent = false, then = '' } = {}) {
  const id = clientIds().google;
  if (!id) throw new Error('Add your Google OAuth client ID in Settings first');
  const state = randomString(16);
  local.set('oauthPending', { state, provider: 'gmail', ret: location.hash || '#inbox', then, silent });
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({
    client_id: id, redirect_uri: redirectUri(), response_type: 'token', scope: GOOGLE_SCOPE, include_granted_scopes: 'true', state,
    prompt: silent ? 'none' : 'select_account', ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  location.assign(u.toString());
}

export async function startMicrosoft({ loginHint = '', then = '' } = {}) {
  const id = clientIds().microsoft;
  if (!id) throw new Error('Add your Microsoft application (client) ID in Settings first');
  const state = randomString(16);
  const verifier = randomString(48);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  local.set('oauthPending', { state, provider: 'outlook', verifier, ret: location.hash || '#inbox', then });
  const u = new URL(MS_BASE + '/authorize');
  u.search = new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'fragment', scope: MS_SCOPE, state,
    code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  location.assign(u.toString());
}

async function msToken(params) {
  const r = await fetch(MS_BASE + '/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientIds().microsoft, scope: MS_SCOPE, ...params }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description?.split('\r\n')[0] || 'Microsoft sign-in failed');
  return j;
}

// Call once at boot, before the router reads the hash. Returns {account, then} | {error} | null.
export async function handleRedirect() {
  const h = location.hash.slice(1);
  if (!/(^|&)(access_token|code|error)=/.test(h)) return null;
  const p = new URLSearchParams(h);
  const pending = local.get('oauthPending', null);
  local.del('oauthPending');
  const back = () => history.replaceState(null, '', location.pathname + (pending?.ret || '#inbox'));
  if (!pending || p.get('state') !== pending.state) { back(); return { error: 'Sign-in was interrupted. Try again.' }; }
  try {
    if (p.get('error')) throw new Error(p.get('error') === 'access_denied' ? 'Sign-in was cancelled' : p.get('error_description') || p.get('error'));
    let account;
    if (pending.provider === 'gmail') {
      const token = p.get('access_token');
      const prof = await gmailProfile(token);
      account = upsertAccount({ provider: 'gmail', email: prof.emailAddress, token, exp: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000 - 60000 });
    } else {
      const j = await msToken({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), code_verifier: pending.verifier });
      const prof = await outlookProfile(j.access_token);
      account = upsertAccount({ provider: 'outlook', email: prof.mail || prof.userPrincipalName, token: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 - 60000 });
    }
    back();
    return { account, then: pending.then };
  } catch (e) {
    back();
    return { error: e.message || 'Sign-in failed' };
  }
}

// A valid token, refreshing Microsoft tokens in place. Google tokens need a new sign-in (a redirect).
export async function tokenFor(account) {
  const a = accounts().find((x) => x.id === account.id) || account;
  if (a.token && a.exp > Date.now()) return a.token;
  if (a.provider === 'outlook' && a.refresh) {
    try {
      const j = await msToken({ grant_type: 'refresh_token', refresh_token: a.refresh });
      upsertAccount({ ...a, token: j.access_token, refresh: j.refresh_token || a.refresh, exp: Date.now() + (j.expires_in || 3600) * 1000 - 60000 });
      return j.access_token;
    } catch {
      upsertAccount({ ...a, refresh: null }); // expired (Microsoft gives browser apps about a day)
    }
  }
  throw { code: 'needs_reauth', message: `Sign in to ${a.email} again`, account: a };
}
export const tokenValid = (a) => (a.provider === 'imap' ? !!a.pass : !!(a.token && a.exp > Date.now()) || (a.provider === 'outlook' && !!a.refresh));
