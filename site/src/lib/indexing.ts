import type { ServerRecord } from './db';

/**
 * Which server pages a search engine may index, and the same rule as SQL for the sitemap.
 *
 * In November 2026 Google read about 86 000 URLs of the board in one day and then took the server pages out of its
 * index as a group: 2 800 of 66 000 known pages stayed, and the impressions fell from about 100 a day to about 1.
 * Most of those pages had little on them. A page for a server that needs sign-in, or that did not start, says one
 * status and no more; a page for the fifth server with one and the same tool set says what four others say.
 *
 * So a server page is for the index only when it has a tool list to show (the server's own, or the one of the
 * publisher's package for a server that needs sign-in), and when it is the first by name of the servers with that
 * tool set. Every other page stays on the board for people, with "noindex, follow", and out of the sitemap. On
 * 2026-12-09 this left about 48 000 of 87 600 pages.
 */
export function indexableServer(server: Pick<ServerRecord, 'name' | 'tool_count' | 'derived_tool_count'>, sameToolSet: Array<{ name: string }>): boolean {
  if (!((server.tool_count ?? 0) > 0 || (server.derived_tool_count ?? 0) > 0)) return false;
  return sameToolSet.every((other) => server.name < other.name);
}

/** The same rule over the table `servers`, for a WHERE clause. The index on toolset_hash holds the read to the servers of one tool set. */
export const INDEXABLE_SQL = `(tool_count > 0 OR derived_tool_count > 0)
  AND (toolset_hash IS NULL OR NOT EXISTS (SELECT 1 FROM servers AS twin WHERE twin.toolset_hash = servers.toolset_hash AND twin.name < servers.name))`;
