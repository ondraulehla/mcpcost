/**
 * Reads the GitHub stars of the repositories that registry entries name, into a cache that the next run takes over.
 *
 *   node --import tsx probe/fetch-stars.ts --registry data/raw/registry-latest.json --cache data/cache/stars.json
 *   node --import tsx probe/fetch-stars.ts --repos modelcontextprotocol/servers,upstash/context7 --dry-run
 *
 * One GraphQL request for 100 repositories, and a count is read again after 7 days. The first run reads all of the
 * about 40 000 repositories (400 requests, some 20 minutes); --max is a safety limit. The database gets the first
 * counts in parts all the same: probe/build-data.ts gives them to the rows with the most stars first. Needs
 * GITHUB_TOKEN; without it the cache stays as it is. A failure of GitHub never fails the run: the board keeps the
 * counts it has.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pickRepos, readStars, repoKey, starsQuery, type StarsCache } from './stars.js';

const { values: args } = parseArgs({
  options: {
    registry: { type: 'string', default: 'data/raw/registry-latest.json' },
    cache: { type: 'string', default: 'data/cache/stars.json' },
    /** servers.json of the previous run: the repositories of servers that answer are read first. */
    previous: { type: 'string' },
    /** Comma-separated owner/name list: read these only and print the result. */
    repos: { type: 'string', default: '' },
    'dry-run': { type: 'boolean', default: false },
    max: { type: 'string', default: '60000' },
    'max-age-days': { type: 'string', default: '7' }
  }
});

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const cache: StarsCache = existsSync(args.cache!) ? JSON.parse(await readFile(args.cache!, 'utf8')) : {};
const now = new Date();

let keys: string[];
const first = new Set<string>();
if (args.repos) {
  keys = args.repos.split(',').map((r) => repoKey(`https://github.com/${r.trim()}`)).filter((k): k is string => !!k);
} else {
  const registry = JSON.parse(await readFile(args.registry!, 'utf8')) as Array<{ server: { repository?: { url?: string } } }>;
  keys = [...new Set(registry.map((e) => repoKey(e.server.repository?.url)).filter((k): k is string => !!k))];
  if (args.previous && existsSync(args.previous)) {
    for (const s of JSON.parse(await readFile(args.previous, 'utf8')) as Array<{ repo?: string; status: string }>) {
      const k = s.status === 'ok' ? repoKey(s.repo) : undefined;
      if (k) first.add(k);
    }
  }
  // A repository that no entry names any more leaves the cache.
  const named = new Set(keys);
  for (const k of Object.keys(cache)) if (!named.has(k)) delete cache[k];
}

const todo = args.repos ? keys : pickRepos(keys, cache, now, { max: Number(args.max), maxAgeDays: Number(args['max-age-days']), first });
let read = 0;
let missing = 0;
let stopped = '';
/** Waits for the secondary rate limit in this run. */
let waits = 0;
if (!token) stopped = 'GITHUB_TOKEN is not set';
for (let i = 0; i < todo.length && !stopped; i += 100) {
  const batch = todo.slice(i, i + 100);
  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'mcpcost-probe (+https://mcpcost.ulehla.dev/bot)' },
      body: JSON.stringify({ query: starsQuery(batch) }),
      signal: AbortSignal.timeout(30_000)
    });
    // GitHub slows a client that sends many requests in a short time (its secondary rate limit): HTTP 403 or 429,
    // often with Retry-After. On 2026-12-12 the first run stopped there after 17 requests. Wait, and try the batch again.
    if ((res.status === 403 || res.status === 429) && waits < 6) {
      waits++;
      const after = Number(res.headers.get('retry-after')) || 60;
      await new Promise((r) => setTimeout(r, Math.min(after, 180) * 1000));
      i -= 100;
      continue;
    }
    if (!res.ok) { stopped = `GitHub answered HTTP ${res.status}`; break; }
    // A repository that is gone gives an error for its field and null as its data: the answer still has the others.
    const body = (await res.json()) as { data?: Record<string, { stargazerCount?: number } | null> & { rateLimit?: { remaining?: number } }; errors?: Array<{ type?: string; message?: string }> };
    if (!body.data) { stopped = `GitHub gave no data: ${body.errors?.[0]?.message ?? 'no message'}`.slice(0, 200); break; }
    for (const [key, stars] of readStars(batch, body.data)) {
      cache[key] = { stars, at: now.toISOString() };
      read++;
      if (stars === null) missing++;
    }
    if ((body.data.rateLimit?.remaining ?? 1) < 5) stopped = 'the rate limit of the token is spent';
    // One request a second keeps the run under the secondary rate limit: 41 000 repositories take about ten minutes.
    await new Promise((r) => setTimeout(r, 1_000));
  } catch (e) {
    stopped = `request failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200);
  }
}

if (args.repos) {
  for (const k of keys) console.log(`${k}\t${cache[k] ? (cache[k].stars ?? 'not found') : 'not read'}`);
}
console.error(`stars: ${keys.length} repositories named, ${todo.length} to read, ${read} read (${missing} not found), ${Object.keys(cache).length} in the cache${stopped ? `; stopped: ${stopped}` : ''}`);
if (!args['dry-run']) {
  await mkdir(path.dirname(args.cache!), { recursive: true });
  await writeFile(args.cache!, JSON.stringify(cache));
}
