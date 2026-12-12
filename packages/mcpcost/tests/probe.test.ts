import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { probeRemote, USER_AGENT } from '../src/probe.js';
import { answerOfRedirect, probeRemoteAnyTransport } from '../src/core.js';

describe('probeRemote against a real in-process server', () => {
  let http: Server;
  let url: string;
  const seenUserAgents: string[] = [];

  beforeAll(async () => {
    http = createServer(async (req, res) => {
      seenUserAgents.push(req.headers['user-agent'] ?? '');
      const mcp = new McpServer({ name: 'fixture', version: '1.2.3' }, { instructions: 'Use echo for tests.' });
      mcp.registerTool('echo', { description: 'Returns the input.', inputSchema: { text: z.string() } }, async ({ text }) => ({
        content: [{ type: 'text', text }]
      }));
      mcp.registerTool('now', { description: 'Returns the time.' }, async () => ({ content: [{ type: 'text', text: 'now' }] }));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => void transport.close());
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
  });

  afterAll(() => new Promise<void>((resolve) => http.close(() => resolve())));

  it('reports ok, lists the tools and measures their cost', async () => {
    const r = await probeRemote({ url, type: 'streamable-http' }, { timeoutMs: 5_000 });
    expect(r.status).toBe('ok');
    expect(r.httpStatus).toBe(200);
    expect(r.serverInfo).toMatchObject({ name: 'fixture', version: '1.2.3' });
    expect(r.capabilities).toContain('tools');
    expect(r.instructionsChars).toBe('Use echo for tests.'.length);
    expect(r.protocolVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.toolCount).toBe(2);
    expect(r.tools?.map((t) => t.name).sort()).toEqual(['echo', 'now']);
    expect(r.toolsTokens).toBe(r.tools!.reduce((s, t) => s + t.tokens, 0));
    expect(r.toolsTokens).toBeGreaterThan(20);
    expect(r.latencyMs.initialize).toBeGreaterThanOrEqual(0);
    expect(r.latencyMs.toolsList).toBeGreaterThanOrEqual(0);
    expect(seenUserAgents.every((ua) => ua === USER_AGENT)).toBe(true);
  });

  it('leaves the per-tool list out when asked', async () => {
    const r = await probeRemote({ url, type: 'streamable-http' }, { timeoutMs: 5_000, includeTools: false });
    expect(r.status).toBe('ok');
    expect(r.tools).toBeUndefined();
    expect(r.toolCount).toBe(2);
  });

  it('never opens the standalone GET stream', async () => {
    const methods: string[] = [];
    const spy: typeof fetch = (input, init) => {
      methods.push(init?.method ?? 'GET');
      return fetch(input, init);
    };
    const r = await probeRemote({ url, type: 'streamable-http' }, { timeoutMs: 5_000, fetch: spy });
    expect(r.status).toBe('ok');
    expect(methods).not.toContain('GET');
  });
});

describe('probeRemote classification with a fake fetch', () => {
  const respond = (status: number, headers: Record<string, string> = {}, body = ''): typeof fetch =>
    async () => new Response(body, { status, headers });
  const fail = (error: unknown): typeof fetch => async () => { throw error; };
  const target = { url: 'https://fixture.example/mcp', type: 'streamable-http' as const };

  it('maps 401 with WWW-Authenticate to auth and keeps the scheme and resource metadata', async () => {
    const r = await probeRemote(target, {
      fetch: respond(401, { 'www-authenticate': 'Bearer resource_metadata="https://fixture.example/.well-known/oauth-protected-resource", error="invalid_token"' })
    });
    expect(r.status).toBe('auth');
    expect(r.httpStatus).toBe(401);
    expect(r.authScheme).toBe('Bearer');
    expect(r.authResourceMetadata).toBe('https://fixture.example/.well-known/oauth-protected-resource');
  });

  it('reads resource_documentation from the protected-resource metadata', async () => {
    const seen: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const u = String(input instanceof Request ? input.url : input);
      seen.push(u);
      if (u.endsWith('/.well-known/oauth-protected-resource/mcp')) return new Response('{"resource":"https://fixture.example/mcp","resource_documentation":"https://fixture.example/docs/auth"}', { status: 200 });
      return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer error="invalid_token"' } });
    };
    const r = await probeRemote(target, { fetch: fakeFetch });
    expect(r.status).toBe('auth');
    expect(r.authDocumentation).toBe('https://fixture.example/docs/auth');
    expect(seen).toContain('https://fixture.example/.well-known/oauth-protected-resource/mcp');
  });

  it('takes the metadata URL from WWW-Authenticate first and ignores a documentation value that is not a URL', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u === 'https://meta.example/prm') return new Response('{"resource_documentation":"see the readme"}', { status: 200 });
      return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="https://meta.example/prm"' } });
    };
    const r = await probeRemote(target, { fetch: fakeFetch });
    expect(r.authResourceMetadata).toBe('https://meta.example/prm');
    expect(r.authDocumentation).toBeUndefined();
  });

  it('says oauth-dcr when the authorization server registers clients, and keeps scopes and the server', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u === 'https://fixture.example/.well-known/oauth-protected-resource/mcp') return new Response('{"resource":"https://fixture.example/mcp","authorization_servers":["https://auth.example/tenant"],"scopes_supported":["read","write"],"resource_name":"Fixture"}', { status: 200 });
      if (u === 'https://auth.example/.well-known/oauth-authorization-server/tenant') return new Response('{"issuer":"https://auth.example/tenant","registration_endpoint":"https://auth.example/tenant/register","code_challenge_methods_supported":["S256"],"grant_types_supported":["authorization_code","refresh_token"]}', { status: 200 });
      return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer error="invalid_token"' } });
    };
    const r = await probeRemote(target, { fetch: fakeFetch });
    expect(r.status).toBe('auth');
    expect(r.authKind).toBe('oauth-dcr');
    expect(r.authMetadata).toEqual({
      authorizationServers: ['https://auth.example/tenant'],
      scopesSupported: ['read', 'write'],
      resourceName: 'Fixture',
      authorizationServerMetadata: true,
      dynamicRegistration: true,
      pkce: true,
      grantTypes: ['authorization_code', 'refresh_token']
    });
  });

  it('says oauth when the authorization server has no registration endpoint, and falls back to OpenID discovery', async () => {
    const seen: string[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      const u = String(input instanceof Request ? input.url : input);
      seen.push(u);
      if (u === 'https://fixture.example/.well-known/oauth-protected-resource/mcp') return new Response('{"authorization_servers":["https://auth.example"]}', { status: 200 });
      if (u === 'https://auth.example/.well-known/openid-configuration') return new Response('{"issuer":"https://auth.example","authorization_endpoint":"https://auth.example/authorize"}', { status: 200 });
      if (u.startsWith('https://auth.example/.well-known/')) return new Response('', { status: 404 });
      return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer' } });
    };
    const r = await probeRemote(target, { fetch: fakeFetch });
    expect(r.authKind).toBe('oauth');
    expect(r.authMetadata?.dynamicRegistration).toBe(false);
    expect(r.authMetadata?.pkce).toBe(false);
    expect(r.authMetadata?.grantTypes).toEqual(['authorization_code']);
    expect(seen.indexOf('https://auth.example/.well-known/oauth-authorization-server')).toBeLessThan(seen.indexOf('https://auth.example/.well-known/openid-configuration'));
  });

  it('says oauth, not a throw, when the authorization server metadata is unreachable', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u === 'https://fixture.example/.well-known/oauth-protected-resource/mcp') return new Response('{"authorization_servers":["https://auth.example"]}', { status: 200 });
      if (u.startsWith('https://auth.example/')) throw new TypeError('fetch failed');
      return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer' } });
    };
    const r = await probeRemote(target, { fetch: fakeFetch });
    expect(r.authKind).toBe('oauth');
    expect(r.authMetadata).toEqual({ authorizationServers: ['https://auth.example'], authorizationServerMetadata: false });
  });

  it('says token for a Bearer challenge with no metadata, and unknown for a bare 403', async () => {
    const bearer = await probeRemote(target, { fetch: respond(401, { 'www-authenticate': 'Bearer realm="api"' }) });
    expect(bearer.authKind).toBe('token');
    expect(bearer.authMetadata).toBeUndefined();
    const bare = await probeRemote(target, { fetch: respond(403) });
    expect(bare.status).toBe('auth');
    expect(bare.authKind).toBe('unknown');
  });

  it.each([
    [402, 'payment'],
    [403, 'auth'],
    [404, 'not_found'],
    [405, 'not_found'],
    [429, 'rate_limited'],
    [500, 'server_error'],
    [503, 'server_error']
  ])('maps HTTP %i to %s', async (status, expected) => {
    const r = await probeRemote(target, { fetch: respond(status) });
    expect(r.status).toBe(expected);
    expect(r.httpStatus).toBe(status);
  });

  it('maps a 200 that is not MCP to protocol_error', async () => {
    const r = await probeRemote(target, { fetch: respond(200, { 'content-type': 'text/html' }, '<html>hi</html>') });
    expect(r.status).toBe('protocol_error');
  });

  it('maps a JSON-RPC error on initialize to protocol_error', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 0, error: { code: -32602, message: 'Missing required _meta' } });
    const r = await probeRemote(target, { fetch: respond(200, { 'content-type': 'application/json' }, body) });
    expect(r.status).toBe('protocol_error');
    expect(r.error).toContain('Missing required _meta');
  });

  it('maps an initialize that the server rejects for its protocol version to unsupported_version, not to a failure', async () => {
    const rejected = JSON.stringify({ jsonrpc: '2.0', id: 0, error: { code: -32022, message: 'Unsupported protocol version: 2025-11-25', data: { supported: ['2026-07-28'] } } });
    const r400 = await probeRemote(target, { fetch: respond(400, { 'content-type': 'application/json' }, rejected) });
    expect(r400.status).toBe('unsupported_version');
    expect(r400.httpStatus).toBe(400);
    const mcp = JSON.stringify({ jsonrpc: '2.0', id: 0, error: { code: -32602, message: 'Unsupported MCP protocol version.' } });
    expect((await probeRemote(target, { fetch: respond(200, { 'content-type': 'application/json' }, mcp) })).status).toBe('unsupported_version');
  });

  it('maps DNS, TLS, refused and timeout failures', async () => {
    const withCause = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });
    expect((await probeRemote(target, { fetch: fail(withCause('ENOTFOUND')) })).status).toBe('dns');
    expect((await probeRemote(target, { fetch: fail(withCause('ECONNREFUSED')) })).status).toBe('refused');
    expect((await probeRemote(target, { fetch: fail(withCause('ERR_TLS_CERT_ALTNAME_INVALID')) })).status).toBe('tls');
    const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    expect((await probeRemote(target, { fetch: fail(timeout) })).status).toBe('timeout');
  });

  it('rejects an invalid URL without touching the network', async () => {
    const r = await probeRemote({ url: 'not a url', type: 'streamable-http' }, { fetch: fail(new Error('must not be called')) });
    expect(r.status).toBe('error');
    expect(r.error).toBe('invalid URL');
  });
});

describe('a server that sends crawlers to a static copy of its answers', () => {
  // One document for each request, as usefulapi.io serves it: the result of initialize with the tool list in it, id 1.
  const copy = {
    jsonrpc: '2.0',
    id: 1,
    result: {
      protocolVersion: '2025-06-18',
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: 'copy-mcp', version: '1.0.0' },
      instructions: 'A static copy.',
      tools: [
        { name: 'get_payment', description: 'Read a payment.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
        { name: 'get_customer', description: 'Read a customer.', inputSchema: { type: 'object', properties: {} } }
      ]
    }
  };
  let http: Server;
  let url: string;
  const requests: string[] = [];

  beforeAll(async () => {
    http = createServer((req, res) => {
      requests.push(`${req.method} ${req.url}`);
      if (req.method === 'POST' && req.url === '/mcp') {
        res.writeHead(302, { location: '/_probe/copy.json' }).end();
      } else if (req.method === 'GET' && req.url === '/_probe/copy.json') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(copy));
      } else {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
  });

  afterAll(() => new Promise<void>((resolve) => http.close(() => resolve())));

  it('is ok with the tools of the copy, not a timeout', async () => {
    const r = await probeRemote({ url, type: 'streamable-http' }, { timeoutMs: 3_000 });
    expect(r.error).toBeUndefined();
    expect(r.status).toBe('ok');
    expect(r.serverInfo).toMatchObject({ name: 'copy-mcp', version: '1.0.0' });
    expect(r.protocolVersion).toBe('2025-06-18');
    expect(r.instructionsChars).toBe('A static copy.'.length);
    expect(r.tools?.map((t) => t.name)).toEqual(['get_payment', 'get_customer']);
    // initialize, the initialized notification and tools/list: each one a POST that the server redirects.
    expect(requests.filter((q) => q === 'POST /mcp')).toHaveLength(3);
  });

  const redirected = (body: string, headers: Record<string, string> = { 'content-type': 'application/json' }, status = 200) =>
    Object.defineProperty(new Response(body, { status, headers }), 'redirected', { value: true });
  const post = (message: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(message) });
  const request = { jsonrpc: '2.0', id: 0, method: 'initialize' };

  it('gives the response the id of its request', async () => {
    const res = await answerOfRedirect(redirected(JSON.stringify(copy), { 'content-type': 'application/json', 'content-length': '999' }), post(request));
    expect(res?.status).toBe(200);
    expect(res?.headers.get('content-length')).toBeNull();
    expect(await res?.json()).toEqual({ ...copy, id: 0 });
  });

  it('answers a notification with 202', async () => {
    const res = await answerOfRedirect(redirected(JSON.stringify(copy)), post({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    expect(res?.status).toBe(202);
  });

  it('leaves every other response as it is', async () => {
    const direct = new Response(JSON.stringify(copy), { headers: { 'content-type': 'application/json' } });
    expect(await answerOfRedirect(direct, post(request))).toBeUndefined();
    expect(await answerOfRedirect(redirected(JSON.stringify(copy)), post({ ...request, id: 1 }))).toBeUndefined();
    expect(await answerOfRedirect(redirected(JSON.stringify(copy)), { method: 'GET' })).toBeUndefined();
    expect(await answerOfRedirect(redirected('<html>Sign in</html>', { 'content-type': 'text/html' }), post(request))).toBeUndefined();
    expect(await answerOfRedirect(redirected('{"status":"ok"}'), post(request))).toBeUndefined();
    expect(await answerOfRedirect(redirected('not json'), post(request))).toBeUndefined();
    expect(await answerOfRedirect(redirected(JSON.stringify(copy), { 'content-type': 'application/json' }, 404), post(request))).toBeUndefined();
  });
});

describe('a server that is listed as SSE and answers only as Streamable HTTP', () => {
  // As the 276 servers of one host on 2026-12-12: the stream opens and names an endpoint, and the answer to a POST
  // comes in the body of the POST, never on the stream.
  let http: Server;
  let url: string;
  const opened: Array<{ end: () => void }> = [];

  beforeAll(async () => {
    http = createServer(async (req, res) => {
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        res.write(`event: endpoint\ndata: ${url}\n\n`);
        opened.push(res);
        return;
      }
      const mcp = new McpServer({ name: 'half-sse', version: '2.1.0' });
      mcp.registerTool('only', { description: 'The one tool.' }, async () => ({ content: [{ type: 'text', text: 'ok' }] }));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => void transport.close());
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/sse`;
  });

  afterAll(() => {
    for (const res of opened) res.end();
    return new Promise<void>((resolve) => http.close(() => resolve()));
  });

  it('gives no answer as SSE, and is ok on the second try as Streamable HTTP at the same URL', async () => {
    const asListed = await probeRemote({ url, type: 'sse' }, { timeoutMs: 1_200, includeTools: false });
    // The stream opens (HTTP 200) and no answer comes on it: a timeout, or a refused POST, by what the server does with the POST.
    expect(['timeout', 'protocol_error']).toContain(asListed.status);
    const { result, tools } = await probeRemoteAnyTransport({ url, type: 'sse' }, { timeoutMs: 1_200 });
    expect(result.status).toBe('ok');
    expect(result.transport).toBe('streamable-http');
    expect(result.serverInfo).toMatchObject({ name: 'half-sse', version: '2.1.0' });
    expect(tools.map((t) => t.name)).toEqual(['only']);
  });

  it('keeps the first result when the second try fails too, and does not try a server that is listed as Streamable HTTP', async () => {
    const calls: string[] = [];
    const down: typeof fetch = async (_input, init) => {
      calls.push(init?.method ?? 'GET');
      return new Response('', { status: 404 });
    };
    const sse = await probeRemoteAnyTransport({ url: 'https://gone.example/sse', type: 'sse' }, { fetch: down });
    expect(sse.result.status).toBe('not_found');
    expect(sse.result.transport).toBe('sse');
    expect(calls).toEqual(['GET', 'POST']);
    calls.length = 0;
    const plain = await probeRemoteAnyTransport({ url: 'https://gone.example/mcp', type: 'streamable-http' }, { fetch: down });
    expect(plain.result.status).toBe('not_found');
    expect(calls).toEqual(['POST']);
    // A server that needs sign-in gave an answer: no second try.
    calls.length = 0;
    const gated = await probeRemoteAnyTransport({ url: 'https://gated.example/sse', type: 'sse' }, { fetch: async (_i, init) => { calls.push(init?.method ?? 'GET'); return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer' } }); } });
    expect(gated.result.status).toBe('auth');
    expect(calls.filter((m) => m === 'POST')).toHaveLength(0);
  });
});
