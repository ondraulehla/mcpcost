/**
 * Two to five servers next to each other: the rows, the cheapest, the most expensive and the spread,
 * and the same comparison as JSON, a Markdown table or CSV. Shared by the stdio server and the board's
 * MCP server; the rows come from the board's data in both cases.
 */

export const COMPARE_FORMATS = ['json', 'markdown', 'csv'] as const;
export type CompareFormat = (typeof COMPARE_FORMATS)[number];

export interface CompareRow {
  /** The registry name, or what the caller gave when the board does not know it. */
  name: string;
  host?: string | null;
  /** The probe status; "unknown" when the board has no such server. */
  status: string;
  /** For a server with no valid answer: the first probe of its current run of failed probes. */
  failingSince?: string | null;
  /** failingSince once the server is down, after two days of failed probes; else null. */
  downSince?: string | null;
  statusLabel?: string | null;
  /** oauth-dcr, oauth, token, unknown; only for a server that needs auth. */
  authKind?: string | null;
  toolCount?: number | null;
  /** Exact count from the Anthropic count_tokens endpoint. */
  claudeTokens?: number | null;
  /** o200k_base estimate. */
  toolsTokens?: number | null;
  /** The number to compare by: the exact count when it exists, else the estimate. */
  tokens?: number | null;
  /** Whether `tokens` is the exact count. */
  exact: boolean;
  /** Where `tokens` and `toolCount` are from: the server's own tools/list, or the publisher's package for a server that needs sign-in. */
  source?: 'server' | 'package' | null;
  /** The publisher's package, when source is "package". */
  package?: string | null;
  shareOf200k?: number | null;
  /** GitHub stars of the repository that the registry entry names. Several servers of one repository have the same count. */
  stars?: number | null;
  /** npm downloads of the last seven days for the package that the entry names. */
  npmDownloads?: number | null;
  /** The maker of the product, when this is the server that the maker publishes (the board's own list, kept by hand). */
  official?: string | null;
  initMs?: number | null;
  protocolVersion?: string | null;
  probedAt?: string | null;
  /** The server's page on the board. */
  page?: string | null;
  /** Why there is no row, for example "not on the board". */
  error?: string | null;
}

export interface Comparison {
  servers: CompareRow[];
  /** How many rows have a token number. */
  measured: number;
  /** The name with the fewest tokens, when two or more rows are measured. */
  cheapest: string | null;
  mostExpensive: string | null;
  /** Tokens between the most expensive and the cheapest. */
  tokenSpread: number | null;
  /** The name with the most GitHub stars, when two or more rows have a count. A sign of use, not of quality. */
  mostStars: string | null;
  format: CompareFormat;
}

/** A row from the board's JSON for one server (`/api/s/<name>.json` or `/api/check.json`). */
export function rowFromBoard(j: Record<string, unknown>, fallbackName: string): CompareRow {
  const num = (k: string) => (typeof j[k] === 'number' ? (j[k] as number) : null);
  const str = (k: string) => (typeof j[k] === 'string' ? (j[k] as string) : null);
  const claude = num('claudeTokens');
  const estimate = num('toolsTokens') ?? num('toolsTokensEstimate');
  const latency = j.latencyMs && typeof j.latencyMs === 'object' ? (j.latencyMs as { initialize?: number | null }) : undefined;
  // A server that needs sign-in has no count of its own; the board's JSON then has the count of the publisher's package.
  const pkg = j.fromPackage && typeof j.fromPackage === 'object' ? (j.fromPackage as Record<string, unknown>) : undefined;
  const pkgNum = (k: string) => (pkg && typeof pkg[k] === 'number' ? (pkg[k] as number) : null);
  const fromPackage = claude == null && estimate == null ? (pkgNum('claudeTokens') ?? pkgNum('toolsTokens')) : null;
  const byPackage = fromPackage != null;
  const tokens = claude ?? estimate ?? fromPackage;
  return {
    name: str('name') ?? fallbackName,
    host: str('host') ?? (str('url') ? safeHost(str('url')!) : null),
    status: str('status') ?? 'unknown',
    statusLabel: str('statusLabel'),
    authKind: str('authKind'),
    toolCount: byPackage ? pkgNum('toolCount') : num('toolCount'),
    claudeTokens: claude,
    toolsTokens: estimate,
    tokens,
    exact: byPackage ? pkgNum('claudeTokens') != null : claude != null,
    source: tokens == null ? null : byPackage ? 'package' : 'server',
    package: byPackage && typeof pkg!.package === 'string' ? (pkg!.package as string) : null,
    shareOf200k: num('shareOf200k') ?? (tokens != null ? Number(((tokens / 200_000) * 100).toFixed(2)) : null),
    stars: num('stars'),
    npmDownloads: num('npmDownloads'),
    official: str('official'),
    initMs: latency?.initialize ?? null,
    protocolVersion: str('protocolVersion'),
    probedAt: str('probedAt'),
    page: str('page')
  };
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** The row for a server the board does not know. The comparison goes on without it. */
export function unknownRow(name: string, why = 'not on the board'): CompareRow {
  return { name, status: 'unknown', exact: false, tokens: null, error: why };
}

export function compare(servers: CompareRow[], format: CompareFormat = 'json'): Comparison {
  const measured = servers.filter((r) => r.tokens != null) as Array<CompareRow & { tokens: number }>;
  const sorted = [...measured].sort((a, b) => a.tokens - b.tokens);
  const enough = sorted.length >= 2;
  const starred = (servers.filter((r) => r.stars != null) as Array<CompareRow & { stars: number }>).sort((a, b) => b.stars - a.stars);
  return {
    servers,
    measured: measured.length,
    cheapest: enough ? sorted[0].name : null,
    mostExpensive: enough ? sorted[sorted.length - 1].name : null,
    tokenSpread: enough ? sorted[sorted.length - 1].tokens - sorted[0].tokens : null,
    mostStars: starred.length >= 2 && starred[0].stars > starred[1].stars ? starred[0].name : null,
    format
  };
}

const COLUMNS: Array<[string, (r: CompareRow) => string]> = [
  ['server', (r) => r.name],
  ['status', (r) => r.statusLabel ?? r.status],
  ['access', (r) => r.authKind ?? ''],
  ['tools', (r) => (r.toolCount == null ? '' : String(r.toolCount))],
  ['tokens', (r) => (r.tokens == null ? '' : `${r.exact ? '' : '≈ '}${r.tokens}`)],
  ['of 200k', (r) => (r.shareOf200k == null ? '' : `${r.shareOf200k} %`)],
  ['stars', (r) => (r.stars == null ? '' : String(r.stars))],
  ['npm / week', (r) => (r.npmDownloads == null ? '' : String(r.npmDownloads))],
  ['maker', (r) => r.official ?? ''],
  ['initialize ms', (r) => (r.initMs == null ? '' : String(r.initMs))],
  ['protocol', (r) => r.protocolVersion ?? ''],
  ['probed', (r) => (r.probedAt ?? '').slice(0, 10)],
  // Empty for the server's own tools/list. A number from a package must not read as the server's own.
  ['count from', (r) => (r.source === 'package' ? `package ${r.package ?? ''}`.trim() : '')]
];

/** The comparison as text: JSON by default, a Markdown table, or CSV for a spreadsheet. */
export function formatComparison(c: Comparison): string {
  if (c.format === 'json') return JSON.stringify(c, null, 2);
  const byPackage = c.servers.some((r) => r.source === 'package') ? ' A row with a package in "count from" needs sign-in: its numbers are those of the publisher\'s package, and the remote server can list other tools.' : '';
  const makers = c.servers.filter((r) => r.official);
  const use =
    (c.mostStars ? ` Most GitHub stars: ${c.mostStars}; stars count for a whole repository.` : '') +
    (makers.length ? ` From the maker of the product: ${makers.map((r) => `${r.name} (${r.official})`).join(', ')}.` : '');
  const summary = c.cheapest
    ? `Cheapest: ${c.cheapest}. Most expensive: ${c.mostExpensive}. Spread: ${c.tokenSpread} tokens. "≈" marks an o200k_base estimate; the others are exact Claude counts.${byPackage}${use}`
    : `${c.measured} of ${c.servers.length} servers have a token number; the spread needs two.${byPackage}${use}`;
  if (c.format === 'csv') {
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [COLUMNS.map(([h]) => h).join(',')];
    for (const r of c.servers) lines.push(COLUMNS.map(([, f]) => esc(f(r))).join(','));
    return lines.join('\n') + '\n';
  }
  const cell = (v: string) => v.replace(/\|/g, '\\|');
  const lines = [`| ${COLUMNS.map(([h]) => h).join(' | ')} |`, `|${COLUMNS.map(([h]) => (['tools', 'tokens', 'of 200k', 'stars', 'npm / week', 'initialize ms'].includes(h) ? '---:' : '---')).join('|')}|`];
  for (const r of c.servers) lines.push(`| ${COLUMNS.map(([, f]) => cell(f(r))).join(' | ')} |`);
  return `${lines.join('\n')}\n\n${summary}\n`;
}
