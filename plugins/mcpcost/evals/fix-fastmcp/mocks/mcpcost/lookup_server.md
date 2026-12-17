{
 "name": "io.github.Intuition-Lab/personal-model",
 "title": "Persome",
 "url": "pypi:personal-model==0.3.2",
 "transport": "stdio",
 "host": "pypi.org",
 "status": "needs_old_sdk",
 "statusLabel": "needs mcp<2",
 "httpStatus": null,
 "authScheme": null,
 "authKind": null,
 "authDocumentation": null,
 "protocolVersion": null,
 "toolCount": 16,
 "stars": 1337,
 "npmDownloads": null,
 "claudeTokens": 9076,
 "claudeTokensClaudeCode": 9220,
 "claudeModel": "claude-opus-5-5",
 "claudeError": null,
 "failingSince": null,
 "down": false,
 "toolsTokens": 5527,
 "toolsTokensNote": "o200k_base estimate; claudeTokens is exact",
 "shareOf200k": 4.54,
 "latencyMs": {
  "initialize": 3016,
  "toolsList": 10
 },
 "topTools": [
  {
   "name": "search",
   "tokens": 845
  },
  {
   "name": "read_recent_capture",
   "tokens": 712
  },
  {
   "name": "current_context",
   "tokens": 544
  }
 ],
 "probedAt": "2026-12-17T07:53:03.662Z",
 "page": "https://mcpcost.ulehla.dev/s/io.github.Intuition-Lab/personal-model",
 "diagnosis": {
  "cause": "The package imports FastMCP from mcp.server.fastmcp. mcp 2.0, the Python SDK of 28 July 2026, renamed FastMCP to MCPServer, and a plain install gets mcp 2.x, so the package stops at the import. With mcp below 2 it starts and lists its tools.",
  "whatToDo": "Start the package with mcp below 2 until the publisher has a fix: uvx --with \"mcp<2\" personal-model. In a client config: \"command\": \"uvx\", \"args\": [\"--with\", \"mcp<2\", \"personal-model\"].",
  "fixPage": "https://mcpcost.ulehla.dev/errors/no-module-named-mcp-server-fastmcp"
 },
 "errorOutput": "MCP error -32000: Connection closed\nModuleNotFoundError: No module named 'mcp.server.fastmcp'. This is mcp 2.x,\nwhere FastMCP was renamed to MCPServer (from mcp"
}
