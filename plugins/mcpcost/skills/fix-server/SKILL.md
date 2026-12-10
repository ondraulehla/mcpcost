---
name: fix-server
description: "Finds why an MCP server does not connect, does not start or shows no tools, and says what to change. Use when an MCP server fails, shows \"failed\" in /mcp, times out, asks for sign-in, stops at start, or when the user pastes an error from an MCP server."
when_to_use: 'Example requests: "my MCP server will not connect", "the X MCP server failed", "MCP error -32000: Connection closed", "No module named mcp.server.fastmcp", "the tools of X do not show up", "is the X MCP server down", "why does X not work in Claude".'
---

# Find why an MCP server does not work

The `mcpcost` MCP server of this plugin reads a public board that calls every server in the official MCP registry once a day and starts its npm and PyPI packages in a container. So it knows if a server fails for everybody or only for this user. Use it before you change the config by trial and error.

Give the board only the URL or the package name of the server. Do not send a header, a token or the value of an environment variable to any tool.

## Steps

1. Find the entry of the server: `claude mcp get <name>`, or the config file that the user names (for a project, `.mcp.json`). You need only its URL (a remote server) or its command and arguments (a local server).

2. A remote server: call `lookup_server` with the URL, or with the registry name if you know it. If the board does not know the URL, call `check_server` with it: that is a live probe.

3. A local server: the package is in the arguments of `npx` or `uvx`. Call `lookup_server` with the package name. The board started the same package in a container. If the board has no match, call `search_servers` with a word of the name.

4. Read the answer:
   - `diagnosis.cause` and `diagnosis.whatToDo`: why the server gives no tool list and what its user can do. `errorOutput` has the text of the failure.
   - `failingSince` and `down`: the server fails for everybody. No change of the config helps. Say so, and offer another server with `search_servers`.
   - `status` is `ok`: the server works for other clients, so the fault is on this machine. Compare the URL and the transport (`http` or `sse`) in the config with `url` in the answer. Then look at the headers, the environment variables and the network.
   - `status` is `auth`: `authKind` says how a client gets in. `oauth-dcr`: sign in from the client (`/mcp` in Claude Code). `token`: a key from the publisher goes into the header.

5. If the board has no answer, start the server the way the client does and read its output:

   ```bash
   npx -y mcpcost --config .mcp.json
   ```

## A cause that is newer than most training data

mcp 2.0, the Python SDK of 28 July 2026, renamed `FastMCP` to `MCPServer` and removed names. A PyPI package that was written for mcp 1.x and asks for `mcp` with no upper bound stops at start with one of these:

- `ModuleNotFoundError: No module named 'mcp.server.fastmcp'`
- `ImportError: cannot import name 'FastMCP' from 'mcp.server'`
- `AttributeError: 'Server' object has no attribute 'list_tools'`
- `ImportError: cannot import name 'streamablehttp_client'`
- `ImportError: cannot import name 'McpError'`

The fix for a user is to start the package with mcp below 2: `"command": "uvx", "args": ["--with", "mcp<2", "<package>"]`. The fix for the publisher, with the code before and after, is at https://mcpcost.ulehla.dev/errors.

## Report

Give the cause in one sentence, then the exact change to the config. Say if the fault is on the side of the publisher. Do not change the config before the user agrees.
