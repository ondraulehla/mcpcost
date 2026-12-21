import { describe, expect, it } from 'vitest';
import { compare, formatComparison, rowFromBoard, unknownRow } from '../src/compare.js';

const a = rowFromBoard({ name: 'io.github.a/a', host: 'a.example', status: 'ok', statusLabel: 'alive', toolCount: 10, claudeTokens: 4000, toolsTokens: 2100, latencyMs: { initialize: 300 }, protocolVersion: '2025-11-25', probedAt: '2026-10-24T08:00:00Z', page: 'https://mcpcost.ulehla.dev/s/io.github.a/a' }, 'io.github.a/a');
const b = rowFromBoard({ name: 'io.github.b/b', status: 'ok', toolCount: 3, toolsTokens: 900, latencyMs: { initialize: null } }, 'io.github.b/b');
const c = rowFromBoard({ name: 'io.github.c/c', status: 'auth', authKind: 'oauth-dcr', claudeTokens: null, toolsTokens: null }, 'io.github.c/c');

describe('compare_servers', () => {
  it('compares by the exact count when it exists, else the estimate, and skips rows without a number', () => {
    const out = compare([a, b, c, unknownRow('io.github.d/d')]);
    expect(a.exact).toBe(true);
    expect(b.exact).toBe(false);
    expect(b.shareOf200k).toBe(0.45);
    expect(out.measured).toBe(2);
    expect(out.cheapest).toBe('io.github.b/b');
    expect(out.mostExpensive).toBe('io.github.a/a');
    expect(out.tokenSpread).toBe(3100);
    expect(out.servers[3]).toMatchObject({ status: 'unknown', error: 'not on the board' });
  });

  it('needs two measured rows for a spread', () => {
    const out = compare([a, c]);
    expect(out.cheapest).toBeNull();
    expect(out.tokenSpread).toBeNull();
  });

  it('renders a Markdown table with the estimate marked, and CSV with a header row', () => {
    const md = formatComparison(compare([a, b], 'markdown'));
    expect(md).toContain('| server | status | access | tools | tokens |');
    expect(md).toContain('| io.github.a/a | alive |  | 10 | 4000 |');
    expect(md).toContain('| io.github.b/b | ok |  | 3 | ≈ 900 |');
    expect(md).toContain('Cheapest: io.github.b/b. Most expensive: io.github.a/a. Spread: 3100 tokens.');
    const csv = formatComparison(compare([a, b], 'csv'));
    expect(csv.split('\n')[0]).toBe('server,status,access,tools,tokens,of 200k,stars,npm / week,maker,initialize ms,protocol,probed,count from');
    expect(csv.split('\n')[1]).toBe('io.github.a/a,alive,,10,4000,2 %,,,,300,2025-11-25,2026-10-24,');
  });

  it('compares a server that needs sign-in by the count of its publisher\'s package, and says where the number is from', () => {
    // The board's JSON for such a server: no count of its own, fromPackage with the count of the package.
    const gated = rowFromBoard({ name: 'com.gated/mcp', status: 'auth', authKind: 'oauth-dcr', toolCount: null, claudeTokens: null, toolsTokens: null, fromPackage: { package: '@gated/mcp-server', status: 'ok', toolCount: 24, claudeTokens: 33274, toolsTokens: 17140 } }, 'com.gated/mcp');
    expect(gated).toMatchObject({ tokens: 33274, exact: true, toolCount: 24, source: 'package', package: '@gated/mcp-server', claudeTokens: null, shareOf200k: 16.64 });
    expect(a).toMatchObject({ source: 'server', package: null });
    expect(c).toMatchObject({ tokens: null, source: null });
    // A package that did not start gives no number.
    expect(rowFromBoard({ name: 'x/y', status: 'auth', fromPackage: { package: 'p', status: 'crashed', claudeTokens: null, toolsTokens: null } }, 'x/y')).toMatchObject({ tokens: null, source: null, package: null });
    const out = compare([a, gated], 'markdown');
    expect(out.mostExpensive).toBe('com.gated/mcp');
    const md = formatComparison(out);
    expect(md).toContain('| com.gated/mcp | auth | oauth-dcr | 24 | 33274 | 16.64 % |  |  |  |  |  |  | package @gated/mcp-server |');
    expect(md).toContain('its numbers are those of the publisher\'s package');
    expect(formatComparison(compare([a, b], 'markdown'))).not.toContain('publisher');
    expect(formatComparison(compare([a, gated], 'csv')).split('\n')[2]).toBe('com.gated/mcp,auth,oauth-dcr,24,33274,16.64 %,,,,,,,package @gated/mcp-server');
  });

  it('has the GitHub stars, the npm downloads and the maker of each row, and names the row with the most stars', () => {
    const maker = rowFromBoard({ name: 'com.notion/mcp', status: 'auth', official: 'Notion', stars: null, npmDownloads: null }, 'com.notion/mcp');
    const used = rowFromBoard({ name: 'io.github.x/notion', status: 'ok', toolsTokens: 900, stars: 4200, npmDownloads: 81000 }, 'io.github.x/notion');
    const small = rowFromBoard({ name: 'io.github.y/notion', status: 'ok', toolsTokens: 300, stars: 12 }, 'io.github.y/notion');
    const out = compare([maker, used, small], 'markdown');
    expect(out.servers[1]).toMatchObject({ stars: 4200, npmDownloads: 81000, official: null });
    expect(out.servers[0].official).toBe('Notion');
    expect(out.mostStars).toBe('io.github.x/notion');
    const md = formatComparison(out);
    expect(md).toContain('Most GitHub stars: io.github.x/notion');
    expect(md).toContain('From the maker of the product: com.notion/mcp (Notion).');
    expect(formatComparison(compare([maker, used, small], 'csv')).split('\n')[2]).toBe('io.github.x/notion,ok,,,≈ 900,0.45 %,4200,81000,,,,,');
    // One row with a count, or the same count in two rows, names no row.
    expect(compare([maker, used]).mostStars).toBeNull();
    expect(compare([used, { ...small, stars: 4200 }]).mostStars).toBeNull();
  });
});
