import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleNeedsPath, bundlePaths, classify, fallbackEnvs, optionalEnvNames, placeholderEnv, runLine, runnerPlan, sdkPin, typedValue, withoutNames } from './stdio-classify.js';
import { stderrSummary } from '../packages/mcpcost/src/stdio.js';

const closed = 'MCP error -32000: Connection closed';
const failed = (stderr: string) => classify({ status: 'error', error: `${closed}\n${stderrSummary(stderr)}` }).status;

test('a Python traceback that ends in a missing variable wants setup, not a fix', () => {
  const trace = ['Traceback (most recent call last):', '  File "/work/bin/server", line 8, in <module>', '    sys.exit(main())', '  File "/work/uv/server/lib/python3.12/site-packages/server/main.py", line 12, in main', "    key = os.environ['OPENAI_API_KEY']", "KeyError: 'OPENAI_API_KEY'"].join('\n');
  assert.equal(failed(trace), 'needs_env');
  assert.equal(failed('Traceback (most recent call last):\n  File "x.py", line 3\nValueError: Please set GITHUB_TOKEN before you start the server'), 'needs_env');
  assert.equal(failed('Error: Missing required environment variable: NOTION_TOKEN\n    at file:///work/node_modules/x/index.js:4:9'), 'needs_env');
  assert.equal(failed('Traceback (most recent call last):\n  File "x"\nRuntimeError: npc_verify API package not found. Set NPC_VERIFY_API_PATH to the directory'), 'needs_env');
});

test('a module that is not there or a syntax error is a broken package', () => {
  assert.equal(failed("Traceback (most recent call last):\n  File \"x\", line 4\nModuleNotFoundError: No module named 'mcp.server.fastmcp'"), 'crashed');
  assert.equal(failed("node:internal/modules/cjs/loader:1228\n  throw err;\n  ^\n\nError: Cannot find module 'zod'\nRequire stack:\n- /work/node_modules/x/index.js"), 'crashed');
  assert.equal(failed("file:///work/node_modules/x/index.js:3\nSyntaxError: Unexpected token '?'"), 'crashed');
  assert.equal(classify({ status: 'error', error: closed }).status, 'crashed');
});

test('a PyPI package that stops at the import of FastMCP from mcp 2.x is installed once more with mcp<2', () => {
  // The message of mcp 2.x, src/mcp/server/fastmcp.py in modelcontextprotocol/python-sdk.
  const moved = "Traceback (most recent call last):\n  File \"/work/bin/server\", line 4\nModuleNotFoundError: No module named 'mcp.server.fastmcp'. This is mcp 2.x, where FastMCP was renamed to MCPServer (from mcp.server.mcpserver import MCPServer) and other APIs changed; see the migration guide at https://py.sdk.modelcontextprotocol.io/v2/migration/#fastmcp-renamed-to-mcpserver or pin 'mcp<2' to keep running v1 code.";
  const { status, text } = classify({ status: 'error', error: `${closed}\n${stderrSummary(moved)}` });
  assert.equal(status, 'crashed');
  assert.equal(sdkPin('pypi', status, text), 'mcp<2');
  // Only that import, only PyPI, and only a crash: another missing module is the package's own defect.
  assert.equal(sdkPin('pypi', 'crashed', "ModuleNotFoundError: No module named 'httpx'"), undefined);
  assert.equal(sdkPin('npm', 'crashed', text), undefined);
  assert.equal(sdkPin('pypi', 'needs_env', text), undefined);
});

test('the network on start, a usage text and a foreign binary each have their own status', () => {
  assert.equal(failed('Error: getaddrinfo ENOTFOUND api.example.com\n    at GetAddrInfoReqWrap.onlookup'), 'needs_network');
  assert.equal(failed('usage: server [-h] --db PATH\nserver: error: the following arguments are required: --db'), 'needs_args');
  assert.equal(classify({ status: 'error', error: 'spawn ENOEXEC' }).status, 'no_bin');
  assert.equal(classify({ status: 'error', error: `${closed}\ndocker: Error response from daemon: exec: "serve": executable file not found in $PATH` }).status, 'no_bin');
});

test('the summary keeps the exception line and the first error of Node, not the middle of a trace', () => {
  const frames = Array.from({ length: 200 }, (_, i) => `    at frame${i} (node:internal/modules/esm/loader:${i})`).join('\n');
  const summary = stderrSummary(`Error: OPENAI_API_KEY is not set\n${frames}`);
  assert.match(summary.split('\n')[0], /^Error: OPENAI_API_KEY is not set/);
  assert.ok(summary.length <= 600);
});

test('every listed variable gets a value: its default, else a placeholder', () => {
  const pkg = { environmentVariables: [{ name: 'API_KEY', isRequired: true, isSecret: true }, { name: 'REGION', default: 'eu' }, { name: 'REMOTE' }] };
  assert.deepEqual(placeholderEnv(pkg), { API_KEY: 'mcpcost-placeholder-secret', REGION: 'eu', REMOTE: 'mcpcost-placeholder' });
  assert.deepEqual(placeholderEnv({}), {});
});

test('a variable that is not required and has no default is one a client leaves unset', () => {
  // The entry of io.github.alexar76/histor 0.10.0: one variable, no isRequired, no default. Its launcher wants a URL in it.
  assert.deepEqual(optionalEnvNames({ environmentVariables: [{ name: 'HISTOR_MCP_REMOTE', description: 'Public HISTOR instance to query' }] }), ['HISTOR_MCP_REMOTE']);
  // 0.11.0 gives a default, so the variable keeps that value in both starts.
  assert.deepEqual(optionalEnvNames({ environmentVariables: [{ name: 'HISTOR_MCP_REMOTE', default: 'https://histor.modelmarket.dev' }] }), []);
  assert.deepEqual(optionalEnvNames({ environmentVariables: [{ name: 'API_KEY', isRequired: true }, { name: 'DEBUG', isRequired: false }] }), ['DEBUG']);
  assert.deepEqual(optionalEnvNames({}), []);
});

test('the second start keeps the required variables, the defaults and what the server asked for', () => {
  const pkg = { environmentVariables: [{ name: 'API_KEY', isRequired: true }, { name: 'REGION', default: 'eu' }, { name: 'REMOTE' }] };
  const env = { ...placeholderEnv(pkg), ASKED_FOR: 'mcpcost-placeholder' };
  assert.deepEqual(withoutNames(env, optionalEnvNames(pkg)), { API_KEY: 'mcpcost-placeholder', REGION: 'eu', ASKED_FOR: 'mcpcost-placeholder' });
});

test('a value that the entry fixes is set as it is, and its variable is not optional', () => {
  const pkg = { environmentVariables: [{ name: 'TRANSPORT', value: 'stdio' }, { name: 'SITE_URL', value: 'https://{tenant}.example.com' }] };
  assert.deepEqual(placeholderEnv(pkg), { TRANSPORT: 'stdio', SITE_URL: 'mcpcost-placeholder' });
  assert.deepEqual(optionalEnvNames(pkg), ['SITE_URL']);
});

test('a typed value has the shape that the variable expects', () => {
  const v = (name: string, more: object = {}) => typedValue({ name, ...more });
  // What the entry itself gives comes first.
  assert.equal(v('MODE', { value: 'stdio', default: 'http' }), 'stdio');
  assert.equal(v('DB_TYPE', { choices: ['mysql', 'postgresql'] }), 'mysql');
  assert.equal(v('RECALL_DSN', { placeholder: 'postgresql://recall:recall@localhost:5432/recall' }), 'postgresql://recall:recall@localhost:5432/recall');
  assert.equal(v('SYMBOLS', { placeholder: 'BTC,ETH' }), 'BTC,ETH');
  // An example that is a sentence is not a value.
  assert.equal(v('APP_SECRET', { placeholder: 'output of: openssl rand -base64 32', isSecret: true }), 'mcpcost-placeholder-secret');
  // The format, with a default from the description when it names one.
  assert.equal(v('MAX_PRICE_USD', { format: 'number', description: 'Per-purchase spend cap in USD. Default 0.50.' }), '0.50');
  assert.equal(v('ORG_ID', { format: 'number', description: 'Organisation ID' }), '1');
  assert.equal(v('SEND_FEEDBACK', { format: 'boolean', description: 'true or false' }), 'false');
  assert.equal(v('SAFE_MODE', { format: 'boolean', description: 'Defaults to True.' }), 'true');
  // A default that the description names: the case of HISTOR 0.10.0.
  assert.equal(v('HISTOR_MCP_REMOTE', { description: 'Public HISTOR instance to query (default https://histor.modelmarket.dev). Pass --local to serve your own log.' }), 'https://histor.modelmarket.dev');
  assert.equal(v('IMAP_PORT', { description: 'IMAP port. Defaults to 993.' }), '993');
  // A name that says URL: the example of the description, else a URL that goes nowhere.
  assert.equal(v('UNRAID_API_URL', { description: 'Base URL of your Unraid server, e.g. http://192.168.1.100.' }), 'http://192.168.1.100');
  assert.equal(v('API_URL', { description: 'For example https://<your-host>/api' }), 'https://mcpcost-placeholder.invalid');
  assert.equal(v('GOTIFY_URL'), 'https://mcpcost-placeholder.invalid');
  // A path.
  assert.equal(v('VAULT', { format: 'filepath' }), '/tmp/mcpcost-placeholder');
  assert.equal(v('CONFIG_DIR'), '/tmp/mcpcost-placeholder');
  // Nothing says what it is: the plain placeholder. A name with COUNT or ENABLED in it says nothing.
  assert.equal(v('ACCOUNT_TOKEN', { isSecret: true }), 'mcpcost-placeholder-secret');
  assert.equal(v('ENABLED_TOOLGROUPS', { description: 'Comma-separated tool groups to enable (readonly, write).' }), 'mcpcost-placeholder');
});

test('after a failed start: without the optional variables, then with typed values, and nothing twice', () => {
  const pkg = { environmentVariables: [{ name: 'API_KEY', isRequired: true, isSecret: true }, { name: 'BASE_URL', isRequired: true }, { name: 'DEBUG' }] };
  const env = placeholderEnv(pkg);
  assert.deepEqual(fallbackEnvs(pkg, env), [
    { API_KEY: 'mcpcost-placeholder-secret', BASE_URL: 'mcpcost-placeholder' },
    { API_KEY: 'mcpcost-placeholder-secret', BASE_URL: 'https://mcpcost-placeholder.invalid' }
  ]);
  // Only optional variables: one more start. The typed one would be the same.
  assert.deepEqual(fallbackEnvs({ environmentVariables: [{ name: 'REMOTE' }] }, { REMOTE: 'mcpcost-placeholder' }), [{}]);
  // Nothing optional and nothing to type: no more starts.
  assert.deepEqual(fallbackEnvs({ environmentVariables: [{ name: 'API_KEY', isRequired: true }] }, { API_KEY: 'mcpcost-placeholder' }), []);
  assert.deepEqual(fallbackEnvs({}, {}), []);
  // What the server asked for by name stays; a value from a bundle's manifest stays as it is.
  const bundle = { environmentVariables: [{ name: 'DATA_DIR', isRequired: true }, { name: 'EXTRA' }] };
  assert.deepEqual(fallbackEnvs(bundle, { DATA_DIR: '/bundle/data', EXTRA: 'from-manifest', ASKED_FOR: 'mcpcost-placeholder' }, { DATA_DIR: '/bundle/data', EXTRA: 'from-manifest' }), []);
  assert.deepEqual(fallbackEnvs(bundle, { DATA_DIR: 'mcpcost-placeholder', EXTRA: 'mcpcost-placeholder', ASKED_FOR: 'mcpcost-placeholder' }), [
    { DATA_DIR: 'mcpcost-placeholder', ASKED_FOR: 'mcpcost-placeholder' },
    { DATA_DIR: '/tmp/mcpcost-placeholder', ASKED_FOR: 'mcpcost-placeholder' }
  ]);
});

test('the runtime arguments of a PyPI entry are read as the line of uvx', () => {
  // io.github.masondelan/selvedge 0.3.20 (issue 16): the server is a console script with another name than the package.
  const selvedge = runnerPlan('pypi', { identifier: 'selvedge', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'selvedge', isRequired: true }, { type: 'positional', value: 'selvedge-server', valueHint: 'selvedge-server', isRequired: true }] });
  assert.deepEqual(selvedge, { withPackages: [], args: [], missing: [], command: 'selvedge-server', extras: undefined });
  // ai.gateco/gateco: the extras of --from go into the install.
  const gateco = runnerPlan('pypi', { identifier: 'gateco', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'gateco[mcp]' }, { type: 'positional', value: 'gateco-mcp' }] });
  assert.equal(gateco.command, 'gateco-mcp');
  assert.equal(gateco.extras, 'mcp');
  // --with and --python are for the install; what follows the program is the program's.
  const more = runnerPlan('pypi', { identifier: 'xbrlkit', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--python', value: '3.13' }, { type: 'named', name: '--with', value: 'xbrlkit[mcp]' }, { type: 'positional', value: 'xbrlkit' }, { type: 'positional', value: 'serve' }, { type: 'named', name: '--stdio' }] });
  assert.deepEqual({ ...more }, { withPackages: [], args: ['serve', '--stdio'], missing: [], python: '3.13', extras: 'mcp' });
  assert.deepEqual(runnerPlan('pypi', { identifier: 'latent-gate', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--with', value: 'mcp>=1.0,<2' }, { type: 'named', name: '--with', value: 'tiktoken>=0.7.0' }] }).withPackages, ['mcp>=1.0,<2', 'tiktoken>=0.7.0']);
  // python -m module
  const mod = runnerPlan('pypi', { identifier: 'some-server', runtimeHint: 'python', runtimeArguments: [{ type: 'named', name: '-m', value: 'some_server.main' }, { type: 'positional', value: '--stdio' }] });
  assert.equal(mod.module, 'some_server.main');
  assert.deepEqual(mod.args, ['--stdio']);
  // uvx --from 'pkg[mcp]' python -m module, and --with of the entry's own package
  const viaPython = runnerPlan('pypi', { identifier: 'forgejudge', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'forgejudge[mcp]==0.1.0' }, { type: 'positional', value: 'python' }, { type: 'positional', value: '-m' }, { type: 'positional', value: 'forgejudge.mcp.server' }] });
  assert.equal(viaPython.module, 'forgejudge.mcp.server');
  assert.equal(viaPython.command, undefined);
  assert.equal(viaPython.extras, 'mcp');
  const ownExtras = runnerPlan('pypi', { identifier: 'codenib', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--with', value: 'codenib[graph,mcp]==0.2.4' }] });
  assert.equal(ownExtras.extras, 'graph,mcp');
  assert.deepEqual(ownExtras.withPackages, []);
  // pipx run --spec pkg command
  assert.equal(runnerPlan('pypi', { identifier: 'pkg', runtimeHint: 'pipx', runtimeArguments: [{ type: 'positional', value: 'run' }, { type: 'named', name: '--spec', value: 'pkg==1.0' }, { type: 'positional', value: 'pkg-mcp' }] }).command, 'pkg-mcp');
});

test('the runtime arguments of an npm entry are read as the line of npx', () => {
  // -y as a named argument with no value was "requires -y", so the server was never started.
  const yes = runnerPlan('npm', { identifier: '@apogeoapi/mcp', runtimeHint: 'npx', runtimeArguments: [{ type: 'named', name: '-y', isRequired: true }] });
  assert.deepEqual(yes, { withPackages: [], args: [], missing: [] });
  // -y and -p as positional words, the package of the entry, then the program.
  const words = runnerPlan('npm', { identifier: '@lattis-dev/cli', runtimeArguments: [{ type: 'positional', value: '-y' }, { type: 'positional', value: '-p' }, { type: 'positional', value: '@lattis-dev/cli@1.2.0' }, { type: 'positional', value: 'lattis-mcp' }, { type: 'positional', value: '--verbose' }] });
  assert.equal(words.command, 'lattis-mcp');
  assert.deepEqual(words.args, ['--verbose']);
  assert.deepEqual(words.withPackages, []);
  // The package itself as the first word means its own bin; what follows is the program's.
  const self = runnerPlan('npm', { identifier: '@scope/server', runtimeArguments: [{ type: 'flag', name: '--yes' }, { type: 'positional', value: '@scope/server' }, { type: 'positional', value: 'mcp' }] });
  assert.equal(self.command, undefined);
  assert.deepEqual(self.args, ['mcp']);
  // -p with another package: installed next to it.
  assert.deepEqual(runnerPlan('npm', { identifier: 'tool', runtimeArguments: [{ type: 'named', name: '--package', value: 'helper@2' }, { type: 'positional', value: 'tool' }] }).withPackages, ['helper@2']);
  // A required positional value that the entry does not give still stops the probe.
  assert.deepEqual(runnerPlan('npm', { identifier: 'x', runtimeArguments: [{ type: 'positional', valueHint: 'project_dir', isRequired: true }] }).missing, ['project_dir']);
  // bunx with "x": a word of bun, then the package.
  assert.deepEqual(runnerPlan('npm', { identifier: 'askell-mcp', runtimeHint: 'bunx', runtimeArguments: [{ type: 'flag', name: '--no-env-file' }, { type: 'positional', value: 'x' }, { type: 'positional', value: 'askell-mcp' }] }), { withPackages: [], args: [], missing: [], extras: undefined });
  // No runtime arguments: nothing to do.
  assert.deepEqual(runnerPlan('npm', { identifier: 'x' }), { withPackages: [], args: [], missing: [] });
});

test('a check of a config value that names a variable wants setup, not a fix', () => {
  // io.github.rumata-estor/modx3-mcp 1.2.8 (issue 17): the board said "crashed on start".
  assert.equal(failed('Error: MODX_MCP_SITE_URL must be a valid absolute https:// URL.\n    at file:///work/bundle/client/index.js:12:9'), 'needs_env');
  assert.equal(failed('Error: BASE_URL is not a valid URL'), 'needs_env');
  // A module that is not there is still a broken package.
  assert.equal(failed("Error: Cannot find module '/work/bundle/API_URL.js'"), 'crashed');
});

test('a placeholder that a bundle manifest got for a value of the user can get a typed value', () => {
  // The MODX bundle: both variables come from user_config, with no default, so the first start has plain placeholders.
  const listed = { environmentVariables: [{ name: 'MODX_MCP_SITE_URL', isRequired: true, format: 'string' }, { name: 'MODX_MCP_TOKEN', isRequired: true, isSecret: true, format: 'string' }] };
  const bundleEnv = { MODX_MCP_SITE_URL: 'mcpcost-placeholder', MODX_MCP_TOKEN: 'mcpcost-placeholder', NODE_ENV: 'production' };
  const env = { ...placeholderEnv(listed), ...bundleEnv };
  const keep = Object.fromEntries(Object.entries(bundleEnv).filter(([, v]) => !v.includes('mcpcost-placeholder')));
  assert.deepEqual(keep, { NODE_ENV: 'production' });
  assert.deepEqual(fallbackEnvs(listed, env, keep), [{ MODX_MCP_SITE_URL: 'https://mcpcost-placeholder.invalid', MODX_MCP_TOKEN: 'mcpcost-placeholder-secret', NODE_ENV: 'production' }]);
});


test('uvx --from with the program as the first package argument: the program is a candidate, not an argument for certain', () => {
  // io.github.hermes-labs-ai/fidelis-memory 0.2.0 (issue 18): the probe started "fidelis fidelis mcp serve".
  const fidelis = { identifier: 'fidelis-memory', version: '0.2.0', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named' as const, name: '--from', value: 'fidelis-memory' }], packageArguments: [{ type: 'positional' as const, value: 'fidelis' }, { type: 'positional' as const, value: 'mcp' }, { type: 'positional' as const, value: 'serve' }] };
  const plan = runnerPlan('pypi', fidelis);
  assert.equal(plan.candidate, 'fidelis');
  assert.equal(plan.command, undefined);
  assert.deepEqual(plan.args, []);
  // The runtime arguments name the program: no candidate, the package arguments are arguments.
  assert.equal(runnerPlan('pypi', { identifier: 'selvedge', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'selvedge' }, { type: 'positional', value: 'selvedge-server' }], packageArguments: [{ type: 'positional', value: 'serve' }] }).candidate, undefined);
  // No --from: the package is the program, and its first argument is an argument.
  assert.equal(runnerPlan('pypi', { identifier: 'tool', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--python', value: '3.12' }], packageArguments: [{ type: 'positional', value: 'serve' }] }).candidate, undefined);
  assert.equal(runnerPlan('pypi', { identifier: 'tool', runtimeHint: 'uvx', packageArguments: [{ type: 'positional', value: 'serve' }] }).candidate, undefined);
  // An option or a value of the user is not a program.
  assert.equal(runnerPlan('pypi', { identifier: 'tool', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'tool' }], packageArguments: [{ type: 'named', name: '--port', value: '8080' }] }).candidate, undefined);
  assert.equal(runnerPlan('pypi', { identifier: 'tool', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'tool' }], packageArguments: [{ type: 'positional', valueHint: 'db_file', isRequired: true }] }).candidate, undefined);
  // npx -p <package> <program>: the same for npm.
  assert.equal(runnerPlan('npm', { identifier: '@acme/tools', runtimeHint: 'npx', runtimeArguments: [{ type: 'named', name: '-p', value: '@acme/tools' }], packageArguments: [{ type: 'positional', value: 'acme-mcp' }] }).candidate, 'acme-mcp');
});

test('the command line for a user has the runner\'s arguments, the version and the program\'s arguments', () => {
  const fidelis = { identifier: 'fidelis-memory', version: '0.2.0', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named' as const, name: '--from', value: 'fidelis-memory' }], packageArguments: [{ type: 'positional' as const, value: 'fidelis' }, { type: 'positional' as const, value: 'mcp' }, { type: 'positional' as const, value: 'serve' }] };
  assert.equal(runLine('pypi', fidelis), 'uvx --from fidelis-memory==0.2.0 fidelis mcp serve');
  // The plain line is enough: the page builds it from the package and its version.
  assert.equal(runLine('pypi', { identifier: 'plain-mcp', version: '1.0.0', runtimeHint: 'uvx' }), undefined);
  assert.equal(runLine('npm', { identifier: 'plain-mcp', version: '1.0.0' }), undefined);
  // The program is in the runtime arguments (issue 16).
  assert.equal(runLine('pypi', { identifier: 'selvedge', version: '0.4.1', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'selvedge' }, { type: 'positional', value: 'selvedge-server' }] }), 'uvx --from selvedge==0.4.1 selvedge-server');
  // Extras and a version of the publisher stay as they are; a word with a shell character is in quotes.
  assert.equal(runLine('pypi', { identifier: 'gateco', version: '2.0.0', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--from', value: 'gateco[mcp]' }, { type: 'positional', value: 'gateco-mcp' }] }), "uvx --from 'gateco[mcp]' gateco-mcp");
  assert.equal(runLine('pypi', { identifier: 'latent-gate', version: '0.3.0', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '--with', value: 'mcp>=1.0,<2' }] }), "uvx --with 'mcp>=1.0,<2' latent-gate@0.3.0");
  // Only package arguments: the package, then its arguments; a value of the user is <its name>.
  assert.equal(runLine('npm', { identifier: '@acme/sqlite-mcp', version: '1.2.0', packageArguments: [{ type: 'named', name: '--db', valueHint: 'db_file', isRequired: true }, { type: 'flag', name: '--read-only' }, { type: 'named', name: '--log', description: 'optional' }] }), "npx -y @acme/sqlite-mcp@1.2.0 --db '<db_file>' --read-only");
  // A required option with no value and no hint is shown alone: many such options are flags.
  assert.equal(runLine('npm', { identifier: 'minerva-mcp', version: '0.4.2', packageArguments: [{ type: 'named', name: '--stdio', isRequired: true }] }), 'npx -y minerva-mcp@0.4.2 --stdio');
  // A runner that starts a file or a module (node, bun, python): no line, the page shows the plain one.
  assert.equal(runLine('npm', { identifier: '@cy/anime-mcp-server', version: '0.2.0', runtimeHint: 'bun', runtimeArguments: [{ type: 'positional', value: 'run' }, { type: 'positional', value: 'start:stdio' }] }), undefined);
  // --package=<name> in one word names the package too.
  assert.equal(runLine('npm', { identifier: 'gridstamp', version: '1.2.0', runtimeHint: 'npx', runtimeArguments: [{ type: 'named', name: '-y' }, { type: 'positional', value: '--package=gridstamp' }, { type: 'positional', value: 'gridstamp-mcp' }] }), 'npx -y --package=gridstamp@1.2.0 gridstamp-mcp');
  // A word before the package, and no option that names the package: a program or an argument, the entry does not say.
  assert.equal(runLine('npm', { identifier: 'gibil', version: '0.5.1', runtimeHint: 'npx', runtimeArguments: [{ type: 'positional', value: 'mcp' }] }), undefined);
  // npx with its own flags, and -p with the program in the package arguments.
  assert.equal(runLine('npm', { identifier: '@acme/tools', version: '3.0.0', runtimeHint: 'npx', runtimeArguments: [{ type: 'named', name: '-y' }, { type: 'named', name: '-p', value: '@acme/tools' }], packageArguments: [{ type: 'positional', value: 'acme-mcp' }] }), 'npx -y -p @acme/tools@3.0.0 acme-mcp');
  // uvx -p is a Python version, not a package.
  assert.equal(runLine('pypi', { identifier: 'tool', version: '1.0.0', runtimeHint: 'uvx', runtimeArguments: [{ type: 'named', name: '-p', value: '3.12' }] }), 'uvx -p 3.12 tool@1.0.0');
  assert.equal(runLine('pypi', { identifier: 'contextburn', version: '0.2.1', runtimeHint: 'uvx', packageArguments: [{ type: 'positional', value: 'mcp' }] }), 'uvx contextburn@0.2.1 mcp');
});

test('a bundle that stops for a directory of the user needs setup, and did not crash (issue 19)', () => {
  // The manifest of novaspace-connector 1.38.0-rc.3 and what its process printed in the run of 2026-12-22.
  const userConfig = { profile_directory: { type: 'directory', title: 'NovaSpace gateway profile', description: 'Select the existing private, paired profile directory on this Linux system.', required: true } };
  const config = { command: 'node', args: ['${__dirname}/connector.cjs', '${user_config.profile_directory}'] };
  const printed = `${closed}\nSTOPP: Lokales Gateway-Profil, Cloud-Adresse und bestätigte Leserechte prüfen.`;
  assert.equal(classify({ status: 'error', error: printed }).status, 'crashed');
  const paths = bundlePaths(userConfig, config);
  assert.deepEqual(paths, [{ key: 'profile_directory', title: 'NovaSpace gateway profile', where: 'args' }]);
  const out = bundleNeedsPath('crashed', printed, paths);
  assert.equal(out.status, 'needs_args');
  assert.match(out.text, /"NovaSpace gateway profile" \(user_config\.profile_directory\)/);
  assert.match(out.text, /STOPP: Lokales Gateway-Profil/);
  // A path in the environment: the same, as needs_env.
  const inEnv = bundlePaths({ db: { type: 'file', required: true } }, { env: { DB_PATH: '${user_config.db}' } });
  assert.deepEqual(inEnv, [{ key: 'db', title: 'db', where: 'env' }]);
  assert.equal(bundleNeedsPath('crashed', printed, inEnv).status, 'needs_env');
  // required is true when the manifest does not say.
  assert.equal(bundlePaths({ d: { type: 'directory' } }, { args: ['${user_config.d}'] }).length, 1);
});

test('a bundle keeps its result when no path of the user is the cause', () => {
  const args = { args: ['${user_config.v}'] };
  // A text or a key gets a placeholder; a value with a default has one; an optional one is not needed; an unused one changes nothing.
  assert.deepEqual(bundlePaths({ v: { type: 'string', required: true } }, args), []);
  assert.deepEqual(bundlePaths({ v: { type: 'directory', required: true, default: '/data' } }, args), []);
  assert.deepEqual(bundlePaths({ v: { type: 'directory', required: false } }, args), []);
  assert.deepEqual(bundlePaths({ other: { type: 'directory', required: true } }, args), []);
  assert.deepEqual(bundlePaths(undefined, args), []);
  // A server that lists its tools with the placeholder is ok, and each other result stays.
  const paths = bundlePaths({ v: { type: 'directory' } }, args);
  for (const status of ['ok', 'needs_env', 'timeout', 'install_failed'] as const) assert.deepEqual(bundleNeedsPath(status, 'x', paths), { status, text: 'x' });
  assert.deepEqual(bundleNeedsPath('crashed', 'x', []), { status: 'crashed', text: 'x' });
});
