// Gmail through the viewer's own claude.ai Gmail connector (when Kosh runs as a Claude artifact).
// Tool names differ between connector versions, so the page asks the connector what it has and adapts.
import { use } from '../platform.js';
import { b64ToBytes } from '../util.js';
import { messagesIn, nextTokenIn, normalizeAny, blocksOf, shapeOf } from './msg.js';

export const SERVER = 'Gmail';
const SEARCH = ['search_threads', 'search_messages', 'search_gmail_messages', 'list_messages', 'list_threads'];
const READ = ['get_message', 'read_gmail_message', 'get_thread', 'read_gmail_thread'];
const DOWNLOAD = 'download_gmail_attachment';
export const DECLARED_TOOLS = [...SEARCH, ...READ, DOWNLOAD];

export const debug = { tools: [], searchTool: null, readTool: null, schemas: {}, shapes: {}, errors: [] };
const note = (where, e) => { debug.errors = [...debug.errors.slice(-6), `${where}: ${e?.code || ''} ${e?.message || e}`.trim()]; };

export async function gmailStatus() {
  const mcp = await use('mcp');
  if (!mcp) return { state: 'unavailable' };
  try {
    const r = await mcp.listTools(SERVER);
    const s = (r.servers || []).find((x) => x.server === SERVER);
    if (!s || !(s.tools || []).length) return { state: 'not_connected' };
    debug.tools = s.tools.map((t) => t.name);
    return { state: s.authStatus === 'connected' ? 'connected' : s.authStatus === 'needs_reauth' ? 'needs_reauth' : 'unknown', tools: debug.tools };
  } catch (e) {
    return { state: e?.code === 'server_not_connected' || e?.code === 'selection_required' ? 'not_connected' : e?.code === 'needs_reauth' ? 'needs_reauth' : 'error', error: e };
  }
}

async function schemaOf(mcp, tool) {
  if (debug.schemas[tool]) return debug.schemas[tool];
  try {
    const d = await mcp.describeTool(SERVER, tool);
    debug.schemas[tool] = d.inputSchema || null;
  } catch {
    return null; // not allowed yet: the first call asks the viewer, then this works
  }
  return debug.schemas[tool];
}
const props = (sc) => (sc && sc.properties ? Object.keys(sc.properties) : []);
const findProp = (sc, re) => props(sc).find((p) => re.test(p));
const BAD_INPUT = new Set(['bad_request', 'tool_error', 'transform_error']);
const NOT_THERE = new Set(['not_in_manifest', 'server_not_found']);

// Try tools in order until one answers; remember the one that worked.
async function callFirst(mcp, names, makeInput, key) {
  const order = debug[key] ? [debug[key], ...names.filter((n) => n !== debug[key])] : names;
  let lastErr = null;
  for (const name of order) {
    if (debug.tools.length && !debug.tools.includes(name)) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      const sc = await schemaOf(mcp, name);
      const input = makeInput(sc, name);
      if (!input) break;
      try {
        const res = await mcp.callTool(SERVER, name, input, { cache: false });
        debug[key] = name;
        if (!debug.shapes[name]) debug.shapes[name] = shapeOf(blocksOf(res)[0]);
        return res;
      } catch (e) {
        lastErr = e;
        note(name, e);
        if (['needs_reauth', 'not_granted', 'consent_required', 'blocked_by_policy', 'capability_disabled', 'rate_limited', 'server_not_connected', 'selection_required'].includes(e?.code)) throw e;
        if (NOT_THERE.has(e?.code)) break;
        if (BAD_INPUT.has(e?.code) && attempt === 0 && !debug.schemas[name]) continue; // schema may be readable now
        break;
      }
    }
  }
  throw lastErr || { code: 'unavailable', message: 'The Gmail connector has no search tool Kosh can use' };
}

export function gmailMcpProvider() {
  let mcp = null;
  const ready = async () => (mcp ||= await use('mcp'));
  return {
    id: 'gmail-mcp',
    label: 'Gmail (connected to Claude)',
    async search(q, max = 50) {
      await ready();
      if (!mcp) throw { code: 'unavailable', message: 'Connectors are not available here' };
      const out = [];
      let token = null;
      for (let page = 0; page < 5 && out.length < max; page++) {
        const res = await callFirst(mcp, SEARCH, (sc) => {
          const input = {};
          input[findProp(sc, /^(q|query|search_?query|search|searchquery)$/i) || 'query'] = q;
          const lim = findProp(sc, /^(max_?results|maxresults|limit|page_?size|pagesize|count|max)$/i);
          if (lim) input[lim] = Math.min(50, max - out.length);
          if (token) {
            const tk = findProp(sc, /page_?token|cursor|next/i);
            if (!tk) return null;
            input[tk] = token;
          }
          return input;
        }, 'searchTool');
        const items = messagesIn(res);
        for (const m of items) if (m.id && !out.some((x) => x.id === m.id)) out.push(m);
        token = nextTokenIn(res);
        if (!token || !items.length) break;
      }
      return out.slice(0, max);
    },
    async message(m0) {
      await ready();
      const res = await callFirst(mcp, READ, (sc, name) => {
        const thread = /thread/.test(name);
        const want = thread ? m0.threadId || m0.id : m0.id;
        const k = findProp(sc, thread ? /^(thread_?id|threadid|id)$/i : /^(message_?id|messageid|id)$/i) || (thread ? 'threadId' : 'messageId');
        return { [k]: want };
      }, 'readTool');
      const all = messagesIn(res);
      const m = all.find((x) => x.id === m0.id) || all[0] || normalizeAny(blocksOf(res)[0] || {});
      return { ...m0, ...Object.fromEntries(Object.entries(m).filter(([, v]) => v && (!Array.isArray(v) || v.length))) };
    },
    async attachment(m, a) {
      await ready();
      const call = (extra = {}) => mcp.callTool(SERVER, DOWNLOAD, { messageId: m.id, filename: a.filename, ...extra }, { cache: false });
      let res;
      try {
        res = await call();
      } catch (e) {
        // several attachments share this name: the error lists them as  0: "name.pdf" (...)
        const lines = String(e?.message || '').split('\n').map((l) => l.match(/^\s*(\d+):\s*"(.+?)"/)).filter(Boolean);
        const hits = lines.filter((x) => x[2] === a.filename);
        const hit = hits[Math.min(a.nth || 0, hits.length - 1)];
        if (e?.code !== 'tool_error' || !hit) { note(DOWNLOAD, e); throw e; }
        res = await call({ attachmentIndex: Number(hit[1]) });
      }
      const p = res.payload && typeof res.payload === 'object' ? res.payload : blocksOf(res).find((b) => b && b.content);
      if (!p || !p.content) throw { code: 'bad_reply', message: 'The attachment came back empty' };
      return b64ToBytes(p.content);
    },
  };
}
