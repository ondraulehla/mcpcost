/**
 * The probe for a server of the MCP revision 2026-07-28, which has no initialize: the client asks server/discover and
 * then tools/list, each as one POST with the protocol version in a header and in params._meta.
 *
 * The SDK of this package (1.x) has the revisions to 2025-11-25 only, so its initialize gets "unsupported protocol
 * version" from such a server, or the SDK refuses the version in the answer. On 2026-12-21 the board had about 100
 * remote servers in that state: alive, and with no tool count. Four of five of a sample gave a full answer to the two
 * requests below. This file sends them with fetch, with no SDK.
 */
import type { ProbeResult } from './types.js';
import type { RawTool } from './core.js';

export const MODERN_VERSION = '2026-07-28';
const META = 'io.modelcontextprotocol/';
/** A body above this size is not read: a tool list of that size is a fault of the server. */
const MAX_BODY = 8_000_000;

export interface ModernOptions {
  timeoutMs: number;
  /** The fetch of the probe: it sets the User-Agent and the time limit of one request. */
  fetch: typeof fetch;
  headers?: Record<string, string>;
  clientVersion: string;
}

/**
 * The legacy result says that the server is of a newer revision, or that it wants the headers or the _meta of one:
 * the two statuses of core.ts for a protocol version, the error codes -32020 (header) and -32022 (version) of the
 * revision 2026-07-28, or the name of a header or of a _meta key of that revision in the error text.
 */
export function wantsModern(result: Pick<ProbeResult, 'status' | 'error'>): boolean {
  if (result.status === 'ok') return false;
  if (result.status === 'newer_protocol' || result.status === 'unsupported_version') return true;
  return /-3202[02]\b|io\.modelcontextprotocol\/protocolVersion|mcp-method|mcp-protocol-version/i.test(result.error ?? '');
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The JSON-RPC message with this id in a body that is JSON or an event stream. */
function messageOf(text: string, type: string, id: number): Record<string, unknown> | undefined {
  const candidates: string[] = [];
  if (/event-stream/i.test(type)) {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).replace(/^ /, ''))
        .join('\n');
      if (data) candidates.push(data);
    }
  } else {
    candidates.push(text);
  }
  for (const c of candidates) {
    try {
      const doc = JSON.parse(c) as unknown;
      if (isObj(doc) && doc.id === id && ('result' in doc || 'error' in doc)) return doc;
    } catch {
      // Not JSON: the next candidate.
    }
  }
  return undefined;
}

/** One POST with a JSON-RPC request. It gives the result, or it throws with the text of the fault. */
async function post(url: string, body: { id: number; method: string; params: Record<string, unknown> }, headers: Record<string, string>, o: ModernOptions) {
  const res = await o.fetch(url, {
    method: 'POST',
    headers: { ...o.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', ...body })
  });
  const text = (await res.text()).slice(0, MAX_BODY);
  const message = messageOf(text, res.headers.get('content-type') ?? '', body.id);
  if (!message) throw new Error(`${body.method}: HTTP ${res.status}, no JSON-RPC answer: ${text.slice(0, 200)}`);
  if (isObj(message.error)) throw new Error(`${body.method}: MCP error ${String(message.error.code)}: ${String(message.error.message).slice(0, 200)}`);
  if (!isObj(message.result)) throw new Error(`${body.method}: the result is not an object`);
  return { result: message.result, status: res.status, headers: res.headers };
}

/** One request of the revision: the version and the method in headers, the version and the client in params._meta. */
function call(url: string, id: number, method: string, params: Record<string, unknown>, o: ModernOptions) {
  const _meta = { [`${META}protocolVersion`]: MODERN_VERSION, [`${META}clientInfo`]: { name: 'mcpcost', version: o.clientVersion }, [`${META}clientCapabilities`]: {} };
  return post(url, { id, method, params: { ...params, _meta } }, { 'mcp-protocol-version': MODERN_VERSION, 'mcp-method': method }, o);
}

/** Each page of tools/list, to 2 000 tools. request sends one page. */
async function allTools(request: (id: number, params: Record<string, unknown>) => Promise<{ result: Record<string, unknown> }>, firstId: number): Promise<RawTool[]> {
  const tools: RawTool[] = [];
  let cursor: string | undefined;
  let id = firstId;
  do {
    const page = (await request(id++, cursor ? { cursor } : {})).result;
    if (!Array.isArray(page.tools)) throw new Error('tools/list: no tools array');
    for (const t of page.tools) if (isObj(t) && typeof t.name === 'string') tools.push(t as unknown as RawTool);
    cursor = typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : undefined;
  } while (cursor && tools.length < 2_000 && id < firstId + 60);
  return tools;
}

const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : undefined);

/** Fills result the way the legacy probe does for a server that answered. */
function fill(result: ProbeResult, status: number, d: Record<string, unknown>, info: unknown, tools: RawTool[], initialize: number, toolsList: number | undefined): RawTool[] {
  result.status = 'ok';
  delete result.error;
  result.httpStatus = status;
  result.protocolVersion = MODERN_VERSION;
  result.latencyMs = { initialize, ...(toolsList !== undefined ? { toolsList } : {}) };
  if (isObj(info)) result.serverInfo = { name: str(info.name), version: str(info.version), title: str(info.title) };
  result.capabilities = Object.keys(d.capabilities as object).sort();
  result.instructionsChars = typeof d.instructions === 'string' ? d.instructions.length : 0;
  result.toolCount = tools.length;
  return tools;
}

/**
 * server/discover and tools/list. On success it fills result the way the legacy probe does (status ok, the revision as
 * the protocol version) and gives the tools. On a fault it gives undefined and leaves result as it is, so the answer
 * of the legacy probe stands.
 */
export async function probeModern(url: string, result: ProbeResult, o: ModernOptions): Promise<RawTool[] | undefined> {
  try {
    const t0 = performance.now();
    const discover = await call(url, 1, 'server/discover', {}, o);
    const initialize = Math.round(performance.now() - t0);
    const d = discover.result;
    if (!isObj(d.capabilities)) throw new Error('server/discover: no capabilities');
    const meta = isObj(d._meta) ? d._meta[`${META}serverInfo`] : undefined;
    const t1 = performance.now();
    const tools = d.capabilities.tools ? await allTools((id, params) => call(url, id, 'tools/list', params, o), 2) : [];
    return fill(result, discover.status, d, isObj(meta) ? meta : d.serverInfo, tools, initialize, d.capabilities.tools ? Math.round(performance.now() - t1) : undefined);
  } catch {
    return undefined;
  }
}

/**
 * The initialize handshake by hand, for a server that answers initialize with the revision 2026-07-28 as its version
 * and has no server/discover. The SDK refuses that answer ("protocol version is not supported"); a client that has
 * the revision accepts it. Three of nine servers of the sample of 2026-12-21 were of this kind. Any other version
 * that the SDK refuses is not a revision of the protocol (the board has "2025-11-05"), and it stays refused.
 */
export async function probeHandshake(url: string, result: ProbeResult, o: ModernOptions): Promise<RawTool[] | undefined> {
  try {
    const t0 = performance.now();
    const init = await post(url, { id: 1, method: 'initialize', params: { protocolVersion: MODERN_VERSION, capabilities: {}, clientInfo: { name: 'mcpcost', version: o.clientVersion } } }, {}, o);
    const initialize = Math.round(performance.now() - t0);
    const d = init.result;
    if (d.protocolVersion !== MODERN_VERSION || !isObj(d.capabilities)) throw new Error('initialize: not the revision');
    const session = init.headers.get('mcp-session-id');
    const headers = { 'mcp-protocol-version': MODERN_VERSION, ...(session ? { 'mcp-session-id': session } : {}) };
    // The notification that ends the handshake. A server that needs none answers it with an error, which is no fault.
    await o
      .fetch(url, {
        method: 'POST',
        headers: { ...o.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
      })
      .then((r) => r.body?.cancel())
      .catch(() => undefined);
    const t1 = performance.now();
    const tools = d.capabilities.tools ? await allTools((id, params) => post(url, { id, method: 'tools/list', params }, headers, o), 2) : [];
    return fill(result, init.status, d, d.serverInfo, tools, initialize, d.capabilities.tools ? Math.round(performance.now() - t1) : undefined);
  } catch {
    return undefined;
  }
}
