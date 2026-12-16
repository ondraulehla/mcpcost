/**
 * Reads the npm downloads of the last seven days for the packages that registry entries name, into a cache that the
 * next run takes over.
 *
 *   node --import tsx probe/fetch-downloads.ts --registry data/raw/registry-latest.json --cache data/cache/downloads.json
 *   node --import tsx probe/fetch-downloads.ts --packages @playwright/mcp,mcpcost --dry-run
 *
 * npm takes some 45 requests a minute from one address (measured 2026-12-16) and then answers HTTP 429. A package
 * with a scope needs a request of its own, and there are about 10 000 of them, so a run reads --max-scoped of them:
 * the ones never read first, by the stars of the server, then the oldest counts. The first fill takes about 17 days.
 * A failure of npm never fails the run: the board keeps the counts it has.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { downloadRequests, npmPackageOf, readDownloads, type DownloadsCache } from './downloads.js';
import { pickStale } from './stars.js';

const { values: args } = parseArgs({
  options: {
    registry: { type: 'string', default: 'data/raw/registry-latest.json' },
    cache: { type: 'string', default: 'data/cache/downloads.json' },
    /** servers.json of the previous run: the packages of servers that answer are read first, the most stars before the others. */
    previous: { type: 'string' },
    /** Comma-separated packages: read these only and print the result. */
    packages: { type: 'string', default: '' },
    'dry-run': { type: 'boolean', default: false },
    'max-scoped': { type: 'string', default: '600' },
    'max-age-days': { type: 'string', default: '7' },
    'gap-ms': { type: 'string', default: '1400' }
  }
});

const cache: DownloadsCache = existsSync(args.cache!) ? JSON.parse(await readFile(args.cache!, 'utf8')) : {};
const now = new Date();
let names: string[];
const rank = new Map<string, number>();
if (args.packages) names = args.packages.split(',').map((p) => p.trim()).filter(Boolean);
else {
  const registry = JSON.parse(await readFile(args.registry!, 'utf8')) as Array<{ server: { name: string; remotes?: unknown[]; packages?: Array<{ registryType: string; identifier: string }> } }>;
  const before = new Map<string, { url?: string; status: string; stars?: number }>();
  if (args.previous && existsSync(args.previous)) {
    for (const s of JSON.parse(await readFile(args.previous, 'utf8')) as Array<{ name: string; url?: string; status: string; stars?: number }>) before.set(s.name, s);
  }
  for (const { server } of registry) {
    const row = before.get(server.name);
    const pkg = npmPackageOf(row?.url, server.packages);
    if (pkg) rank.set(pkg, Math.max(rank.get(pkg) ?? 0, (row?.status === 'ok' || row?.status === 'auth' ? 1 : 0) + (row?.stars ?? 0)));
  }
  names = [...rank.keys()];
  // A package that no entry names any more leaves the cache.
  for (const k of Object.keys(cache)) if (!rank.has(k)) delete cache[k];
}

const todo = args.packages ? names : pickStale(names, cache, now, { max: Infinity, maxAgeDays: Number(args['max-age-days']), rank });
const requests = downloadRequests(todo, Number(args['max-scoped']));
let read = 0;
let stopped = '';
let waits = 0;
for (let i = 0; i < requests.length && !stopped; i++) {
  const batch = requests[i];
  try {
    const res = await fetch(`https://api.npmjs.org/downloads/point/last-week/${batch.join(',')}`, {
      headers: { 'user-agent': 'mcpcost-probe (+https://mcpcost.ulehla.dev/bot)' },
      signal: AbortSignal.timeout(30_000)
    });
    if (res.status === 429) {
      if (++waits > 10) { stopped = 'npm kept answering HTTP 429'; break; }
      await new Promise((r) => setTimeout(r, 30_000));
      i--;
      continue;
    }
    // One package alone that npm does not know gives 404: that is an answer.
    if (!res.ok && !(res.status === 404 && batch.length === 1)) { stopped = `npm answered HTTP ${res.status}`; break; }
    for (const [name, n] of readDownloads(batch, res.ok ? await res.json() : null)) {
      cache[name] = { n, at: now.toISOString() };
      read++;
    }
    await new Promise((r) => setTimeout(r, Number(args['gap-ms'])));
  } catch (e) {
    stopped = `request failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200);
  }
}

if (args.packages) for (const n of names) console.log(`${n}\t${cache[n]?.n ?? 'no count'}`);
console.error(`downloads: ${names.length} npm packages named, ${todo.length} to read, ${read} read in ${requests.length} requests, ${waits} waits, ${Object.keys(cache).length} in the cache${stopped ? `; stopped: ${stopped}` : ''}`);
if (!args['dry-run']) {
  await mkdir(path.dirname(args.cache!), { recursive: true });
  await writeFile(args.cache!, JSON.stringify(cache));
}
