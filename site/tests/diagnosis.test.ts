import { describe, expect, it } from 'vitest';
import { diagnose, packageOf } from '../src/lib/diagnosis';
import { STATUS_LABEL } from '../src/lib/format';

describe('the package of a board URL', () => {
  it('drops the version and keeps a scope', () => {
    expect(packageOf('pypi:geolocation-ai-mcp==1.0.11')).toEqual({ registry: 'pypi', name: 'geolocation-ai-mcp' });
    expect(packageOf('npm:@zanaat/baron-mcp-server@0.45.0')).toEqual({ registry: 'npm', name: '@zanaat/baron-mcp-server' });
    expect(packageOf('npm:yazio-mcp@0.0.27')).toEqual({ registry: 'npm', name: 'yazio-mcp' });
    expect(packageOf('npm:@scope/name')).toEqual({ registry: 'npm', name: '@scope/name' });
    expect(packageOf('https://x.example/mcp')).toBeUndefined();
    expect(packageOf('oci:ghcr.io/a/b:1.0')).toBeUndefined();
  });
});

describe('the diagnosis of a server that is not ok', () => {
  it('has nothing to say about a server that answers', () => {
    expect(diagnose({ status: 'ok' })).toBeUndefined();
  });

  it('has a cause and an action for each status of the board', () => {
    for (const status of Object.keys(STATUS_LABEL).filter((s) => s !== 'ok')) {
      const d = diagnose({ status, transport: 'streamable-http', url: 'https://x.example/mcp' });
      expect(d?.cause.length, status).toBeGreaterThan(20);
      expect(d?.whatToDo.length, status).toBeGreaterThan(20);
      expect(`${d?.cause}${d?.whatToDo}`, status).not.toContain('—');
    }
  });

  it('says how a client gets into a server that needs sign-in', () => {
    expect(diagnose({ status: 'auth', authKind: 'oauth-dcr' })?.whatToDo).toMatch(/sign in when the client opens the browser/);
    expect(diagnose({ status: 'auth', authKind: 'token', httpStatus: 403 })).toMatchObject({ cause: expect.stringContaining('HTTP 403'), whatToDo: expect.stringContaining('Authorization header') });
    expect(diagnose({ status: 'auth', authKind: 'oauth', authDocumentation: 'https://x.example/docs/auth' })?.whatToDo).toContain('https://x.example/docs/auth');
  });

  it('gives the command with mcp below 2 for a package written for mcp 1.x', () => {
    const d = diagnose({ status: 'needs_old_sdk', transport: 'stdio', url: 'pypi:geolocation-ai-mcp==1.0.11' });
    expect(d?.whatToDo).toContain('uvx --with "mcp<2" geolocation-ai-mcp');
    expect(d?.whatToDo).toContain('"args": ["--with", "mcp<2", "geolocation-ai-mcp"]');
    expect(d?.fixPage).toBe('https://mcpcost.ulehla.dev/errors/no-module-named-mcp-server-fastmcp');
  });

  it('knows a start error of mcp 2.x in a crash, and says to read the output of any other crash', () => {
    const known = diagnose({ status: 'crashed', transport: 'stdio', url: 'pypi:old-server==0.1.0', error: "MCP error -32000: Connection closed\nImportError: cannot import name 'McpError' from 'mcp.shared.exceptions'" });
    expect(known?.fixPage).toBe('https://mcpcost.ulehla.dev/errors/cannot-import-name-mcperror');
    expect(known?.whatToDo).toContain('uvx --with "mcp<2" old-server');
    const other = diagnose({ status: 'crashed', transport: 'stdio', url: 'npm:x@1.0.0', error: 'MCP error -32000: Connection closed\nNo policy found' });
    expect(other?.fixPage).toBeUndefined();
    expect(other?.whatToDo).toContain('errorOutput');
  });

  it('tells a package that did not answer from a remote server that did not answer', () => {
    expect(diagnose({ status: 'timeout', transport: 'stdio', url: 'npm:x@1.0.0' })?.whatToDo).toContain('npx mcpcost');
    expect(diagnose({ status: 'timeout', transport: 'streamable-http', url: 'https://x.example/mcp' })?.whatToDo).toContain('check_server');
  });
});
