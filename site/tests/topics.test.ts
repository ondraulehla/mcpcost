import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from './d1';
import { OFFICIAL, officialFor } from '../src/lib/official';
import { TOPICS, TOPIC_ROWS, pickRows, topicData, topicMatch, topicOf, topicPicks, topicTest, type TopicRow } from '../src/lib/topics';

const row = (name: string, more: Partial<TopicRow> = {}): TopicRow => ({ name, title: null, description: null, host: 'x.example', transport: 'streamable-http', status: 'ok', auth_kind: null, tool_count: 3, claude_tokens: 900, tools_tokens: 500, stars: null, repo: null, ...more });

describe('the list of jobs', () => {
  it('has one page for a slug, and words that the full-text index can match', () => {
    expect(new Set(TOPICS.map((t) => t.slug)).size).toBe(TOPICS.length);
    for (const t of TOPICS) {
      expect(t.slug, t.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(t.words.length, t.slug).toBeGreaterThan(0);
      for (const w of t.words) expect([...w].length, `${t.slug}: ${w}`).toBeGreaterThanOrEqual(3);
      expect(topicTest(t).test(t.words[0]), t.slug).toBe(true);
    }
    expect(topicOf('postgres')?.name).toBe('Postgres');
    expect(topicOf('nothing')).toBeUndefined();
  });

  it('searches the title and the description only', () => {
    expect(topicMatch(topicOf('postgres')!)).toBe('{title description} : ("postgres" OR "postgresql")');
  });

  it('takes a whole word, not a part of one', () => {
    const aws = topicTest(topicOf('aws')!);
    expect(aws.test('Tools for AWS Lambda')).toBe(true);
    expect(aws.test('Amazon Web Services cost reports')).toBe(true);
    expect(aws.test('Reads the laws of each state')).toBe(false);
    expect(aws.test('draws a chart')).toBe(false);
    const mongo = topicTest(topicOf('mongodb')!);
    expect(mongo.test('Query MongoDB collections')).toBe(true);
    expect(mongo.test('Among other things')).toBe(false);
    expect(topicTest(topicOf('google-drive')!).test('Search Google  Drive files')).toBe(true);
  });
});

describe('the rows of a page', () => {
  const pg = topicOf('postgres')!;

  it('leave out a row that has the word only inside another word, and keep two servers of one repository', () => {
    const rows = [
      row('a/one', { title: 'Postgres MCP', repo: 'https://github.com/big/mono' }),
      row('a/two', { description: 'Query PostgreSQL', repo: 'https://github.com/Big/mono.git' }),
      row('a/three', { title: 'postgres tools', repo: 'https://github.com/big/mono/' }),
      row('b/other', { title: 'Postgres reader', repo: 'https://github.com/b/other' }),
      row('c/none', { title: 'mypostgresx' }),
      row('d/norepo', { description: 'for postgres' })
    ];
    expect(pickRows(pg, rows).map((r) => r.name)).toEqual(['a/one', 'a/two', 'b/other', 'd/norepo']);
    expect(pickRows(pg, rows, 2).map((r) => r.name)).toEqual(['a/one', 'a/two']);
  });
});

describe("the makers' own servers", () => {
  it('have one brand for each name, and each brand of a job is in the list', () => {
    const names = OFFICIAL.flatMap((o) => o.names);
    expect(new Set(names).size).toBe(names.length);
    for (const t of TOPICS) for (const b of t.brands ?? []) expect(OFFICIAL.some((o) => o.brand === b), `${t.slug}: ${b}`).toBe(true);
  });

  it('are found by a whole word of the search', () => {
    const brands = (q: string) => officialFor(q).map((o) => o.brand);
    expect(brands('Linear issues')).toEqual(['Linear']);
    expect(brands('nonlinear')).toEqual([]);
    expect(brands('hugging-face models')).toEqual(['Hugging Face']);
    expect(brands('monday.com')).toEqual(['monday.com']);
    expect(brands('compare notion and github')).toEqual(['GitHub', 'Notion']);
    expect(brands('')).toEqual([]);
  });
});

describe('the data of a job from the board', () => {
  let db: ReturnType<typeof memoryD1>;
  beforeEach(() => {
    db = memoryD1();
    const insert = db.sql.prepare("INSERT INTO servers (name, title, description, url, host, transport, probed_at, status, tool_count, tools_tokens, claude_tokens, stars, repo, auth_kind) VALUES (?, ?, ?, ?, 'x.example', 'streamable-http', '2026-12-13T08:00:00.000Z', ?, ?, ?, ?, ?, ?, ?)");
    insert.run('io.github.big/postgres-mcp', 'Postgres MCP', 'The Postgres server that many people use', 'https://a.example/mcp', 'ok', 9, 2100, 4100, 5200, 'https://github.com/big/postgres-mcp', null);
    insert.run('io.github.tiny/pgmini', 'pgmini', 'A small Postgres server', 'https://b.example/mcp', 'ok', 1, 60, 111, 3, 'https://github.com/tiny/pgmini', null);
    insert.run('io.github.new/pgfresh', 'pgfresh', 'A Postgres server with no count yet', 'https://c.example/mcp', 'ok', 2, 150, 300, null, null, null);
    insert.run('com.gated/pg', 'Gated PG', 'Hosted Postgres, with sign-in', 'https://d.example/mcp', 'auth', null, null, null, 800, 'https://github.com/gated/pg', 'oauth-dcr');
    insert.run('io.github.down/pg', 'Down PG', 'A Postgres server that is down', 'https://e.example/mcp', 'dns', null, null, null, 9000, 'https://github.com/down/pg', null);
    insert.run('io.github.other/redis', 'Redis MCP', 'A Redis server', 'https://f.example/mcp', 'ok', 4, 700, 1300, 40, 'https://github.com/other/redis', null);
  });

  it('is the servers that answer, the most stars first, then the ones with no count', async () => {
    const { rows, day } = await topicData(topicOf('postgres')!, db.d1);
    expect(rows.map((r) => r.name)).toEqual(['io.github.big/postgres-mcp', 'com.gated/pg', 'io.github.tiny/pgmini', 'io.github.new/pgfresh']);
    expect(rows.length).toBeLessThanOrEqual(TOPIC_ROWS);
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await topicData(topicOf('redis')!, db.d1)).rows.map((r) => r.name)).toEqual(['io.github.other/redis']);
    expect((await topicData(topicOf('figma')!, db.d1)).rows).toEqual([]);
  });

  it("puts the maker's own server first, with no stars and no word of the job, and picks by three measures", async () => {
    const insert = db.sql.prepare("INSERT INTO servers (name, title, description, url, host, transport, probed_at, status, tool_count, tools_tokens, claude_tokens, stars) VALUES (?, ?, ?, ?, 'x.example', 'streamable-http', '2026-12-13T08:00:00.000Z', ?, ?, ?, ?, ?)");
    insert.run('app.linear/linear', 'Linear', 'Find and manage issues', 'https://l.example/mcp', 'auth', null, null, null, null);
    insert.run('io.github.a/linear-mcp', 'Linear MCP', 'Many tools', 'https://m.example/mcp', 'ok', 57, 7000, 14000, 20);
    insert.run('io.github.b/linear-mini', 'Linear MCP mini', 'Few tools', 'https://n.example/mcp', 'ok', 2, 100, 200, 1);
    insert.run('io.github.c/algebra', 'Algebra', 'A solver for linear equations', 'https://o.example/mcp', 'ok', 1, 10, 20, 900);
    const linear = topicOf('linear')!;
    const { rows } = await topicData(linear, db.d1);
    expect(rows.map((r) => r.name)).toEqual(['app.linear/linear', 'io.github.a/linear-mcp', 'io.github.b/linear-mini']);
    const picks = topicPicks(linear, rows);
    expect([picks.official.map((r) => r.name), picks.starred?.name, picks.lightest?.name, picks.heaviest?.name]).toEqual([['app.linear/linear'], 'io.github.a/linear-mcp', 'io.github.b/linear-mini', 'io.github.a/linear-mcp']);
    expect(picks.downloaded).toBeUndefined();
    db.sql.exec("UPDATE servers SET npm_downloads = 50 WHERE name = 'io.github.b/linear-mini'");
    expect(topicPicks(linear, (await topicData(linear, db.d1)).rows).downloaded?.name).toBe('io.github.b/linear-mini');
    db.sql.exec("UPDATE servers SET status = 'dns' WHERE name = 'app.linear/linear'");
    expect((await topicData(linear, db.d1)).rows[0].name).toBe('io.github.a/linear-mcp');
  });
});
