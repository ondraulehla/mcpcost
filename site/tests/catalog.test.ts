import { describe, expect, it } from 'vitest';
import manifest from '../server.json';
import pkg from '../../packages/mcpcost/package.json';
import { SERVER_CARD_URL, aiCatalog, catalogResponse, serverCard } from '../src/lib/catalog';
import { MCP_URL } from '../src/lib/connect';

describe('the AI catalog and the server card', () => {
  it('names the server card as the one entry of the catalog', () => {
    const catalog = aiCatalog();
    expect(catalog.specVersion).toBe('1.0');
    expect(catalog.host.identifier).toBe('https://mcpcost.ulehla.dev');
    expect(catalog.entries).toHaveLength(1);
    expect(catalog.entries[0].type).toBe('application/mcp-server-card+json');
    expect(catalog.entries[0].url).toBe(SERVER_CARD_URL);
    expect(SERVER_CARD_URL).toBe('https://mcpcost.ulehla.dev/.well-known/mcp/server-card.json');
  });

  it('gives the registry name, the released version and the remote of the server', () => {
    const card = serverCard();
    expect(card.name).toBe('io.github.ondraulehla/mcpcost');
    expect(card.name).toBe(manifest.name);
    expect(card.version).toBe(pkg.version);
    expect(card.remotes).toHaveLength(1);
    expect(card.remotes[0].type).toBe('streamable-http');
    expect(card.remotes[0].url).toBe(MCP_URL);
    expect(card.remotes[0].supportedProtocolVersions).toContain('2025-06-18');
  });

  it('answers as JSON that another origin can read', async () => {
    const res = catalogResponse(aiCatalog());
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toEqual(aiCatalog());
  });
});
