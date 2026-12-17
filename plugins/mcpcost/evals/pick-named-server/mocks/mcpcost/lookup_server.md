{
 "name": "com.notion/mcp",
 "title": null,
 "url": "https://mcp.notion.com/mcp",
 "transport": "streamable-http",
 "host": "mcp.notion.com",
 "status": "auth",
 "statusLabel": "needs auth",
 "httpStatus": 401,
 "authScheme": "Bearer",
 "authKind": "oauth-dcr",
 "authDocumentation": null,
 "protocolVersion": null,
 "toolCount": null,
 "stars": null,
 "npmDownloads": null,
 "claudeTokens": null,
 "claudeTokensClaudeCode": null,
 "claudeModel": null,
 "claudeError": null,
 "failingSince": null,
 "down": false,
 "toolsTokens": null,
 "toolsTokensNote": "o200k_base estimate; claudeTokens is exact",
 "shareOf200k": null,
 "latencyMs": {
  "initialize": null,
  "toolsList": null
 },
 "topTools": null,
 "probedAt": "2026-12-17T10:18:19.076Z",
 "page": "https://mcpcost.ulehla.dev/s/com.notion/mcp",
 "fromPackage": {
  "package": "@notionhq/notion-mcp-server",
  "registry": "npm",
  "status": "ok",
  "toolCount": 24,
  "claudeTokens": 33274,
  "toolsTokens": 17140,
  "probedAt": "2026-12-17T08:16:33.631Z"
 },
 "diagnosis": {
  "cause": "The server is up and needs sign-in: it answers HTTP 401 to a request with no credentials.",
  "whatToDo": "Add the server to your client and sign in when the client opens the browser. The server lets a client register itself, so you need no key."
 },
 "errorOutput": "Streamable HTTP error: Error POSTing to endpoint: "
}
