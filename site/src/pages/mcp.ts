import type { APIRoute } from 'astro';
import { fromSnapshot } from '../lib/mcp-snapshot';
import { countUse } from '../lib/mcp-use';

/**
 * mcpcost as an MCP server, five tools over the same data as the board (src/lib/mcp-server.ts).
 * initialize, tools/list, ping and the notifications come from a snapshot of the SDK's answers;
 * every other request goes to the SDK, which this route loads only for them. Each request adds one to a daily
 * count by client and method (src/lib/mcp-use.ts), written after the answer.
 */
async function handle(request: Request): Promise<Response> {
  let message: unknown;
  const quick = await fromSnapshot(request, (m) => {
    message = m;
  });
  countUse(request, message);
  const res = quick instanceof Response ? quick : await (await import('../lib/mcp-server')).answer(quick);
  const h = new Headers(res.headers);
  h.set('access-control-allow-origin', '*');
  h.set('access-control-allow-headers', 'content-type, mcp-protocol-version, mcp-session-id, accept');
  h.set('cache-control', 'no-store');
  return new Response(res.body, { status: res.status, headers: h });
}

export const POST: APIRoute = ({ request }) => handle(request);
/**
 * GET asks for a stream of messages from the server. This server is stateless and sends none, so the answer is 405,
 * which the specification gives for that case (Streamable HTTP, "Listening for messages from the server"). Until
 * 2026-12-17 the SDK answered 200 with a stream that ended at once. Claude Code 2.1.347 opened it again right away:
 * 197 000 requests from one client in a day, and each one was a row written to the count of use. A GET gets no count.
 */
export const GET: APIRoute = () =>
  new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this server has no stream. Send JSON-RPC with POST.' }, id: null }), {
    status: 405,
    headers: { allow: 'POST, OPTIONS', 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }
  });
export const DELETE: APIRoute = ({ request }) => handle(request);
export const OPTIONS: APIRoute = () =>
  new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, DELETE, OPTIONS', 'access-control-allow-headers': 'content-type, mcp-protocol-version, mcp-session-id, accept' } });
