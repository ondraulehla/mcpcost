import { beforeEach, describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import { env } from 'cloudflare:workers';
import { memoryD1, type MemoryD1 } from './d1';
import { answer } from '../src/lib/mcp-server';

/**
 * Every tool has an output schema, and a client may check an answer against it: MCP Inspector does, with a JSON
 * Schema validator, and it refused registry_summary (keys the schema did not name) and check_server for a URL the
 * board knows (no structured content). Each tool is called here over the board's schema in memory, and its
 * structured content must pass the schema that tools/list gives, checked the way a client checks it.
 */
const ENDPOINT = 'https://mcpcost.ulehla.dev/mcp';
let db: MemoryD1;
beforeEach(() => {
  db = memoryD1();
  (env as unknown as { DB: D1Database }).DB = db.d1;
  const server = db.sql.prepare(
    "INSERT INTO servers (name, title, description, url, host, transport, probed_at, status, tool_count, tools_tokens, claude_tokens, claude_model, init_ms, protocol_version, top_tools) VALUES (?, ?, ?, ?, ?, 'streamable-http', '2026-11-13T08:30:00.000Z', ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  server.run('io.github.one/alpha', 'Alpha', 'A Postgres server', 'https://alpha.example/mcp', 'alpha.example', 'ok', 4, 900, 1700, 'claude-opus-5-5', 120, '2025-06-18', JSON.stringify([{ name: 'query', tokens: 400 }]));
  // A server with no counts, title or protocol: every optional field of an answer is absent or null.
  server.run('io.github.two/beta', null, null, 'https://beta.example/mcp', 'beta.example', 'auth', null, null, null, null, null, null, null);
  // A run summary with more keys than registry_summary's schema names, as the probe writes it.
  const run = {
    probedAt: '2026-11-13T08:30:00.000Z', probed: 2, ok: 1, registryEntries: 2, registryWithRemote: 2, fastmcpMoved: 787, tracked: 6,
    byStatus: { ok: 1, auth: 1 }, toolsTokens: { median: 900, p90: 900, p99: 900, max: 900, total: 900 },
    claudeTokens: { model: 'claude-opus-5-5', counted: 1, refused: 0, median: 1700, p90: 1700, p99: 1700, max: 1700, total: 1700 },
    topHosts: [{ host: 'alpha.example', servers: 1 }], heaviest: [{ name: 'io.github.one/alpha', claudeTokens: 1700, toolsTokens: 900 }], source: 'registry', license: 'CC BY 4.0'
  };
  db.sql.prepare('INSERT INTO runs (probed_at, summary) VALUES (?, ?)').run(run.probedAt, JSON.stringify(run));
});

async function rpc(method: string, params?: object): Promise<{ result?: Record<string, unknown>; error?: unknown }> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) });
  const res = await answer(new Request(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' }, body }));
  return (await res.json()) as { result?: Record<string, unknown>; error?: unknown };
}

type Tool = { name: string; title?: string; annotations?: Record<string, unknown>; outputSchema: Record<string, unknown> };

const CALLS: Array<[string, object]> = [
  ['lookup_server', { nameOrUrl: 'io.github.one/alpha' }],
  ['lookup_server', { nameOrUrl: 'io.github.two/beta' }],
  ['search_servers', {}],
  ['search_servers', { query: 'postgres', status: 'ok', sort: 'claude-asc' }],
  ['compare_servers', { servers: ['io.github.one/alpha', 'io.github.two/beta', 'io.github.no/such'] }],
  ['compare_servers', { servers: ['io.github.one/alpha', 'io.github.two/beta'], format: 'markdown' }],
  ['registry_summary', {}],
  // A URL the board knows: the stored record, no connection.
  ['check_server', { url: 'https://alpha.example/mcp' }],
  ['check_server', { url: 'https://beta.example/mcp' }]
];

describe('the tools of the MCP server', () => {
  it('give structured content that passes their own output schema, as a client checks it', async () => {
    const tools = (await rpc('tools/list')).result?.tools as Tool[];
    const ajv = new Ajv({ strict: false, allErrors: true });
    for (const [name, args] of CALLS) {
      const tool = tools.find((t) => t.name === name);
      expect(tool, name).toBeDefined();
      const { result, error } = await rpc('tools/call', { name, arguments: args });
      const what = `${name} ${JSON.stringify(args)}`;
      expect(error, what).toBeUndefined();
      expect(result?.isError, `${what}: ${JSON.stringify(result?.content)}`).toBeFalsy();
      expect(result?.structuredContent, what).toBeDefined();
      const validate = ajv.compile(tool!.outputSchema);
      expect(validate(result?.structuredContent), `${what}: ${ajv.errorsText(validate.errors)}`).toBe(true);
    }
  });

  it('answer check_server for a URL the board knows from the stored record', async () => {
    const { result } = await rpc('tools/call', { name: 'check_server', arguments: { url: 'https://alpha.example/mcp' } });
    expect(result?.structuredContent).toEqual({
      url: 'https://alpha.example/mcp', status: 'ok', statusLabel: 'alive', inRegistry: true, name: 'io.github.one/alpha',
      toolCount: 4, claudeTokens: 1700, toolsTokens: 900, probedAt: '2026-11-13T08:30:00.000Z', page: 'https://mcpcost.ulehla.dev/s/io.github.one/alpha'
    });
  });

  it('keep the whole run summary in registry_summary, with the keys its schema does not name', async () => {
    const { result } = await rpc('tools/call', { name: 'registry_summary', arguments: {} });
    expect(result?.structuredContent).toMatchObject({ probed: 2, fastmcpMoved: 787, license: 'CC BY 4.0' });
  });

  it('name each tool for people in title and in annotations.title, and mark it read-only', async () => {
    const tools = (await rpc('tools/list')).result?.tools as Tool[];
    expect(tools.map((t) => t.name).sort()).toEqual(['check_server', 'compare_servers', 'lookup_server', 'registry_summary', 'search_servers']);
    for (const t of tools) {
      expect(t.title, t.name).toBeTruthy();
      expect(t.annotations, t.name).toMatchObject({ title: t.title, readOnlyHint: true, destructiveHint: false, openWorldHint: true });
    }
  });

  it('give the count of the publisher\'s package, and the way to a count of your own, for a server that needs sign-in', async () => {
    // As com.notion/mcp on 2026-12-02: the remote server needs sign-in, and the board started the publisher's npm package.
    db.sql
      .prepare(
        "INSERT INTO servers (name, title, url, host, transport, probed_at, status, auth_scheme, derived_package, derived_registry, derived_status, derived_probed_at, derived_tool_count, derived_tools_tokens, derived_claude_tokens) VALUES ('com.gated/mcp', 'Gated', 'https://mcp.gated.example/mcp', 'mcp.gated.example', 'streamable-http', '2026-12-01T12:00:00.000Z', 'auth', 'Bearer', '@gated/mcp-server', 'npm', 'ok', '2026-11-30T10:00:00.000Z', 24, 17140, 33274)"
      )
      .run();
    const tools = (await rpc('tools/list')).result?.tools as Tool[];
    const { result } = await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'com.gated/mcp' } });
    const out = result?.structuredContent as Record<string, unknown>;
    expect(out).toMatchObject({ status: 'auth', claudeTokens: null, fromPackage: { package: '@gated/mcp-server', registry: 'npm', status: 'ok', toolCount: 24, claudeTokens: 33274, toolsTokens: 17140, probedAt: '2026-11-30T10:00:00.000Z' } });
    expect(out.measureYourself).toContain('npx mcpcost auth https://mcp.gated.example/mcp');
    expect(out.measureYourself).toContain('npx mcpcost --url https://mcp.gated.example/mcp');
    const validate = new Ajv({ strict: false, allErrors: true }).compile(tools.find((t) => t.name === 'lookup_server')!.outputSchema);
    expect(validate(out), JSON.stringify(validate.errors)).toBe(true);
    // No package on the board: only the way to a count of your own.
    const beta = (await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'io.github.two/beta' } })).result?.structuredContent as Record<string, unknown>;
    expect(beta.fromPackage).toBeUndefined();
    expect(beta.measureYourself).toContain('npx mcpcost auth https://beta.example/mcp');
    // A server with a count of its own gets neither.
    const alpha = (await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'io.github.one/alpha' } })).result?.structuredContent as Record<string, unknown>;
    expect(alpha.fromPackage).toBeUndefined();
    expect(alpha.measureYourself).toBeUndefined();
  });

  it('say why a server does not start and what its user can do, in lookup_server and in check_server', async () => {
    db.sql
      .prepare(
        "INSERT INTO servers (name, title, url, host, transport, probed_at, status, error) VALUES ('io.github.old/fast', 'Fast', 'pypi:fast-mcp==0.3.1', 'pypi.org', 'stdio', '2026-12-10T16:00:00.000Z', 'needs_old_sdk', ?), ('io.github.gone/away', 'Away', 'https://away.example/mcp', 'away.example', 'streamable-http', '2026-12-10T08:00:00.000Z', 'dns', 'getaddrinfo ENOTFOUND away.example')"
      )
      .run("MCP error -32000: Connection closed\nModuleNotFoundError: No module named 'mcp.server.fastmcp'");
    const tools = (await rpc('tools/list')).result?.tools as Tool[];
    const ajv = new Ajv({ strict: false, allErrors: true });
    const old = (await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'io.github.old/fast' } })).result?.structuredContent as Record<string, any>;
    expect(old.diagnosis.cause).toContain('mcp 2.0');
    expect(old.diagnosis.whatToDo).toContain('uvx --with "mcp<2" fast-mcp');
    expect(old.diagnosis.fixPage).toBe('https://mcpcost.ulehla.dev/errors/no-module-named-mcp-server-fastmcp');
    expect(old.errorOutput).toContain("No module named 'mcp.server.fastmcp'");
    const lookup = ajv.compile(tools.find((t) => t.name === 'lookup_server')!.outputSchema);
    expect(lookup(old), JSON.stringify(lookup.errors)).toBe(true);
    // A config has the package name, not the registry name: the lookup finds the server by it.
    for (const asInConfig of ['fast-mcp', 'pypi:fast-mcp', 'fast-mcp==0.3.1', 'Fast-MCP']) {
      const byPackage = (await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: asInConfig } })).result?.structuredContent as Record<string, any>;
      expect(byPackage?.name, asInConfig).toBe('io.github.old/fast');
    }
    expect((await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'fast' } })).result?.isError, 'a part of a package name is not the package').toBe(true);
    // The stored record of a URL the board knows: the same diagnosis, with no connection.
    const gone = (await rpc('tools/call', { name: 'check_server', arguments: { url: 'https://away.example/mcp' } })).result?.structuredContent as Record<string, any>;
    expect(gone).toMatchObject({ status: 'dns', inRegistry: true, diagnosis: { cause: expect.stringContaining('does not resolve'), whatToDo: expect.stringContaining('search_servers') } });
    const check = ajv.compile(tools.find((t) => t.name === 'check_server')!.outputSchema);
    expect(check(gone), JSON.stringify(check.errors)).toBe(true);
    // A server that answers has none.
    const alpha = (await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'io.github.one/alpha' } })).result?.structuredContent as Record<string, unknown>;
    expect(alpha.diagnosis).toBeUndefined();
    expect(alpha.errorOutput).toBeUndefined();
  });

  it("give the maker's own server apart from the sorted list", async () => {
    db.sql.exec("INSERT INTO servers (name, title, description, url, host, transport, probed_at, status, stars) VALUES ('app.linear/linear', 'Linear', 'Find and manage issues', 'https://mcp.linear.app/mcp', 'mcp.linear.app', 'streamable-http', '2026-12-11T08:00:00.000Z', 'auth', NULL)");
    const search = async (args: object) => (await rpc('tools/call', { name: 'search_servers', arguments: args })).result?.structuredContent as { official?: Array<{ name: string; maker: string; status: string }>; servers: Array<{ name: string }> };
    expect((await search({ query: 'linear', sort: 'stars' })).official).toEqual([expect.objectContaining({ name: 'app.linear/linear', maker: 'Linear', status: 'auth' })]);
    expect((await search({ query: 'linear', page: 2 })).official).toBeUndefined();
    expect((await search({ query: 'postgres' })).official).toBeUndefined();
  });

  it('give the stars of the repository, and sort a search by them', async () => {
    db.sql
      .prepare(
        "INSERT INTO servers (name, title, description, url, host, transport, probed_at, status, tool_count, tools_tokens, claude_tokens, stars) VALUES ('io.github.tiny/pgmini', 'pgmini', 'A small Postgres server', 'https://pgmini.example/mcp', 'pgmini.example', 'streamable-http', '2026-12-11T08:00:00.000Z', 'ok', 1, 60, 111, 3), ('io.github.big/postgres-mcp', 'Postgres MCP', 'The Postgres server that many people use', 'https://pg.example/mcp', 'pg.example', 'streamable-http', '2026-12-11T08:00:00.000Z', 'ok', 9, 2100, 4100, 5200), ('io.github.new/pgfresh', 'pgfresh', 'A Postgres server with no count yet', 'https://pgfresh.example/mcp', 'pgfresh.example', 'streamable-http', '2026-12-11T08:00:00.000Z', 'ok', 2, 150, 300, NULL)"
      )
      .run();
    const names = async (sort: string) => ((await rpc('tools/call', { name: 'search_servers', arguments: { query: 'postgres', sort } })).result?.structuredContent as { servers: Array<{ name: string; stars: number | null }> }).servers;
    // By cost the small server is first; by stars the server that people use is, and a server with no count is left out.
    const mine = (rows: Array<{ name: string; stars: number | null }>) => rows.filter((r) => /^io\.github\.(tiny|big|new)\//.test(r.name));
    expect(mine(await names('claude-asc')).map((r) => r.name)).toEqual(['io.github.tiny/pgmini', 'io.github.new/pgfresh', 'io.github.big/postgres-mcp']);
    const byStars = await names('stars');
    expect(mine(byStars)).toEqual([expect.objectContaining({ name: 'io.github.big/postgres-mcp', stars: 5200 }), expect.objectContaining({ name: 'io.github.tiny/pgmini', stars: 3 })]);
    expect(byStars.every((r) => r.stars != null), 'a server with no count is not in a list by stars').toBe(true);
    const tools = (await rpc('tools/list')).result?.tools as Tool[];
    const ajv = new Ajv({ strict: false, allErrors: true });
    const search = (await rpc('tools/call', { name: 'search_servers', arguments: { query: 'postgres', sort: 'stars' } })).result?.structuredContent;
    expect((search as { note?: string }).note).toContain('GitHub repository');
    const validSearch = ajv.compile(tools.find((t) => t.name === 'search_servers')!.outputSchema);
    expect(validSearch(search), JSON.stringify(validSearch.errors)).toBe(true);
    const big = (await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'io.github.big/postgres-mcp' } })).result?.structuredContent as Record<string, unknown>;
    expect(big.stars).toBe(5200);
    const fresh = (await rpc('tools/call', { name: 'lookup_server', arguments: { nameOrUrl: 'io.github.new/pgfresh' } })).result?.structuredContent as Record<string, unknown>;
    expect(fresh.stars).toBeNull();
    const validLookup = ajv.compile(tools.find((t) => t.name === 'lookup_server')!.outputSchema);
    expect(validLookup(big), JSON.stringify(validLookup.errors)).toBe(true);
    expect(validLookup(fresh), JSON.stringify(validLookup.errors)).toBe(true);
  });

  it('put the best fit first in a search with a query, and keep the order by cost on request', async () => {
    const add = db.sql.prepare(
      "INSERT INTO servers (name, title, description, url, host, transport, probed_at, status, tool_count, tools_tokens, claude_tokens, stars) VALUES (?, ?, ?, ?, ?, 'streamable-http', '2026-12-31T08:00:00.000Z', ?, ?, ?, ?, ?)"
    );
    // The heavy server names the product in its description only; the product's servers name it in their name.
    add.run('io.github.heavy/suite', 'Suite', 'One server for all, reads zettel pages too', 'https://suite.example/mcp', 'suite.example', 'ok', 90, 80000, 90000, 900);
    add.run('io.github.zettel/zettel-mcp', 'Zettel', 'The zettel server', 'https://zettel.example/mcp', 'zettel.example', 'auth', null, null, null, 50);
    add.run('io.github.fan/zettel-notes', 'Zettel notes', 'Notes', 'https://fan.example/mcp', 'fan.example', 'ok', 4, 1800, 2000, 5);
    add.run('io.github.dead/zettel-old', 'Zettel old', 'Gone', 'https://dead.example/mcp', 'dead.example', 'dns', null, null, null, 9999);
    // The word is in the publisher's namespace only, which is not the server's own name.
    add.run('io.github.zettelfan/widgets', 'Widgets', 'Widgets, with a zettel export', 'https://widgets.example/mcp', 'widgets.example', 'ok', 2, 500, 600, 7000);
    const search = async (args: object) => (await rpc('tools/call', { name: 'search_servers', arguments: args })).result?.structuredContent as { sort: string; next: string | null; note?: string; servers: Array<{ name: string }> };
    const best = await search({ query: 'zettel' });
    expect(best.sort).toBe('best');
    expect(best.servers.map((r) => r.name)).toEqual(['io.github.zettel/zettel-mcp', 'io.github.fan/zettel-notes', 'io.github.zettelfan/widgets', 'io.github.heavy/suite', 'io.github.dead/zettel-old']);
    expect(best.note).toContain('Best fit');
    expect(best.next).toBeNull();
    expect((await search({ query: 'zettel', sort: 'best' })).servers.map((r) => r.name)).toEqual(best.servers.map((r) => r.name));
    // A status filter stays in force.
    expect((await search({ query: 'zettel', status: 'ok' })).servers.map((r) => r.name)).toEqual(['io.github.fan/zettel-notes', 'io.github.zettelfan/widgets', 'io.github.heavy/suite']);
    // The order by cost is there on request, and it is the order of a list with no query.
    const byCost = await search({ query: 'zettel', sort: 'claude' });
    expect(byCost.sort).toBe('claude');
    expect(byCost.servers[0].name).toBe('io.github.heavy/suite');
    expect((await search({})).sort).toBe('claude');
    expect((await search({ sort: 'best' })).sort).toBe('claude');
    // Words that the index cannot match (under three characters) give the list by cost, not an error.
    expect((await search({ query: 'ab' })).sort).toBe('claude');
    const tools = (await rpc('tools/list')).result?.tools as Tool[];
    const valid = new Ajv({ strict: false, allErrors: true }).compile(tools.find((t) => t.name === 'search_servers')!.outputSchema);
    expect(valid(best), JSON.stringify(valid.errors)).toBe(true);
  });

  it('leave a server with no tools out of a cheapest-first search, and say so', async () => {
    db.sql
      .prepare("INSERT INTO servers (name, title, url, host, transport, probed_at, status, tool_count, tools_tokens, claude_tokens) VALUES ('io.github.zero/empty', 'Empty', 'https://empty.example/mcp', 'empty.example', 'streamable-http', '2026-12-01T12:00:00.000Z', 'ok', 0, 0, 0)")
      .run();
    const names = async (args: object) => {
      const out = (await rpc('tools/call', { name: 'search_servers', arguments: args })).result?.structuredContent as { servers: Array<{ name: string }>; note?: string };
      return { names: out.servers.map((x) => x.name), note: out.note };
    };
    const cheapest = await names({ sort: 'claude-asc' });
    expect(cheapest.names).toEqual(['io.github.one/alpha']);
    expect(cheapest.note).toMatch(/no tools/);
    const all = await names({});
    expect(all.names).toContain('io.github.zero/empty');
    expect(all.note).toBeUndefined();
  });

  it('carry the package count of a server that needs sign-in in the search rows and in the comparison', async () => {
    db.sql
      .prepare(
        "INSERT INTO servers (name, title, description, url, host, transport, probed_at, status, auth_scheme, derived_package, derived_registry, derived_status, derived_probed_at, derived_tool_count, derived_tools_tokens, derived_claude_tokens) VALUES ('com.gated/mcp', 'Gated', 'A gated notes server', 'https://mcp.gated.example/mcp', 'mcp.gated.example', 'streamable-http', '2026-12-01T12:00:00.000Z', 'auth', 'Bearer', '@gated/mcp-server', 'npm', 'ok', '2026-11-30T10:00:00.000Z', 24, 17140, 33274)"
      )
      .run();
    const tools = (await rpc('tools/list')).result?.tools as Tool[];
    const ajv = new Ajv({ strict: false, allErrors: true });
    const call = async (name: string, args: object) => {
      const { result } = await rpc('tools/call', { name, arguments: args });
      const validate = ajv.compile(tools.find((t) => t.name === name)!.outputSchema);
      expect(validate(result?.structuredContent), `${name}: ${ajv.errorsText(validate.errors)}`).toBe(true);
      return result?.structuredContent as Record<string, unknown>;
    };
    const search = (await call('search_servers', { status: 'auth' })) as { servers: Array<Record<string, unknown>> };
    const row = (name: string) => search.servers.find((x) => x.name === name)!;
    expect(row('com.gated/mcp')).toMatchObject({ claudeTokens: null, fromPackage: { package: '@gated/mcp-server', status: 'ok', claudeTokens: 33274, toolsTokens: 17140 } });
    // A gated server with no package on the board has no such key.
    expect(row('io.github.two/beta').fromPackage).toBeUndefined();

    const cmp = (await call('compare_servers', { servers: ['io.github.one/alpha', 'com.gated/mcp', 'io.github.two/beta'] })) as { servers: Array<Record<string, unknown>>; measured: number; mostExpensive: string; cheapest: string; tokenSpread: number };
    expect(cmp.servers[0]).toMatchObject({ tokens: 1700, exact: true, source: 'server', package: null });
    expect(cmp.servers[1]).toMatchObject({ tokens: 33274, exact: true, toolCount: 24, source: 'package', package: '@gated/mcp-server', claudeTokens: null });
    expect(cmp.servers[2]).toMatchObject({ tokens: null, source: null });
    expect(cmp).toMatchObject({ measured: 2, cheapest: 'io.github.one/alpha', mostExpensive: 'com.gated/mcp', tokenSpread: 31574 });
    const md = (await rpc('tools/call', { name: 'compare_servers', arguments: { servers: ['io.github.one/alpha', 'com.gated/mcp'], format: 'markdown' } })).result?.content as Array<{ text: string }>;
    expect(md[0].text).toContain('package @gated/mcp-server');
  });
});
