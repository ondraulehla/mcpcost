# mcpcost for Claude Code

Three skills and one MCP server. They answer the questions that come up when you work with MCP servers: why a server does not connect, which server to add, and what your servers cost in context tokens.

The data comes from [mcpcost.ulehla.dev](https://mcpcost.ulehla.dev), a public board. It calls every server in the official MCP registry once a day and starts its npm and PyPI packages in a container.

## Install

```
/plugin install mcpcost --marketplace ondraulehla/mcpcost
```

## Skills

Claude uses a skill when your task fits it. You can also call a skill by name.

| Skill | When |
|---|---|
| `/mcpcost:fix-server` | An MCP server does not connect, does not start or shows no tools. |
| `/mcpcost:pick-server` | You want to add or choose an MCP server. |
| `/mcpcost:measure` | Your context is full, or you want to know what your MCP servers cost. |

## MCP server

`https://mcpcost.ulehla.dev/mcp`, Streamable HTTP, no sign-in. Five tools, all read-only: `lookup_server`, `search_servers`, `compare_servers`, `check_server`, `registry_summary`.

## What it sends

- **To the board.** The skills call the MCP server with the name, the URL or the package name of the server you ask about. They send no header, no token and no value of an environment variable. The board keeps a count for the day and nothing about one call.
- **From `measure`.** It runs `npx mcpcost` on your machine. The command starts the servers of your config the way your client does and connects to their URLs. With `ANTHROPIC_API_KEY` set and the option `--claude`, it sends the tool definitions of your servers to the Anthropic `count_tokens` endpoint for an exact count. It sends nothing to the board.

The privacy policy: https://mcpcost.ulehla.dev/privacy

## License

MIT. Source and issues: https://github.com/ondraulehla/mcpcost
