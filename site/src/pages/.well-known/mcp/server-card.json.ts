import type { APIRoute } from 'astro';
import { catalogResponse, serverCard } from '../../../lib/catalog';

/** The server card of the board's MCP server, for directories that list a server without a connection. */
export const GET: APIRoute = () => catalogResponse(serverCard());
