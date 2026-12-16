import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadRequests, npmPackageOf, readDownloads } from './downloads.js';

test('the package of a row is the one the board starts, else the npm package of a remote entry', () => {
  assert.equal(npmPackageOf('npm:@playwright/mcp@0.0.75', undefined), '@playwright/mcp');
  assert.equal(npmPackageOf('npm:database-admin-mcp@1.0.1', undefined), 'database-admin-mcp');
  const packages = [{ registryType: 'pypi', identifier: 'x' }, { registryType: 'npm', identifier: '@upstash/context7-mcp' }];
  assert.equal(npmPackageOf('https://mcp.context7.com/mcp', packages), '@upstash/context7-mcp');
  assert.equal(npmPackageOf('pypi:mcp-server-fetch==1.0', packages), undefined);
  assert.equal(npmPackageOf('https://a.example/mcp', [{ registryType: 'npm', identifier: '../x?y' }]), undefined);
  assert.equal(npmPackageOf(undefined, undefined), undefined);
});

test('packages with no scope go 128 to a request, the others alone and with a limit', () => {
  const plain = Array.from({ length: 130 }, (_, i) => `p${i}`);
  const requests = downloadRequests(['@a/one', ...plain, '@b/two', '@c/three'], 2);
  assert.deepEqual(requests.map((r) => r.length), [128, 2, 1, 1]);
  assert.deepEqual(requests.slice(2), [['@a/one'], ['@b/two']]);
});

test('an answer for one package and for several', () => {
  assert.deepEqual([...readDownloads(['@a/one'], { downloads: 7, package: '@a/one' })], [['@a/one', 7]]);
  assert.deepEqual([...readDownloads(['a', 'b'], { a: { downloads: 0, package: 'a' }, b: null })], [['a', 0], ['b', null]]);
});
