/** How a person adds the board's own MCP server to a client. One place, so each page gives the same address and commands. */

/** The MCP endpoint of the board: Streamable HTTP, no sign-in. */
export const MCP_URL = 'https://mcpcost.ulehla.dev/mcp';

/** The listing in the directory of Claude, published 2026-11-13 (claude.ai/directory/manage/mcpcost, "View listing"). */
export const CLAUDE_LISTING = 'https://claude.ai/directory/mcpcost';

/** The command that adds the server to Claude Code. */
export const CLAUDE_CODE_ADD = `claude mcp add --transport http mcpcost ${MCP_URL}`;

/** The command, in a Claude Code session, that installs the plugin: three skills and the server. */
export const PLUGIN_INSTALL = '/plugin install mcpcost --marketplace ondraulehla/mcpcost';

/** The command that puts the three skills into an agent that reads SKILL.md (the skills CLI of skills.sh). It adds no server. */
export const SKILLS_ADD = 'npx skills add ondraulehla/mcpcost';

/**
 * The install link of VS Code: the handler vscode:mcp/install takes the server configuration as JSON, URL-encoded
 * (code.visualstudio.com/api/extension-guides/ai/mcp). The fields are those of an HTTP server in mcp.json.
 */
export const VSCODE_INSTALL = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'mcpcost', type: 'http', url: MCP_URL }))}`;

/** A question about one server that makes an assistant call the board. The server is named by its registry name. */
export function askAbout(name: string): string {
  return `Use mcpcost to look up the MCP server ${name}. Is it up, how does a client sign in, and what do its tools cost in context tokens?`;
}
