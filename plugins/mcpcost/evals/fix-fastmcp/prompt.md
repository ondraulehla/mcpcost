---
description: "A PyPI server stops at start on the FastMCP rename of mcp 2.0. The board knows the cause and the fix."
tags: [fix-server]
max_turns: 12
allowed_tools: [Read, Glob, Grep, Skill]
---

My MCP server "persome" does not start in Claude Code. This is its entry in the config:

```json
"persome": { "command": "uvx", "args": ["personal-model"] }
```

The log says only: `MCP error -32000: Connection closed`. Why does it fail, and what do I change?
