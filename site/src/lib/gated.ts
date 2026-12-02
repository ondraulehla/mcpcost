import { GATED_STATUSES } from '../../../packages/mcpcost/src/types.ts';
import type { ServerRecord } from './db';

/**
 * What the board can still say about a remote server that needs sign-in and so has no token count of its own: the
 * count of the publisher's package, when the board found and started one (probe/derive-packages.ts), and how the user
 * gets a count with their own sign-in. Without these, an assistant told a user "not measured" for a server whose page
 * shows a number (Notion, 2026-12-02), and sent the user to another tool for the count. The lookup, the search, the
 * comparison and the JSON of a server all take it from here, so they say the same.
 */
type Gated = Pick<ServerRecord, 'url' | 'status' | 'claude_tokens' | 'tools_tokens' | 'derived_package' | 'derived_status' | 'derived_tools_tokens' | 'derived_claude_tokens'> &
  Partial<Pick<ServerRecord, 'derived_registry' | 'derived_probed_at' | 'derived_tool_count'>>;
/** A list row has no URL: its status says enough, since only a remote server gets a gated status. */
type GatedRow = Omit<Gated, 'url'> & { url?: string };

export interface PackageCount {
  /** The publisher's package, from the repository that the registry entry names. */
  package: string;
  /** npm or pypi. */
  registry?: string | null;
  /** The result of the start of the package in a container: ok when it listed its tools. */
  status: string | null;
  toolCount?: number | null;
  /** Exact Claude count of the tool definitions of the package. */
  claudeTokens: number | null;
  /** o200k_base estimate for the package. */
  toolsTokens: number | null;
  probedAt?: string | null;
}

/** The server needs sign-in and the board has no token count of its own for it. */
export function isUncountedGated(s: GatedRow): boolean {
  return s.claude_tokens == null && s.tools_tokens == null && GATED_STATUSES.has(s.status) && (s.url === undefined || /^https?:\/\//.test(s.url));
}

/** The count of the publisher's package for such a server, when the board started one. A key the row does not have is left out. */
export function packageCount(s: GatedRow): PackageCount | undefined {
  if (!isUncountedGated(s) || !s.derived_package) return undefined;
  return {
    package: s.derived_package,
    ...(s.derived_registry !== undefined ? { registry: s.derived_registry } : {}),
    status: s.derived_status,
    ...(s.derived_tool_count !== undefined ? { toolCount: s.derived_tool_count } : {}),
    claudeTokens: s.derived_claude_tokens,
    toolsTokens: s.derived_tools_tokens,
    ...(s.derived_probed_at !== undefined ? { probedAt: s.derived_probed_at } : {})
  };
}

/** fromPackage and measureYourself for the full record of a server; nothing for a server with a count of its own. */
export function gatedExtras(s: Gated): { fromPackage?: PackageCount; measureYourself?: string } {
  if (!isUncountedGated(s)) return {};
  const fromPackage = packageCount(s);
  return {
    ...(fromPackage ? { fromPackage } : {}),
    measureYourself: `The board cannot sign in to this server, so it has no token count of its own. With your own sign-in: npx mcpcost auth ${s.url} (once), then npx mcpcost --url ${s.url}. npx mcpcost with no arguments measures every server in your MCP client configs.`
  };
}
