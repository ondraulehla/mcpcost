import manifest from '../../server.json';
import snapshot from './mcp-snapshot.json';
import { MCP_URL } from './connect';

const SITE = 'https://mcpcost.ulehla.dev';
export const SERVER_CARD_URL = `${SITE}/.well-known/mcp/server-card.json`;

/**
 * The server card of the board's MCP server: what a directory reads to list the server without a connection.
 * It is the registry manifest (site/server.json, so the name and the version follow each release) with the protocol
 * versions that the server accepts, from the build's snapshot of the SDK.
 */
export function serverCard() {
  return {
    $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
    name: manifest.name,
    title: manifest.title,
    description: manifest.description,
    version: manifest.version,
    websiteUrl: manifest.websiteUrl,
    repository: manifest.repository,
    remotes: [{ type: 'streamable-http', url: MCP_URL, supportedProtocolVersions: snapshot.supportedProtocolVersions }]
  };
}

/**
 * The AI catalog of this domain: one entry, the server card. PulseMCP reads the catalog from the publisher's domain
 * (pulsemcp.com/submit, 2026-12-31) and lists each MCP server in it; the shape follows PulseMCP's own catalog.
 */
export function aiCatalog() {
  return {
    specVersion: '1.0',
    host: { identifier: SITE, displayName: 'mcpcost', documentationUrl: `${SITE}/connect` },
    entries: [
      {
        identifier: 'urn:air:mcpcost.ulehla.dev:mcp:mcpcost',
        displayName: manifest.title,
        description:
          'Health and token cost of every server in the official MCP registry, probed daily. Look up or search a server, compare servers, or probe a URL. No account needed.',
        type: 'application/mcp-server-card+json',
        url: SERVER_CARD_URL
      }
    ]
  };
}

/** A JSON answer that a crawler and a browser on another origin can read, kept for an hour. */
export function catalogResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' }
  });
}
