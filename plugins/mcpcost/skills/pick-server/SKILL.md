---
name: pick-server
description: "Checks an MCP server before it goes into a config: if it answers, how a client signs in, and how many context tokens its tools cost. Finds and compares the servers for a job. Use when the user wants to add, install or choose an MCP server, or asks which MCP server to use."
when_to_use: 'Example requests: "add the X MCP server", "install the X MCP", "claude mcp add ...", "is there an MCP server for Postgres", "which MCP server is best for browser tests", "X or Y MCP server", "find me a lighter MCP server than X".'
---

# Check an MCP server before you add it

Each MCP server puts its tool definitions into the context of every session. A server can also be down, or need a sign-in that this client cannot do. The `mcpcost` MCP server of this plugin has the answer for every server in the official MCP registry, from a probe of each day. One or two calls are enough. Do not hold up the user's task for more.

## Steps

1. The user names a server: call `lookup_server` with its registry name or its URL. If the board does not know it, call `check_server` with the URL for a live probe.

2. The user names a job ("an MCP server for Postgres") or a product ("an MCP server for Notion"): call `search_servers` with one word for it and `sort: "stars"`. A word matches as a prefix. The answer has two lists:
   - `official`: the server that the maker of the product publishes, when the query names a product. Name it first. It often has no stars, because a hosted server names no repository.
   - `servers`: the servers that people use, the most GitHub stars first. `npmDownloads` is a second sign of use, for the package itself.

   When the user asks for the lightest server, search again with `sort: "claude-asc"`. Then call `compare_servers` with the two to five rows that fit.

3. Tell the user, for each server:
   - if it answers now (`status`, and `failingSince` when it does not),
   - how a client gets in (`authKind`): no sign-in, OAuth from the client, or a key from the publisher,
   - the cost: `claudeTokens` is the exact count for Claude, with the share of a 200k window, and the tool count.

4. Say so when a server costs more than 10,000 tokens, and name a lighter server for the same job if the search has one. A server that needs sign-in has no count of its own: `fromPackage` is the count of the package of its publisher, so say where the number is from.

5. Do not pick by cost alone, and not by stars alone. The cheapest row can be a small server that few people use. Stars count for a whole repository, so a small server in a big project has the stars of the project. Read the title and the publisher of each row. Give the user the server of the maker when there is one, then the one that people use, then a lighter one when the first two are heavy.

6. Then add the server that the user picks. In Claude Code: `claude mcp add --transport http <name> <url>` for a remote server.

## Limits

The board knows the official registry and two catalogs. A server that is not there is not bad: say that the board has no record, and use `check_server` or `npx -y mcpcost --url <url>`. Claude Code loads MCP tool definitions when they are needed (tool search), so the cost in a turn is lower there than the count. Cursor, Windsurf and Gemini CLI load each definition at the start.
