import { env } from 'cloudflare:workers';

/**
 * The crawlers and probes that call the board's own MCP server, from the daily counts in the table mcp_use
 * (src/lib/mcp-use.ts): directories, monitors and research crawlers that walk the MCP registry. A publisher who
 * finds one of these names in a server log gets a page that says what it is and what it sends.
 *
 * Only a client that names itself as a crawler is shown: its User-Agent gives an address or says what it does.
 * A library name (node, python-httpx), a browser, an MCP client of a person and a client with no name stay out,
 * since such a name can stand for one person. A crawler must come on two days or more and send five requests or
 * more. The counts are from one server, this one, so they say what a crawler sent here, not all that it does.
 */

/** One User-Agent text with its counts, as the query reads it. */
export interface AgentCounts {
  agent: string;
  days: number;
  first: string;
  last: string;
  requests: number;
  initialize: number;
  lists: number;
  calls: number;
  gets: number;
  rest: number;
  /** The client names of its initialize requests, joined with commas; null when it sent none. */
  clients: string | null;
}

export interface Crawler {
  slug: string;
  name: string;
  /** Its User-Agent texts, the one with the most requests first. */
  agents: string[];
  /** The address it gives in the User-Agent, when it gives one. */
  url?: string;
  /** The client names it gives in initialize. */
  clients: string[];
  /** The days it came on, the most of any of its User-Agent texts. */
  days: number;
  first: string;
  last: string;
  requests: number;
  initialize: number;
  lists: number;
  calls: number;
  gets: number;
  rest: number;
  /** The tools it called, the most calls first. "unknown" is a tool name that this server does not have. */
  tools: Array<{ tool: string; calls: number }>;
  /** Its User-Agent says that it calls no tools. */
  saysNoCalls: boolean;
}

/** HTTP libraries, runtimes, browsers and MCP clients of people: not a crawler's own name. "mcp" is the name the Python SDK sends. */
const GENERIC = /^(?:node|undici|deno|bun|curl|wget|axios|okhttp|got|aiohttp|httpx|reqwest|java|ruby|php|mcp|browser|claude-user|mcpcost|ai-sdk.*|python-.*|go-http-client)$/i;
/** A word that says what the client does. */
const KIND = /bot\b|probe|prober|crawl|spider|check|scan|index|collector|liveness|health|monitor|census|observ|verif|research|directory|catalog|radar|audit|archive|uptime/i;
const ADDRESS = /https?:\/\/[^\s;,)]+/;
/**
 * The texts in which a crawler says that it calls no tool. "read-only" alone is not one: some crawlers call the tools
 * that a server marks as read-only. A text that names tools/call is not one either.
 */
const NO_CALLS = /never (?:invokes|calls)|no tool calls|list[- ]only|list calls only|liveness-only|reachability check only|(?:initialize|discover) (?:\+|and) (?:tools\/)?list/i;
const saysNoCalls = (agent: string) => NO_CALLS.test(agent) && !/tools\/call/i.test(agent);

/** The name of the product in a User-Agent text: the part before the version and the comment. */
export function productName(agent: string): string {
  // A crawler that sends a browser's text puts its own name after "compatible;".
  const compatible = /^Mozilla\/[\d.]+ .*?compatible;\s*([^;/)]+)/i.exec(agent);
  if (compatible) return compatible[1].trim();
  if (/^Mozilla\//i.test(agent)) return '';
  const head = agent.split(/\s*\(|,/)[0].replace(/\[email\]/g, '').trim();
  return head.replace(/\/[^\s/]*$/, '').trim();
}

export function slugOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** The client names itself as a crawler: a product name of its own, and an address or a word that says what it does. */
export function isNamedCrawler(agent: string): boolean {
  const name = productName(agent);
  if (!name || GENERIC.test(name) || !slugOf(name)) return false;
  return ADDRESS.test(agent) || KIND.test(agent);
}

/** The crawlers to show, the one with the most requests first. tools has one row for each agent and tool it called. */
export function buildCrawlers(rows: AgentCounts[], tools: Array<{ agent: string; tool: string; calls: number }> = []): Crawler[] {
  const bySlug = new Map<string, Crawler & { top: number }>();
  for (const r of [...rows].sort((a, b) => b.requests - a.requests)) {
    if (!isNamedCrawler(r.agent)) continue;
    const name = productName(r.agent);
    const slug = slugOf(name);
    const c = bySlug.get(slug) ?? { slug, name, agents: [], clients: [], days: 0, first: r.first, last: r.last, requests: 0, initialize: 0, lists: 0, calls: 0, gets: 0, rest: 0, tools: [], saysNoCalls: false, top: r.requests };
    c.agents.push(r.agent);
    // The address without a query: one crawler puts the host it calls in it.
    c.url ??= ADDRESS.exec(r.agent)?.[0].replace(/\?.*$/, '');
    // A client name can carry a comment in brackets: the name is the part before it.
    for (const client of (r.clients ?? '').split(',').map((s) => s.split('(')[0].trim()).filter(Boolean)) if (!c.clients.includes(client)) c.clients.push(client);
    c.days = Math.max(c.days, r.days);
    if (r.first < c.first) c.first = r.first;
    if (r.last > c.last) c.last = r.last;
    for (const k of ['requests', 'initialize', 'lists', 'calls', 'gets', 'rest'] as const) c[k] += r[k];
    c.saysNoCalls ||= saysNoCalls(r.agent);
    for (const t of tools) {
      if (t.agent !== r.agent) continue;
      const have = c.tools.find((x) => x.tool === t.tool);
      if (have) have.calls += t.calls;
      else c.tools.push({ tool: t.tool, calls: t.calls });
    }
    bySlug.set(slug, c);
  }
  return [...bySlug.values()]
    .filter((c) => c.days >= 2 && c.requests >= 5)
    .map(({ top: _top, ...c }) => ({ ...c, tools: c.tools.sort((a, b) => b.calls - a.calls) }))
    .sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));
}

export interface CrawlerData {
  crawlers: Crawler[];
  /** The requests of the crawlers shown, of measured.requests. */
  shown: number;
  /** The days with counts, and all requests and User-Agent texts in them, the ones not shown too. */
  measured: { days: number; first: string; last: string; requests: number; agents: number };
}

/** The whole table in three reads: about 14,000 rows read on 2026-12-01, and more each day. */
async function readCrawlerData(db: D1Database): Promise<CrawlerData> {
  const sum = (method: string) => `sum(CASE WHEN method = '${method}' THEN count ELSE 0 END)`;
  const [agents, tools, span] = await Promise.all([
    db
      .prepare(
        `SELECT agent, count(DISTINCT day) AS days, min(day) AS first, max(day) AS last, sum(count) AS requests,
          ${sum('initialize')} AS initialize, ${sum('tools/list')} AS lists, ${sum('tools/call')} AS calls, ${sum('GET')} AS gets,
          sum(CASE WHEN method NOT IN ('initialize', 'tools/list', 'tools/call', 'GET') THEN count ELSE 0 END) AS rest,
          group_concat(DISTINCT CASE WHEN client != '' THEN client END) AS clients
          FROM mcp_use GROUP BY agent`
      )
      .all<AgentCounts>(),
    db.prepare("SELECT agent, tool, sum(count) AS calls FROM mcp_use WHERE method = 'tools/call' GROUP BY agent, tool").all<{ agent: string; tool: string; calls: number }>(),
    db.prepare('SELECT count(DISTINCT day) AS days, min(day) AS first, max(day) AS last, coalesce(sum(count), 0) AS requests, count(DISTINCT agent) AS agents FROM mcp_use').first<CrawlerData['measured']>()
  ]);
  const crawlers = buildCrawlers(agents.results, tools.results);
  return { crawlers, shown: crawlers.reduce((a, c) => a + c.requests, 0), measured: { days: span?.days ?? 0, first: span?.first ?? '', last: span?.last ?? '', requests: span?.requests ?? 0, agents: span?.agents ?? 0 } };
}

/**
 * The day's data from its row in crawler_days, or from the counts table when the row is not there: then the row is
 * written for the readers that come after. The edge cache is one for each Cloudflare data center, so without the row
 * each data center read the whole counts table once a day: on 2026-12-30 that was about 2.3 of the 2.4 million rows
 * read in eight hours. A row costs one row read. A database with no crawler_days table (a deploy before its schema)
 * and a row that is not JSON fall back to the counts table.
 */
export async function storedCrawlerData(db: D1Database, day: string): Promise<CrawlerData> {
  try {
    const row = await db.prepare('SELECT data FROM crawler_days WHERE day = ?').bind(day).first<{ data: string }>();
    if (row) return JSON.parse(row.data) as CrawlerData;
  } catch {
    // No table or no JSON: read the counts.
  }
  const data = await readCrawlerData(db);
  try {
    await db.prepare('INSERT OR REPLACE INTO crawler_days (day, data) VALUES (?, ?)').bind(day, JSON.stringify(data)).run();
    await db.prepare('DELETE FROM crawler_days WHERE day < ?').bind(day).run();
  } catch {
    // A day without the row costs reads, not a page.
  }
  return data;
}

/** The data of the UTC day in this isolate. */
let memo: { day: string; data: CrawlerData } | undefined;
/** Never a page: only the key of the day's data in the edge cache. */
const dataKey = (day: string) => new Request(`https://mcpcost.ulehla.dev/__data/crawlers/${day}`, { method: 'GET' });

/**
 * Every crawler. The counts table is read once for a UTC day: the result stays in the isolate, in the edge cache of
 * the data center and in one row of crawler_days, and the 101 crawler pages, the list and the sitemap take it from
 * there. Without that, each page render read the whole table three times, and on 2026-12-01 these reads were 3.7 of
 * the day's 6.1 million rows read (the pages are cached by URL, but each deploy starts that cache anew). A db given by
 * the caller is read directly, for the tests.
 */
export async function crawlerData(db?: D1Database): Promise<CrawlerData> {
  if (db) return readCrawlerData(db);
  const day = new Date().toISOString().slice(0, 10);
  if (memo?.day === day) return memo.data;
  const edge = typeof caches === 'undefined' ? undefined : (caches as unknown as { default?: Cache }).default;
  let data: CrawlerData | undefined;
  try {
    const hit = await edge?.match(dataKey(day));
    if (hit) data = (await hit.json()) as CrawlerData;
  } catch {
    // The cache does not answer: read the row.
  }
  if (!data) {
    data = await storedCrawlerData((env as unknown as { DB: D1Database }).DB, day);
    try {
      await edge?.put(dataKey(day), new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=86400' } }));
    } catch {
      // A day without the edge cache costs one row read for each isolate, not a page.
    }
  }
  memo = { day, data };
  return data;
}

/** Requests on a day that the crawler came, as a whole number, or one decimal under ten. */
export function perDay(c: Pick<Crawler, 'requests' | 'days'>): string {
  const n = c.requests / Math.max(c.days, 1);
  return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
}
