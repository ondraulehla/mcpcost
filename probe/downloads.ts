/**
 * npm downloads of the packages that registry entries name: the pure parts. probe/fetch-downloads.ts reads them from
 * npm, and probe/build-data.ts puts them on the rows.
 *
 * Why, next to the stars: stars count for a repository, so a small server in a big project has the stars of the
 * project. A download count is for one package, and the registry accepts a package only when the package names the
 * entry. It has its own limits: machines are in it, and a package that is more than an MCP server (firebase-tools,
 * snyk) has the downloads of the whole tool. So it is a sign of use, not a number of people.
 */

/** The downloads of the last seven days that npm gave, and when they were read. null: npm has no count for the package. */
export interface DownloadsEntry {
  n: number | null;
  at: string;
}
export type DownloadsCache = Record<string, DownloadsEntry>;

const NPM_NAME = /^(?:@[a-z0-9~][\w.~-]*\/)?[a-z0-9~][\w.~-]*$/i;

/** The npm package of a row: the one the board starts, else the first npm package that the entry of a remote server names. */
export function npmPackageOf(url: string | undefined, packages: Array<{ registryType: string; identifier: string }> | undefined): string | undefined {
  const started = /^(npm|pypi):(@?[^@=]+)/.exec(url ?? '');
  const name = started ? (started[1] === 'npm' ? started[2] : undefined) : packages?.find((p) => p.registryType === 'npm')?.identifier;
  return name && NPM_NAME.test(name) ? name : undefined;
}

/**
 * The requests of a run. npm takes 128 packages in one request, but a package with a scope (@owner/name) only alone,
 * so those have a limit for each run.
 */
export function downloadRequests(names: string[], maxScoped: number): string[][] {
  const plain = names.filter((n) => !n.startsWith('@'));
  const out: string[][] = [];
  for (let i = 0; i < plain.length; i += 128) out.push(plain.slice(i, i + 128));
  return [...out, ...names.filter((n) => n.startsWith('@')).slice(0, Math.max(0, maxScoped)).map((n) => [n])];
}

type Point = { downloads?: number; package?: string } | null;
/** The counts of an answer: one object for one package, an object by package name for several. A package with no answer is null. */
export function readDownloads(names: string[], body: Point | Record<string, Point>): Map<string, number | null> {
  const of = (p: Point | undefined) => (p && Number.isInteger(p.downloads) ? p.downloads! : null);
  if (names.length === 1) return new Map([[names[0], of(body as Point)]]);
  return new Map(names.map((n) => [n, of((body as Record<string, Point> | null)?.[n])]));
}
