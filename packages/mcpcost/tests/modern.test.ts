import { describe, expect, it } from 'vitest';
import { probeRemote } from '../src/probe.js';
import { wantsModern } from '../src/modern.js';

/**
 * The probe of a server of the MCP revision 2026-07-28 (src/modern.ts): no initialize, server/discover and tools/list
 * with the version in a header and in params._meta. The fixture is a fetch that answers the way such servers on the
 * board answered on 2026-12-21.
 */
const target = { url: 'https://fixture.example/mcp', type: 'streamable-http' as const };
const json = (status: number, body: unknown, type = 'application/json') => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });
const rejected = (id: unknown) => ({ jsonrpc: '2.0', id, error: { code: -32022, message: 'Unsupported protocol version: 2025-11-25', data: { supported: ['2026-07-28'] } } });
const TOOLS = [
  { name: 'echo', description: 'Returns the input.', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } },
  { name: 'now', description: 'Returns the time.', inputSchema: { type: 'object' } }
];

interface Seen {
  method: string;
  headers: Headers;
  meta: Record<string, unknown> | undefined;
}

/** A server of the new revision only. discover and list say what the two requests get. */
function modernServer(discover: (id: number) => Response, list: (id: number, cursor: string | undefined) => Response, seen: Seen[] = []): typeof fetch {
  return async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { id?: number; method: string; params?: { _meta?: Record<string, unknown>; cursor?: string } };
    seen.push({ method: body.method, headers: new Headers(init?.headers), meta: body.params?._meta });
    if (body.method === 'initialize') return json(400, rejected(body.id));
    if (body.method === 'server/discover') return discover(body.id!);
    if (body.method === 'tools/list') return list(body.id!, body.params?.cursor);
    return json(404, { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Method not found' } });
  };
}
const discovered = (id: number) =>
  json(200, {
    jsonrpc: '2.0',
    id,
    result: {
      resultType: 'complete',
      supportedVersions: ['2026-07-28'],
      capabilities: { tools: {}, resources: {} },
      instructions: 'Use echo for tests.',
      ttlMs: 60_000,
      cacheScope: 'public',
      _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'fixture', version: '1.2.3' } }
    }
  });

describe('a server of the revision 2026-07-28', () => {
  it('is ok with its tools and their cost, after initialize is rejected for the version', async () => {
    const seen: Seen[] = [];
    const fetch = modernServer(discovered, (id) => json(200, { jsonrpc: '2.0', id, result: { resultType: 'complete', tools: TOOLS, ttlMs: 0, cacheScope: 'private' } }), seen);
    const r = await probeRemote(target, { fetch, timeoutMs: 5_000 });
    expect(r.status).toBe('ok');
    expect(r.error).toBeUndefined();
    expect(r.protocolVersion).toBe('2026-07-28');
    expect(r.httpStatus).toBe(200);
    expect(r.serverInfo).toMatchObject({ name: 'fixture', version: '1.2.3' });
    expect(r.capabilities).toEqual(['resources', 'tools']);
    expect(r.instructionsChars).toBe('Use echo for tests.'.length);
    expect(r.toolCount).toBe(2);
    expect(r.toolsTokens).toBeGreaterThan(0);
    expect(r.tools?.map((t) => t.name)).toEqual(["echo", "now"]);
    expect(seen.map((s) => s.method)).toEqual(['initialize', 'server/discover', 'tools/list']);
    for (const s of seen.slice(1)) {
      expect(s.headers.get('mcp-protocol-version')).toBe('2026-07-28');
      expect(s.headers.get('mcp-method')).toBe(s.method);
      expect(s.headers.get('user-agent')).toMatch(/^mcpcost\//);
      expect(s.meta?.['io.modelcontextprotocol/protocolVersion']).toBe('2026-07-28');
      expect(s.meta?.['io.modelcontextprotocol/clientInfo']).toMatchObject({ name: 'mcpcost' });
    }
  });

  it('reads an answer that comes as an event stream, and each page of the tools', async () => {
    const sse = (id: number, result: unknown) => json(200, `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, result })}\n\n`, 'text/event-stream');
    const fetch = modernServer(
      (id) => sse(id, { supportedVersions: ['2026-07-28'], capabilities: { tools: {} }, serverInfo: { name: 'old-shape', version: '0.1.0' } }),
      (id, cursor) => sse(id, cursor ? { tools: [TOOLS[1]] } : { tools: [TOOLS[0]], nextCursor: 'p2' })
    );
    const r = await probeRemote(target, { fetch, timeoutMs: 5_000 });
    expect(r.status).toBe('ok');
    expect(r.toolCount).toBe(2);
    expect(r.serverInfo?.name).toBe('old-shape');
  });

  it('keeps the result of initialize when server/discover or tools/list gives no answer', async () => {
    const notFound = (id: number) => json(200, { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    const noDiscover = await probeRemote(target, { fetch: modernServer(notFound, notFound), timeoutMs: 5_000 });
    expect(noDiscover.status).toBe('unsupported_version');
    expect(noDiscover.httpStatus).toBe(400);
    expect(noDiscover.error).toContain('-32022');
    const noList = await probeRemote(target, { fetch: modernServer(discovered, () => json(500, 'oops', 'text/plain')), timeoutMs: 5_000 });
    expect(noList.status).toBe('unsupported_version');
    expect(noList.toolCount).toBeUndefined();
  });

  it('does the initialize handshake by hand for a server that answers initialize with the revision and has no server/discover', async () => {
    const seen: Array<{ method: string; version: string | null; session: string | null }> = [];
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      const h = new Headers(init?.headers);
      seen.push({ method: body.method, version: h.get('mcp-protocol-version'), session: h.get('mcp-session-id') });
      if (body.method === 'initialize')
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2026-07-28', capabilities: { tools: {} }, serverInfo: { name: 'hybrid', version: '2.0.0' }, instructions: 'Hi.' } }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'mcp-session-id': 's1' }
        });
      if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
      if (body.method === 'tools/list') return json(200, { jsonrpc: '2.0', id: body.id, result: { tools: TOOLS } });
      return json(200, { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: "Method 'server/discover' not found" } });
    };
    const r = await probeRemote(target, { fetch, timeoutMs: 5_000 });
    expect(r.status).toBe('ok');
    expect(r.protocolVersion).toBe('2026-07-28');
    expect(r.serverInfo).toMatchObject({ name: 'hybrid', version: '2.0.0' });
    expect(r.toolCount).toBe(2);
    expect(r.instructionsChars).toBe(3);
    const byHand = seen.slice(seen.findIndex((s) => s.method === 'server/discover') + 1);
    expect(byHand.map((s) => s.method)).toEqual(['initialize', 'notifications/initialized', 'tools/list']);
    expect(byHand[2]).toMatchObject({ version: '2026-07-28', session: 's1' });
  });

  it('leaves a version that is no revision of the protocol refused', async () => {
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      if (body.method === 'initialize') return json(200, { jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-11-05', capabilities: { tools: {} }, serverInfo: { name: 'typo', version: '1' } } });
      if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
      return json(200, { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Method not found' } });
    };
    const r = await probeRemote(target, { fetch, timeoutMs: 5_000 });
    expect(r.status).toBe('newer_protocol');
    expect(r.toolCount).toBeUndefined();
  });

  it('is asked only when the answer to initialize points to the revision', () => {
    expect(wantsModern({ status: 'newer_protocol' })).toBe(true);
    expect(wantsModern({ status: 'unsupported_version' })).toBe(true);
    expect(wantsModern({ status: 'error', error: 'Streamable HTTP error: Error POSTing to endpoint: {"error":{"code":-32020,"message":"missing MCP-Protocol-Version"}}' })).toBe(true);
    expect(wantsModern({ status: 'protocol_error', error: 'MCP error -32602: Invalid params: _meta lacks io.modelcontextprotocol/protocolVersion' })).toBe(true);
    expect(wantsModern({ status: 'protocol_error', error: 'MCP error -32601: Method not found' })).toBe(false);
    expect(wantsModern({ status: 'auth', error: 'HTTP 401' })).toBe(false);
    expect(wantsModern({ status: 'timeout', error: 'probe timed out after 15000 ms' })).toBe(false);
    expect(wantsModern({ status: 'ok' })).toBe(false);
  });
});
