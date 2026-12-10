---
name: measure
description: "Measures what the MCP servers in the user's configs cost in context tokens, with npx mcpcost. Use when the context window is full and MCP tools take a large part of it, or when the user asks what their MCP servers cost, which server is the heaviest, or which one to drop."
when_to_use: 'Example requests: "my context is full", "I keep running out of context", "/context shows a lot of MCP tools", "how many tokens do my MCP servers use", "which MCP server costs the most", "which MCP servers can I remove".'
---

# Measure the token cost of the user's MCP servers

Every MCP server hands the agent its tool definitions at the start of a session. Those definitions are tokens, paid in every turn. The `mcpcost` CLI starts each configured server, lists its tools and counts the tokens.

## Run

1. Run the measurement from the project root:

   ```bash
   npx -y mcpcost --tools 5
   ```

   With no option, it reads the configs of Claude Code, Claude Desktop, Cursor, VS Code, Windsurf and Gemini CLI on this machine. The measurement runs on this machine and sends nothing to the board. Add `--config <file>` when the user names one file. Add `--json` when you need the numbers in a structured form.

2. When `ANTHROPIC_API_KEY` is set in the environment, add `--claude`. The counts are then exact for Claude, from the free `count_tokens` endpoint. Without the key the counts are an `o200k_base` estimate; the exact Claude count is about 1.9 times the estimate.

3. Local servers start with the command, args and env from the config, the same way the client starts them. Add `--no-stdio` when the user does not want local servers started.

## Report

- Give the total and the share of a 200k window, then one line per server with its tool count and cost.
- Name the servers above 10 000 tokens and their most expensive tools. Shorter descriptions, fewer optional parameters and fewer tools cut the cost.
- A server with the result `needs auth` is reachable but not measured until its header is in the config.
- Claude Code defers MCP tool definitions with tool search, so the per-turn cost there is lower than the measured total. Cursor, Windsurf and Gemini CLI load every definition up front, so there the total applies as measured.
- For a project that commits its `.mcp.json`, suggest `npx mcpcost --budget <tokens>` in CI. It exits with code 1 when the total is above the budget. The GitHub Action is `ondraulehla/mcpcost@v1`.

## A server that is too heavy

The `mcpcost` MCP server of this plugin can find a lighter server for the same job: `search_servers` with one word for the job and `sort: "claude-asc"`, then `compare_servers`. The skill `pick-server` has the steps. For a server that does not start in the measurement, use the skill `fix-server`.
