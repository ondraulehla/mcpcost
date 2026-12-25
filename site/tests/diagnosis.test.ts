import { describe, expect, it } from 'vitest';
import { diagnose, missingExtra, packageOf } from '../src/lib/diagnosis';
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

/** Start errors of PyPI packages on the board on 2026-12-21, each with the install command that its publisher prints. */
describe('a Python package that needs an extra to start', () => {
  const crashed = (url: string, error: string) => diagnose({ status: 'crashed', transport: 'stdio', url, error });

  it('gives the uvx line with the extra of the package itself', () => {
    const d = crashed('pypi:aegis-governance==1.4.2', 'MCP error -32000: Connection closed\nThe aegis-mcp-server command requires the optional \'mcp\' dependency.\nInstall it with:  pip install "aegis-governance[mcp]"');
    expect(d?.cause).toContain('optional part "aegis-governance[mcp]"');
    expect(d?.whatToDo).toContain('uvx --with "aegis-governance[mcp]" aegis-governance');
    expect(d?.whatToDo).toContain('"args": ["--with","aegis-governance[mcp]","aegis-governance"]');
  });

  it('reads the command with each kind of quote, with none, and with uv add', () => {
    expect(missingExtra("Run: pip install 'diffgrab[cli]'", 'diffgrab')).toEqual({ requirement: 'diffgrab[cli]', own: true });
    expect(missingExtra('CLI requires: pip install browsegrab[cli]', 'browsegrab')).toEqual({ requirement: 'browsegrab[cli]', own: true });
    expect(missingExtra('Install with `pip install specleft[mcp]`.', 'specleft')).toEqual({ requirement: 'specleft[mcp]', own: true });
    expect(missingExtra("Install with: uv add 'parbaked[mcp]'", 'parbaked')).toEqual({ requirement: 'parbaked[mcp]', own: true });
    expect(missingExtra('pip install Tinysuite_Context[server]', 'tinysuite-context')?.own).toBe(true);
  });

  it('adds the requirement of another package next to the package', () => {
    const d = crashed('pypi:automox-mcp==2.2.11', "ImportError: email-validator is not installed, run `pip install 'pydantic[email]'`\nModuleNotFoundError: No module named 'email_validator'");
    expect(d?.cause).toContain('pydantic[email] is not installed');
    expect(d?.whatToDo).toContain('uvx --with "pydantic[email]" automox-mcp');
  });

  it('leaves an error with no extra, an npm package and the mcp 2.x errors as they were', () => {
    expect(missingExtra("Install API extras: pip install 'fastapi>=0.115' 'uvicorn>=0.30'  (or pip install -e '.[api]')", 'battery-erp')).toBeUndefined();
    expect(crashed('pypi:x==1', "ModuleNotFoundError: No module named 'yaml'")?.whatToDo).toContain('Read errorOutput');
    expect(crashed('npm:x@1.0.0', 'Run: pip install "x[mcp]"')?.whatToDo).toContain('Read errorOutput');
    const renamed = crashed('pypi:x==1', "ModuleNotFoundError: No module named 'mcp.server.fastmcp'. Try: pip install 'x[mcp]'");
    expect(renamed?.whatToDo).toContain('mcp<2');
  });

  it('says that a bundle which needs a path of the user is not broken', () => {
    const error = 'requires a file or directory of the user that the probe does not have: "NovaSpace gateway profile" (user_config.profile_directory). The process printed: MCP error -32000: Connection closed';
    const d = diagnose({ status: 'needs_args', transport: 'stdio', url: 'mcpb:https://github.com/x/y/releases/download/v1/y.mcpb', error });
    expect(d?.cause).toContain('The server is not broken');
    expect(d?.whatToDo).toContain('the path that errorOutput names');
    expect(diagnose({ status: 'needs_env', transport: 'stdio', url: 'mcpb:https://x.example/y.mcpb', error })?.cause).toContain('not broken');
    expect(diagnose({ status: 'needs_args', transport: 'stdio', url: 'npm:x@1.0.0', error: 'usage: x <dir>' })?.whatToDo).toContain('"args"');
    expect(diagnose({ status: 'needs_env', transport: 'stdio', url: 'npm:x@1.0.0', error: 'API_KEY is not set' })?.whatToDo).toContain('"env"');
  });
});
