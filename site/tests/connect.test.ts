import { describe, expect, it } from 'vitest';
import { MCP_URL, CLAUDE_CODE_ADD, SKILLS_ADD, VSCODE_INSTALL, askAbout } from '../src/lib/connect';

describe('connect', () => {
  it('gives VS Code the server as URL-encoded JSON', () => {
    const [handler, query] = VSCODE_INSTALL.split('?');
    expect(handler).toBe('vscode:mcp/install');
    expect(JSON.parse(decodeURIComponent(query))).toEqual({ name: 'mcpcost', type: 'http', url: MCP_URL });
  });

  it('adds the server to Claude Code over HTTP', () => {
    expect(CLAUDE_CODE_ADD).toBe('claude mcp add --transport http mcpcost https://mcpcost.ulehla.dev/mcp');
  });

  it('names the repository for the skills CLI', () => {
    expect(SKILLS_ADD).toBe('npx skills add ondraulehla/mcpcost');
  });

  it('names the server and the board in the question', () => {
    const q = askAbout('io.github.upstash/context7');
    expect(q).toContain('mcpcost');
    expect(q).toContain('io.github.upstash/context7');
  });
});
