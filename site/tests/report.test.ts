import { describe, expect, it } from 'vitest';
import { reportUrl } from '../src/lib/report';

/** The link that opens an issue for a wrong result: a publisher must not have to find the repository or the words. */
describe('reportUrl', () => {
  it('opens a new issue with the server, its page and what the board shows', () => {
    const url = new URL(reportUrl({ name: 'io.github.owner/name', statusLabel: 'needs args', probed: '2026-12-06', page: 'https://mcpcost.ulehla.dev/s/io.github.owner/name' }));
    expect(url.origin + url.pathname).toBe('https://github.com/ondraulehla/mcpcost/issues/new');
    expect(url.searchParams.get('title')).toBe('Wrong result for io.github.owner/name');
    const body = url.searchParams.get('body')!;
    expect(body).toContain('Server: io.github.owner/name');
    expect(body).toContain('Page: https://mcpcost.ulehla.dev/s/io.github.owner/name');
    expect(body).toContain('The board shows: needs args, probe of 2026-12-06');
    expect(body).toContain('What is wrong:');
    expect(body).toContain('How a client starts or reaches the server');
  });
  it('keeps a name with a space, an ampersand or a hash in one piece', () => {
    const url = new URL(reportUrl({ name: 'url/host.example/a b&c#d', statusLabel: 'alive', probed: '2026-12-08', page: 'https://mcpcost.ulehla.dev/s/x' }));
    expect(url.searchParams.get('title')).toBe('Wrong result for url/host.example/a b&c#d');
    expect(url.hash).toBe('');
  });
  it('gives the empty form when no server is named', () => {
    const url = new URL(reportUrl());
    expect(url.searchParams.get('title')).toBe('Wrong result for <registry name>');
    expect(url.searchParams.get('body')).toContain('Server: <registry name, for example io.github.owner/name>');
    expect(url.searchParams.get('body')).not.toContain('Page:');
  });
});
