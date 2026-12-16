/**
 * GitHub stars of the repositories that registry entries name: the pure parts. probe/fetch-stars.ts reads them from
 * GitHub, and probe/build-data.ts puts them on the rows.
 *
 * Why the board has them: its tools sort servers by token cost, and the cheapest server for a job is often one that
 * few people use. In a test of 2026-12-10 an assistant that looked for a Postgres server took its candidates from
 * the cheapest rows. The stars of a repository are not a mark of quality, and a repository with many servers gives
 * each of them the same count. They are the one sign of use that the registry itself gives a way to: about 55,000
 * of 89,000 rows name a GitHub repository.
 */

/** The count of one repository, and when it was read. null: GitHub has no such repository (deleted, private, renamed away). */
export interface StarsEntry {
  stars: number | null;
  at: string;
}
export type StarsCache = Record<string, StarsEntry>;

/** owner/name in lower case from a repository URL on GitHub: the key of the cache. A path below the repository is cut. */
export function repoKey(url: string | undefined | null): string | undefined {
  if (!url) return undefined;
  const m = /^(?:git\+)?(?:https?:\/\/|git@)?(?:www\.)?github\.com[/:]([A-Za-z0-9][\w.-]*)\/([\w.-]+?)(?:\.git)?(?:[/#?].*)?$/i.exec(url.trim());
  if (!m || m[2] === '.' || m[2] === '..') return undefined;
  return `${m[1]}/${m[2]}`.toLowerCase();
}

/**
 * The repositories to read in this run, at most max: first the ones never read (the ones in `first` before the
 * others, so the servers that answer get their count in the first days), then the ones read longest ago, when that
 * is maxAgeDays or more.
 */
export function pickRepos(keys: Iterable<string>, cache: StarsCache, now: Date, opts: { max: number; maxAgeDays: number; first?: ReadonlySet<string> }): string[] {
  return pickStale(keys, cache, now, { max: opts.max, maxAgeDays: opts.maxAgeDays, rank: new Map([...(opts.first ?? [])].map((k) => [k, 1])) });
}

/** The same for any cache with a date: the keys never read, the highest rank first, then the oldest ones. */
export function pickStale(keys: Iterable<string>, cache: Record<string, { at: string }>, now: Date, opts: { max: number; maxAgeDays: number; rank?: ReadonlyMap<string, number> }): string[] {
  const fresh: string[] = [];
  const stale: Array<{ key: string; at: string }> = [];
  const cutoff = new Date(now.getTime() - opts.maxAgeDays * 86_400_000).toISOString();
  for (const key of new Set(keys)) {
    const have = cache[key];
    if (!have) fresh.push(key);
    else if (have.at <= cutoff) stale.push({ key, at: have.at });
  }
  fresh.sort((a, b) => (opts.rank?.get(b) ?? 0) - (opts.rank?.get(a) ?? 0) || a.localeCompare(b));
  stale.sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
  return [...fresh, ...stale.map((s) => s.key)].slice(0, Math.max(0, opts.max));
}

/** One GraphQL query for up to 100 repositories: r0, r1, ... in the order of keys. A key is [\w.-]+/[\w.-]+, so it needs no escape. */
export function starsQuery(keys: string[]): string {
  const fields = keys.map((key, i) => {
    const [owner, name] = key.split('/');
    return `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { stargazerCount }`;
  });
  return `query { ${fields.join(' ')} rateLimit { remaining } }`;
}

/** The counts of a GraphQL answer, by key. A repository that GitHub does not find is null; a key with no answer is left out. */
export function readStars(keys: string[], data: Record<string, { stargazerCount?: number } | null> | null | undefined): Map<string, number | null> {
  const out = new Map<string, number | null>();
  if (!data) return out;
  keys.forEach((key, i) => {
    const r = data[`r${i}`];
    if (r === null) out.set(key, null);
    else if (r && Number.isInteger(r.stargazerCount)) out.set(key, r.stargazerCount!);
  });
  return out;
}

/**
 * The rows that get a count for the first time in this run, at most max: the ones with the most stars first. Each new
 * count is a write to the database, which takes a limited number a day, and the first fill is about 55 000 rows. With
 * the big counts first, a search sorted by stars is right at its top from the first day, and the rows with few stars
 * follow in the next days. A row that had a count keeps getting its new one: that is not in this limit.
 */
export function firstCounts(wanted: Array<{ name: string; stars: number }>, max: number): Set<string> {
  return new Set([...wanted].sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name)).slice(0, Math.max(0, max)).map((r) => r.name));
}
