# mcpcost

[![npm](https://img.shields.io/npm/v/mcpcost)](https://www.npmjs.com/package/mcpcost) [![CI](https://github.com/ondraulehla/mcpcost/actions/workflows/ci.yml/badge.svg)](https://github.com/ondraulehla/mcpcost/actions/workflows/ci.yml) [![license](https://img.shields.io/npm/l/mcpcost)](LICENSE)

**`top` for your MCP servers: how many tokens do their tool definitions cost before the first prompt?**

mcpcost is the CLI of [mcpcost](https://github.com/ondraulehla/mcpcost), the board that probes every remote server in the official MCP registry. The board tells you about servers out there. mcpcost tells you about yours.

No install is necessary to ask about a server in the registry. The board is an MCP server too, at `https://mcpcost.ulehla.dev/mcp` (Streamable HTTP, no sign-in). It is in the [Claude directory](https://claude.ai/directory/mcpcost), and [mcpcost.ulehla.dev/connect](https://mcpcost.ulehla.dev/connect) shows how to add it to Claude Code, VS Code, Cursor and ChatGPT.

Every MCP server you configure hands your agent its tool definitions at the start of each session. Those definitions are tokens, and you pay for them in every turn. This command starts each configured server, lists its tools and tells you what they cost.

```
$ npx mcpcost --config .mcp.json --tools 3

mcpcost 0.3.6 · tool definitions your agent loads before the first prompt
  .mcp.json

  server      source     result               tools  tokens  of 200k
  ──────────  ─────────  ───────────────────  ─────  ──────  ───────
  filesystem  .mcp.json  alive                   14   1 650    0.8 %
  everything  .mcp.json  alive                   13   1 075    0.5 %
  deepwiki    .mcp.json  alive                    3     239    0.1 %
  github      .mcp.json  needs auth (Bearer)
  apify       .mcp.json  needs auth (Bearer)
  ──────────  ─────────  ───────────────────  ─────  ──────  ───────
  total                  3 of 5 measured         30   2 964    1.5 %

  github: Streamable HTTP error: Error POSTing to endpoint: bad request: missing required Authorization header
  apify: Streamable HTTP error: Error POSTing to endpoint: {"error":"invalid_token", ...

  filesystem: most expensive tools
        185  read_text_file
        162  edit_file
        148  search_files
```

That run measured this `.mcp.json`: the filesystem and everything reference servers over stdio, DeepWiki, the GitHub MCP and Apify over HTTP. Servers that need auth are reachable but not measured until you put the header in the config.

It reads the config files of Claude Code (`.mcp.json`, `~/.claude.json`), Claude Desktop, Cursor, VS Code, Windsurf and Gemini CLI. Remote servers are probed over Streamable HTTP or SSE with the headers from your config. Local servers are started over stdio with the command, args and env from your config, the same way your client starts them.

## Options

```
mcpcost [options]                 measure every server in the configs it can find
mcpcost --config <file>           measure one config file (repeatable)
mcpcost --url <url>               measure one remote server (repeatable)
mcpcost --stdio "<command args>"  measure one local server (repeatable)

--window <tokens>    context window for the percentages (default 200000)
--budget <tokens>    exit with code 1 when the total is above this
--tools <n>          list the n most expensive tools of each server
--claude             exact counts from the Anthropic count_tokens endpoint (free, needs ANTHROPIC_API_KEY)
--model <id>         model for --claude (default claude-opus-5-5)
--timeout <ms>       per server (default 15000)
--no-stdio           do not start local servers, only measure remote ones
--json               machine-readable output
```

`--budget` makes it a CI check: commit your `.mcp.json`, run `npx mcpcost --budget 30000` in the pipeline, and a pull request that adds a 40 000-token server fails.

## As an MCP server

```json
{ "mcpServers": { "mcpcost": { "command": "npx", "args": ["-y", "mcpcost", "mcp"] } } }
```

`mcpcost mcp` serves the same measurements over stdio, so an agent can check a server before it is added to a config. Six tools: `measure_server` (a remote URL or a local command, probed now), `measure_config` (every server in a config file), and four that read the public board, which probes the whole registry daily, without contacting a server: `lookup_server`, `search_servers`, `compare_servers` (two to five side by side, as JSON, a Markdown table or CSV) and `registry_summary` (the whole registry in numbers). With `ANTHROPIC_API_KEY` in the environment the counts are exact. The repository's `Dockerfile` builds the same server for containers.

The remote server at `https://mcpcost.ulehla.dev/mcp` has the four board tools and `check_server`, which probes a public URL from the board. Use it when the agent cannot start a local process: `claude mcp add --transport http mcpcost https://mcpcost.ulehla.dev/mcp`.

## How tokens are counted

Two ways.

**Exact, with `--claude`.** mcpcost asks the Anthropic `count_tokens` endpoint. It sends one request with the server's tools and one request without them. The difference is what the tools cost, as the model sees them. The endpoint is free and calls no model. It needs `ANTHROPIC_API_KEY` in the environment. You get two numbers: the tools as published, and the tools as Claude Code names them (`mcp__<server>__<tool>`, where `<server>` is the key in your config). The default model is `claude-opus-5-5`. `--budget` then applies to the exact total.

```bash
ANTHROPIC_API_KEY=sk-ant-… npx mcpcost --claude
```

**Estimate, by default.** Each tool is serialised as compact JSON with `name`, `description` and `input_schema`, and counted with the `o200k_base` tokenizer. No key is needed. The exact Claude count is about 1.9 times this estimate at the median, because Claude renders schemas in its own format and tokenises prose in its own way. The estimate is the same for every server, so servers stay comparable.

The [public board](https://mcpcost.ulehla.dev) shows both numbers for every remote server in the official registry.

## Library

```ts
import { probeRemote, probeStdio, discoverConfigs } from 'mcpcost';

const r = await probeRemote(
  { url: 'https://mcp.deepwiki.com/mcp', type: 'streamable-http' },
  { claude: { apiKey: process.env.ANTHROPIC_API_KEY!, serverName: 'deepwiki' } } // optional
);
r.status;                   // 'ok' | 'auth' | 'payment' | 'not_found' | 'timeout' | ...
r.toolsTokens;              // 239, the o200k_base estimate
r.claude?.tokens;           // 438, exact for claude-opus-5-5
r.claude?.tokensClaudeCode; // 462, with the mcp__deepwiki__ prefix
r.tools;                    // [{ name, tokens, bytes, descriptionChars }, ...]
```

## Licence

MIT
