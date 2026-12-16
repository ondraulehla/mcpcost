import { env } from 'cloudflare:workers';
import { OFFICIAL } from './official';

/**
 * Pages by job: "MCP servers for Postgres". One page for each job in a fixed list, with the servers for that job that
 * answer, the ones with the most GitHub stars first, and for each one its status, how a client signs in, its tools
 * and their token cost.
 *
 * Why: a person, a search engine and an AI assistant ask "which MCP server for Postgres", and the board had no page
 * that answers it. The page of one server is one of 90 000 pages of one form, and the list with its filters is closed
 * to crawlers because each variant costs a database read. A page by job is a small, fixed set with a ranking that no
 * other page has. On 2026-12-13 the board had 1 impression in Google's AI features in 28 days.
 *
 * A job is found by words in the title and the description of a registry entry. The full-text index matches inside
 * words (trigrams), so "aws" also finds "laws": the rows are checked again here for the whole word.
 */
export interface Topic {
  slug: string;
  /** The job as a person names it: "Postgres", "browser automation". */
  name: string;
  /** Words or phrases of three characters or more. A server is for the job when its title or description has one. */
  words: string[];
  /** The products of the job whose makers publish a server of their own (brands of OFFICIAL). Those servers are first on the page. */
  brands?: string[];
}

export const TOPICS: Topic[] = [
  { slug: 'postgres', name: 'Postgres', words: ['postgres', 'postgresql'] },
  { slug: 'mysql', name: 'MySQL', words: ['mysql', 'mariadb'] },
  { slug: 'sqlite', name: 'SQLite', words: ['sqlite'] },
  { slug: 'mongodb', name: 'MongoDB', words: ['mongodb', 'mongo'], brands: ['MongoDB'] },
  { slug: 'redis', name: 'Redis', words: ['redis'], brands: ['Redis'] },
  { slug: 'github', name: 'GitHub', words: ['github'], brands: ['GitHub'] },
  { slug: 'gitlab', name: 'GitLab', words: ['gitlab'], brands: ['GitLab'] },
  { slug: 'slack', name: 'Slack', words: ['slack'] },
  { slug: 'discord', name: 'Discord', words: ['discord'] },
  { slug: 'telegram', name: 'Telegram', words: ['telegram'] },
  { slug: 'notion', name: 'Notion', words: ['notion'], brands: ['Notion'] },
  { slug: 'obsidian', name: 'Obsidian', words: ['obsidian'] },
  { slug: 'jira', name: 'Jira', words: ['jira'], brands: ['Atlassian'] },
  { slug: 'linear', name: 'Linear', words: ['linear.app', 'linear issues', 'linear issue', 'linear mcp', 'linear workspace', 'linear projects', 'linear tickets', 'linear teams'], brands: ['Linear'] },
  { slug: 'google-drive', name: 'Google Drive', words: ['google drive', 'gdrive'] },
  { slug: 'gmail', name: 'Gmail', words: ['gmail'] },
  { slug: 'google-calendar', name: 'Google Calendar', words: ['google calendar'] },
  { slug: 'email', name: 'email', words: ['email', 'e-mail', 'imap', 'smtp'] },
  { slug: 'browser', name: 'browser automation', words: ['playwright', 'puppeteer', 'browser automation', 'headless browser', 'selenium'] },
  { slug: 'web-search', name: 'web search', words: ['web search', 'search the web', 'search engine'] },
  { slug: 'web-scraping', name: 'web scraping', words: ['scraping', 'scraper', 'web scrape', 'crawler'] },
  { slug: 'filesystem', name: 'files', words: ['filesystem', 'file system', 'local files'] },
  { slug: 'memory', name: 'memory', words: ['memory', 'knowledge graph'] },
  { slug: 'docs', name: 'documentation', words: ['documentation', 'docs search', 'api docs', 'up-to-date docs', 'library docs'] },
  { slug: 'docker', name: 'Docker', words: ['docker'] },
  { slug: 'kubernetes', name: 'Kubernetes', words: ['kubernetes', 'k8s', 'kubectl'] },
  { slug: 'aws', name: 'AWS', words: ['aws', 'amazon web services'], brands: ['AWS'] },
  { slug: 'cloudflare', name: 'Cloudflare', words: ['cloudflare'], brands: ['Cloudflare'] },
  { slug: 'terraform', name: 'Terraform', words: ['terraform'], brands: ['Terraform'] },
  { slug: 'sentry', name: 'Sentry', words: ['sentry'], brands: ['Sentry'] },
  { slug: 'stripe', name: 'Stripe', words: ['stripe'], brands: ['Stripe'] },
  { slug: 'shopify', name: 'Shopify', words: ['shopify'] },
  { slug: 'figma', name: 'Figma', words: ['figma'], brands: ['Figma'] },
  { slug: 'pdf', name: 'PDF files', words: ['pdf'] },
  { slug: 'spreadsheets', name: 'spreadsheets', words: ['excel', 'spreadsheet', 'google sheets'] },
  { slug: 'youtube', name: 'YouTube', words: ['youtube'] },
  { slug: 'weather', name: 'weather', words: ['weather'] },
  { slug: 'maps', name: 'maps', words: ['google maps', 'openstreetmap', 'geocoding', 'maps api'], brands: ['Google Maps', 'Mapbox'] },
  { slug: 'stocks', name: 'stock market data', words: ['stock market', 'stock prices', 'stock data', 'equities'] },
  { slug: 'crypto', name: 'crypto', words: ['crypto', 'cryptocurrency', 'bitcoin', 'ethereum'] },
  { slug: 'images', name: 'image generation', words: ['image generation', 'generate images', 'text-to-image', 'text to image'] },
  { slug: 'code-execution', name: 'code execution', words: ['code execution', 'sandbox', 'run code', 'code interpreter'] }
];

/**
 * False while the star counts are not complete: the pages are then closed to search indexes and have no link from the
 * site or the sitemap. The first run of the star reader (2026-12-12) stopped after 1 700 of 41 000 repositories, so a
 * list "by stars" was not right yet. The run of 2026-12-14 read them all, and the tops of the pages were right: true
 * since 2026-12-15.
 */
export const TOPICS_LIVE = true;

export const topicOf = (slug: string | undefined): Topic | undefined => TOPICS.find((t) => t.slug === slug);

/** The full-text query of a job: one of its phrases, in the title or the description only (the name of each GitHub entry has "github"). */
export function topicMatch(topic: Topic): string {
  return `{title description} : (${topic.words.map((w) => `"${w.replace(/"/g, '')}"`).join(' OR ')})`;
}

/** The whole-word test of a job over one text. */
export function topicTest(topic: Topic): RegExp {
  const escaped = topic.words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]+/g, '[ -]+'));
  return new RegExp(`(?<![a-z0-9])(?:${escaped.join('|')})(?![a-z0-9])`, 'i');
}

export interface TopicRow {
  name: string;
  title: string | null;
  description: string | null;
  host: string;
  transport: string;
  status: string;
  auth_kind: string | null;
  tool_count: number | null;
  claude_tokens: number | null;
  tools_tokens: number | null;
  stars: number | null;
  npm_downloads?: number | null;
  repo: string | null;
}

/** The statuses of a server that a person can use: it lists its tools, or it is up and asks for sign-in or payment. */
const USABLE = "('ok', 'auth', 'payment')";
/** Rows that the query gives back, before the whole-word test and the limit for one repository. */
const CANDIDATES = 300;
/** Rows on a page. */
export const TOPIC_ROWS = 25;

/**
 * The rows of a page from the candidates: the whole-word test, and at most two servers of one repository (a
 * repository with fifty servers gives each of them its stars, and would fill the page).
 */
export function pickRows(topic: Topic, candidates: TopicRow[], limit = TOPIC_ROWS): TopicRow[] {
  const test = topicTest(topic);
  const perRepo = new Map<string, number>();
  const out: TopicRow[] = [];
  for (const r of candidates) {
    if (!test.test(`${r.title ?? ''} ${r.description ?? ''}`)) continue;
    const repo = r.repo?.toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
    if (repo) {
      const n = perRepo.get(repo) ?? 0;
      if (n >= 2) continue;
      perRepo.set(repo, n + 1);
    }
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

/** The registry names of the makers' own servers for a job. */
export const officialNames = (topic: Topic): string[] => (topic.brands ?? []).flatMap((b) => OFFICIAL.find((o) => o.brand === b)?.names ?? []);

/** The makers' own servers first, in the order of the list, then the rows of the search without them. */
export function withOfficial(topic: Topic, official: TopicRow[], candidates: TopicRow[]): TopicRow[] {
  const names = officialNames(topic);
  const first = names.map((n) => official.find((r) => r.name === n)).filter((r): r is TopicRow => !!r);
  return [...first, ...pickRows(topic, candidates.filter((r) => !names.includes(r.name)), TOPIC_ROWS - first.length)];
}

export interface TopicPicks {
  official: TopicRow[];
  /** The most GitHub stars. */
  starred?: TopicRow;
  /** The most npm downloads in seven days. */
  downloaded?: TopicRow;
  /** The fewest context tokens, of the servers that listed their tools. */
  lightest?: TopicRow;
  heaviest?: TopicRow;
}

/** The short answer of a page: which server to look at first, by three different measures. */
export function topicPicks(topic: Topic, rows: TopicRow[]): TopicPicks {
  const names = officialNames(topic);
  const most = (list: TopicRow[], of: (r: TopicRow) => number | null | undefined): TopicRow | undefined =>
    list.reduce<TopicRow | undefined>((best, r) => ((of(r) ?? -1) > (best ? (of(best) ?? -1) : -1) ? r : best), undefined);
  const counted = rows.filter((r) => r.status === 'ok' && shownTokens(r) != null && (r.tool_count ?? 0) > 0);
  return {
    official: rows.filter((r) => names.includes(r.name)),
    starred: most(rows, (r) => r.stars || null),
    downloaded: most(rows, (r) => r.npm_downloads || null),
    lightest: most(counted, (r) => 1e9 - shownTokens(r)!),
    heaviest: most(counted, shownTokens)
  };
}

export interface TopicData {
  rows: TopicRow[];
  /** The day of the data, UTC. */
  day: string;
}

const ROW_COLUMNS = ['name', 'title', 'description', 'host', 'transport', 'status', 'auth_kind', 'tool_count', 'claude_tokens', 'tools_tokens', 'stars', 'npm_downloads', 'repo'].map((c) => `servers.${c}`).join(', ');

/** The makers' own servers by name, and the candidates of the job: the servers with the most stars first, then the ones with the most tools. */
async function readTopic(db: D1Database, topic: Topic): Promise<TopicRow[]> {
  const names = officialNames(topic);
  const search = db
    .prepare(
      `SELECT ${ROW_COLUMNS}
        FROM (SELECT rowid AS match_rowid FROM servers_fts WHERE servers_fts MATCH ? LIMIT 6000) AS m
        CROSS JOIN servers ON servers.rowid = m.match_rowid
        WHERE servers.status IN ${USABLE}
        ORDER BY servers.stars IS NULL, servers.stars DESC, servers.tool_count DESC, servers.name
        LIMIT ?`
    )
    .bind(topicMatch(topic), CANDIDATES)
    .all<TopicRow>();
  const official = names.length
    ? db.prepare(`SELECT ${ROW_COLUMNS} FROM servers WHERE name IN (${names.map(() => '?').join(',')}) AND status IN ${USABLE}`).bind(...names).all<TopicRow>()
    : undefined;
  return withOfficial(topic, (await official)?.results ?? [], (await search).results);
}

const memo = new Map<string, TopicData>();
/** Never a page: only the key of a day's data in the edge cache. */
const dataKey = (slug: string, day: string) => new Request(`https://mcpcost.ulehla.dev/__data/topic-3/${slug}/${day}`, { method: 'GET' });

/**
 * The rows of a job. The search is read once for a UTC day and kept in the isolate and in the edge cache, as the
 * crawler pages do (crawlers.ts): the page cache by URL starts anew at each deploy, and crawlers walk every page.
 * A db given by the caller is read directly, for the tests.
 */
export async function topicData(topic: Topic, db?: D1Database): Promise<TopicData> {
  const day = new Date().toISOString().slice(0, 10);
  if (db) return { rows: await readTopic(db, topic), day };
  const have = memo.get(topic.slug);
  if (have?.day === day) return have;
  const edge = typeof caches === 'undefined' ? undefined : (caches as unknown as { default?: Cache }).default;
  let data: TopicData | undefined;
  try {
    const hit = await edge?.match(dataKey(topic.slug, day));
    if (hit) data = (await hit.json()) as TopicData;
  } catch {
    // The cache does not answer: read the table.
  }
  if (!data) {
    data = { rows: await readTopic((env as unknown as { DB: D1Database }).DB, topic), day };
    try {
      await edge?.put(dataKey(topic.slug, day), new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=86400' } }));
    } catch {
      // A day without the edge cache costs reads, not a page.
    }
  }
  memo.set(topic.slug, data);
  return data;
}

/** The token count that the board shows for a row: the exact one, else the estimate. */
export const shownTokens = (r: Pick<TopicRow, 'claude_tokens' | 'tools_tokens'>): number | null => r.claude_tokens ?? r.tools_tokens;
