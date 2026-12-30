import { describe, expect, it } from 'vitest';
import { memoryD1 } from './d1';
import { buildCrawlers, crawlerData, isNamedCrawler, perDay, productName, slugOf, storedCrawlerData, type AgentCounts } from '../src/lib/crawlers';

/**
 * The crawler pages (src/lib/crawlers.ts) show clients by name. The rules must keep out every name that can stand
 * for one person: a library, a browser, an MCP client, a client with no name. The texts here are User-Agent texts
 * that came to the board's MCP server in November 2026.
 */
const SENTINEL = 'SentinelOracle/0.1 (+https://glimind.com/opt-out; liveness-only, never invokes tools)';
const row = (agent: string, more: Partial<AgentCounts> = {}): AgentCounts => ({ agent, days: 7, first: '2026-11-22', last: '2026-11-28', requests: 70, initialize: 35, lists: 35, calls: 0, gets: 0, rest: 0, clients: null, ...more });

describe('productName', () => {
  it('is the part before the version and the comment', () => {
    expect(productName(SENTINEL)).toBe('SentinelOracle');
    expect(productName('mcptry.com indexer (+https://mcptry.com/about)')).toBe('mcptry.com indexer');
    expect(productName('heldfast (+https://github.com/rufat325/heldfast)')).toBe('heldfast');
    expect(productName('MCPWatch/0.1.0 ([email]) longitudinal MCP security research')).toBe('MCPWatch');
    expect(productName('agent-world-probe/py-0.95 (research; MCP census)')).toBe('agent-world-probe');
    expect(productName('ElectraIndexBot/1.0 (+https://electraindex.com/sources#live-check), pg_net/0.20.4')).toBe('ElectraIndexBot');
  });
  it('takes the name after "compatible;" from a browser text, and gives a browser no name', () => {
    expect(productName('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Amazonbot/0.1; +https://developer.amazon.com/support/amazonbot)')).toBe('Amazonbot');
    expect(productName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36')).toBe('');
  });
  it('gives a slug with letters, digits and hyphens only', () => {
    expect(slugOf('mcptry.com indexer')).toBe('mcptry-com-indexer');
    expect(slugOf('7Maps-bot')).toBe('7maps-bot');
  });
});

describe('isNamedCrawler', () => {
  it('takes a client that gives an address or says what it does', () => {
    for (const a of [SENTINEL, 'mcpbeat/0.1 (+https://mcpbeat.com/bot/; liveness check)', 'mcplantern-check/0.2', 'mcp-index/0.1 (+https://github.com/0xQuez/mcp-index)', 'sniffmcp-crawler/0.5.1 (MCP ecosystem research; list calls only, ~1 probe/day)']) expect(isNamedCrawler(a), a).toBe(true);
  });
  it('keeps out libraries, runtimes, browsers, MCP clients, the board itself and a client with no name', () => {
    for (const a of ['', 'node', 'undici', 'python-httpx/0.28.1', 'python-requests/2.33.0', 'Go-http-client/2.0', 'curl/8.5.0', 'Deno/2.9.6', 'ai-sdk/0.0.0-test bun/1.4.2', 'mcp/1.0.0', 'browser', 'Claude-User', 'mcpcost/0.3.4 (mcpcost; +https://github.com/ondraulehla/mcpcost)']) expect(isNamedCrawler(a), a).toBe(false);
  });
  it('keeps out a name that says nothing about what the client is', () => {
    for (const a of ['Talaria', 'coda-agent-runtime', 'grid-station', 'Enerlio GmbH FACTANKER [email]']) expect(isNamedCrawler(a), a).toBe(false);
  });
});

describe('buildCrawlers', () => {
  it('puts the texts of one product on one page, with its tools and client names', () => {
    const a = 'BrickBlueBot/0.1 (+https://brick.blue/bot?h=mcpcost.ulehla.dev; agentic-web registry)';
    const b = 'BrickBlueBot/0.1 (+https://brick.blue/bot; agentic-web registry)';
    const [c] = buildCrawlers(
      [row(b, { requests: 12, days: 3, first: '2026-11-26', calls: 0, clients: 'BrickBlueBot' }), row(a, { requests: 128, days: 8, last: '2026-11-29', calls: 32, clients: 'BrickBlueBot,brick (your listing: https://example.com/x)' })],
      [{ agent: a, tool: 'check_server', calls: 10 }, { agent: a, tool: 'lookup_server', calls: 22 }]
    );
    expect(c).toMatchObject({ slug: 'brickbluebot', name: 'BrickBlueBot', agents: [a, b], url: 'https://brick.blue/bot', clients: ['BrickBlueBot', 'brick'], days: 8, first: '2026-11-22', last: '2026-11-29', requests: 140, calls: 32, saysNoCalls: false });
    expect(c.tools).toEqual([{ tool: 'lookup_server', calls: 22 }, { tool: 'check_server', calls: 10 }]);
  });
  it('reads when a crawler says that it calls no tools, and not when it says that it calls some', () => {
    const says = (agent: string) => buildCrawlers([row(agent)])[0].saysNoCalls;
    expect(says(SENTINEL)).toBe(true);
    expect(says('PluginboardBot/1.0 (+https://pluginboard.ai/trust; lists tools, never calls them)')).toBe(true);
    expect(says('histor/0.12.0 (+https://histor.modelmarket.dev/#crawler; read-only: discover + tools/list)')).toBe(true);
    expect(says('ai-pulse-mcp-probe/0.1 (read-only: initialize + tools/list; no tool calls)')).toBe(true);
    expect(says('mcpbeat/0.1 (+https://mcpbeat.com/bot/; liveness check)')).toBe(false);
    expect(says('BotsRated-mcp-probe/0.5 (unauthenticated initialize + tools/list; unpaid tools/call only on tools that state a price)')).toBe(false);
    expect(says('earmuffin-demo/0.1 (+https://earmuffin.com; recording a demo: initialize, tools/list, a few calls to tools marked read-only)')).toBe(false);
  });
  it('shows a crawler only when it came on two days and sent five requests', () => {
    expect(buildCrawlers([row(SENTINEL, { days: 1 })])).toEqual([]);
    expect(buildCrawlers([row(SENTINEL, { days: 2, requests: 4 })])).toEqual([]);
    expect(buildCrawlers([row(SENTINEL, { days: 2, requests: 5 })])).toHaveLength(1);
  });
  it('puts the crawler with the most requests first, and leaves the others out', () => {
    const list = buildCrawlers([row('node', { requests: 900 }), row('mcplantern-check/0.2', { requests: 54 }), row(SENTINEL, { requests: 1828 }), row('Claude-User', { requests: 394 })]);
    expect(list.map((c) => c.slug)).toEqual(['sentineloracle', 'mcplantern-check']);
  });
  it('gives requests a day with one decimal under ten', () => {
    expect(perDay({ requests: 1828, days: 8 })).toBe('229');
    expect(perDay({ requests: 54, days: 7 })).toBe('7.7');
    expect(perDay({ requests: 14, days: 7 })).toBe('2');
  });
});

describe('crawlerData', () => {
  it('reads the counts table: the crawlers, their tools, and the totals with the clients that are not shown', async () => {
    const db = memoryD1();
    const add = db.sql.prepare('INSERT INTO mcp_use (day, agent, client, method, tool, count) VALUES (?, ?, ?, ?, ?, ?)');
    for (const day of ['2026-11-23', '2026-11-24']) {
      add.run(day, SENTINEL, 'glimind-probe', 'initialize', '', 10);
      add.run(day, SENTINEL, '', 'tools/list', '', 10);
      add.run(day, 'KitScout-LiveCheck/0.1 (+https://kitscout.dev; MCP registry health check)', 'kitscout-live-check', 'initialize', '', 2);
      add.run(day, 'KitScout-LiveCheck/0.1 (+https://kitscout.dev; MCP registry health check)', '', 'tools/call', 'lookup_server', 3);
      add.run(day, 'KitScout-LiveCheck/0.1 (+https://kitscout.dev; MCP registry health check)', '', 'GET', '', 1);
      add.run(day, 'node', 'someone', 'initialize', '', 5);
    }
    const data = await crawlerData(db.d1);
    expect(data.measured).toEqual({ days: 2, first: '2026-11-23', last: '2026-11-24', requests: 62, agents: 3 });
    expect(data.shown).toBe(52);
    expect(data.crawlers.map((c) => [c.slug, c.requests, c.initialize, c.lists, c.calls, c.gets, c.clients])).toEqual([
      ['sentineloracle', 40, 20, 20, 0, 0, ['glimind-probe']],
      ['kitscout-livecheck', 12, 4, 0, 6, 2, ['kitscout-live-check']]
    ]);
    expect(data.crawlers[1].tools).toEqual([{ tool: 'lookup_server', calls: 6 }]);
  });
  it('gives an empty list for a table with no rows', async () => {
    expect(await crawlerData(memoryD1().d1)).toEqual({ crawlers: [], shown: 0, measured: { days: 0, first: '', last: '', requests: 0, agents: 0 } });
  });
});

describe('storedCrawlerData', () => {
  const seed = (db: ReturnType<typeof memoryD1>, count: number) => {
    const add = db.sql.prepare('INSERT OR REPLACE INTO mcp_use (day, agent, client, method, tool, count) VALUES (?, ?, ?, ?, ?, ?)');
    for (const day of ['2026-11-23', '2026-11-24']) add.run(day, SENTINEL, 'glimind-probe', 'initialize', '', count);
  };
  it('writes the day\'s row at the first read and reads only that row after it', async () => {
    const db = memoryD1();
    seed(db, 10);
    const first = await storedCrawlerData(db.d1, '2026-12-30');
    expect(first.measured.requests).toBe(20);
    expect(db.sql.prepare('SELECT day FROM crawler_days').all()).toEqual([{ day: '2026-12-30' }]);
    // The counts change in the day: the row holds the day's first answer.
    seed(db, 99);
    expect(await storedCrawlerData(db.d1, '2026-12-30')).toEqual(first);
  });
  it('reads the counts again on the next day and keeps one row', async () => {
    const db = memoryD1();
    seed(db, 10);
    await storedCrawlerData(db.d1, '2026-12-30');
    seed(db, 99);
    expect((await storedCrawlerData(db.d1, '2026-12-31')).measured.requests).toBe(198);
    expect(db.sql.prepare('SELECT day FROM crawler_days').all()).toEqual([{ day: '2026-12-31' }]);
  });
  it('reads the counts when the table is not there or the row is not JSON', async () => {
    const db = memoryD1();
    seed(db, 10);
    db.sql.prepare("INSERT INTO crawler_days (day, data) VALUES ('2026-12-30', 'not json')").run();
    expect((await storedCrawlerData(db.d1, '2026-12-30')).measured.requests).toBe(20);
    db.sql.exec('DROP TABLE crawler_days');
    expect((await storedCrawlerData(db.d1, '2026-12-30')).measured.requests).toBe(20);
  });
});
