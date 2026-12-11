import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstCounts, pickRepos, readStars, repoKey, starsQuery } from './stars.js';

test('the key of a repository is owner/name in lower case, for the forms a registry entry has', () => {
  assert.equal(repoKey('https://github.com/Upstash/Context7'), 'upstash/context7');
  assert.equal(repoKey('https://github.com/modelcontextprotocol/servers.git'), 'modelcontextprotocol/servers');
  assert.equal(repoKey('https://github.com/awslabs/mcp/tree/main/src/aws-documentation-mcp-server'), 'awslabs/mcp');
  assert.equal(repoKey('git+https://github.com/a/b.git#readme'), 'a/b');
  assert.equal(repoKey('git@github.com:a/b.git'), 'a/b');
  assert.equal(repoKey('https://www.github.com/a/b/'), 'a/b');
  assert.equal(repoKey('https://github.com/a/b.js'), 'a/b.js');
  assert.equal(repoKey('https://gitlab.com/a/b'), undefined);
  assert.equal(repoKey('https://github.com/a'), undefined);
  assert.equal(repoKey('https://github.com/a/..'), undefined);
  assert.equal(repoKey(''), undefined);
  assert.equal(repoKey(undefined), undefined);
});

test('a run reads the repositories with no count first, the ones of servers that answer before the others, then the oldest counts', () => {
  const now = new Date('2026-12-12T00:00:00.000Z');
  const cache = {
    'old/one': { stars: 5, at: '2026-12-01T00:00:00.000Z' },
    'old/two': { stars: 9, at: '2026-11-20T00:00:00.000Z' },
    'new/one': { stars: 1, at: '2026-12-10T00:00:00.000Z' },
    'gone/one': { stars: null, at: '2026-11-25T00:00:00.000Z' }
  };
  const keys = ['z/never', 'a/never', 'old/one', 'old/two', 'new/one', 'gone/one', 'a/never'];
  assert.deepEqual(pickRepos(keys, cache, now, { max: 10, maxAgeDays: 7 }), ['a/never', 'z/never', 'old/two', 'gone/one', 'old/one']);
  assert.deepEqual(pickRepos(keys, cache, now, { max: 10, maxAgeDays: 7, first: new Set(['z/never']) }), ['z/never', 'a/never', 'old/two', 'gone/one', 'old/one']);
  assert.deepEqual(pickRepos(keys, cache, now, { max: 3, maxAgeDays: 7 }), ['a/never', 'z/never', 'old/two']);
  assert.deepEqual(pickRepos(keys, cache, now, { max: 0, maxAgeDays: 7 }), []);
  // A count of less than a week is not read again.
  assert.deepEqual(pickRepos(['new/one'], cache, now, { max: 10, maxAgeDays: 7 }), []);
});

test('one query asks for each repository by an alias, and the answer is read by the same order', () => {
  const keys = ['upstash/context7', 'a/gone', 'b/no-answer'];
  const q = starsQuery(keys);
  assert.match(q, /r0: repository\(owner: "upstash", name: "context7"\) \{ stargazerCount \}/);
  assert.match(q, /r2: repository\(owner: "b", name: "no-answer"\)/);
  const stars = readStars(keys, { r0: { stargazerCount: 41200 }, r1: null });
  assert.deepEqual([...stars], [['upstash/context7', 41200], ['a/gone', null]]);
  assert.deepEqual([...readStars(keys, undefined)], []);
});

test('the rows with the most stars get their first count first', () => {
  const wanted = [{ name: 'c/small', stars: 2 }, { name: 'a/big', stars: 9000 }, { name: 'b/none', stars: 0 }, { name: 'a/mid', stars: 40 }, { name: 'b/mid', stars: 40 }];
  assert.deepEqual([...firstCounts(wanted, 3)], ['a/big', 'a/mid', 'b/mid']);
  assert.deepEqual([...firstCounts(wanted, 99)].length, 5);
  assert.deepEqual([...firstCounts(wanted, 0)], []);
});
