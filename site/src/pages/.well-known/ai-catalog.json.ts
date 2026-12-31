import type { APIRoute } from 'astro';
import { aiCatalog, catalogResponse } from '../../lib/catalog';

/** The AI catalog of the domain: it names the server card of the board's MCP server. */
export const GET: APIRoute = () => catalogResponse(aiCatalog());
