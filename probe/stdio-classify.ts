/**
 * What a failed start of a package server means, from the error text of the stdio client (the transport's message,
 * then stderrSummary: the exception line, the first error of Node, the last lines). The exception line decides: a
 * module that is not there or a syntax error is a broken package (crashed); a key, a token or a variable that is not
 * set is a package that wants setup (needs_env), even when Python prints it as a traceback. No side effects, so the
 * tests can import it; probe/stdio-run.ts uses it for npm, PyPI, OCI and MCPB alike.
 */
import type { ProbeResult, RegistryPackage } from '../packages/mcpcost/src/index.js';

/** A variable of a registry entry, with the keys of the registry's schema that the package's own type leaves out. */
export type EnvVar = NonNullable<RegistryPackage['environmentVariables']>[number] & { value?: string; choices?: string[]; format?: string; placeholder?: string };
export type Listed = { environmentVariables?: EnvVar[] };

const PLAIN = 'mcpcost-placeholder';
/** A value the entry fixes for every user, such as TRANSPORT=stdio. One with a {variable} in it is not a value yet. */
const fixedValue = (v: EnvVar): string | undefined => (v.value != null && !String(v.value).includes('{') ? String(v.value) : undefined);

/**
 * The environment of the first start: the value the entry fixes, else its default, else a placeholder, for every
 * variable the entry lists. Most servers read a variable only when a tool runs, so they start and list their tools.
 */
export function placeholderEnv(pkg: Listed): Record<string, string> {
  const env: Record<string, string> = {};
  for (const v of pkg.environmentVariables ?? []) env[v.name] = fixedValue(v) ?? v.default ?? (v.isSecret ? `${PLAIN}-secret` : PLAIN);
  return env;
}

/**
 * The listed variables that the entry does not require and gives no value or default for. A client leaves them
 * unset. A placeholder in one of them can stop a server that checks the value at start: a URL, a number, a JSON text
 * or one of a set of names. The maintainer of io.github.alexar76/histor reported it on 2026-11-26: with
 * HISTOR_MCP_REMOTE set to the placeholder the launcher printed its usage and the board said "needs args".
 */
export function optionalEnvNames(pkg: Listed): string[] {
  return (pkg.environmentVariables ?? []).filter((v) => !v.isRequired && v.default == null && fixedValue(v) == null).map((v) => v.name);
}

/** An environment without the named variables. */
export function withoutNames(env: Record<string, string>, names: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !names.includes(name)));
}

const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`)>,\]]+/i;
/** "default https://api.example.com", "Defaults to 993", "Default: true". */
const NAMED_DEFAULT = /\bdefaults?(?:\s+(?:is|to|value(?:\s+is)?))?\s*[:=]?\s*["'`]?([^\s"'`),;]+)/i;
const URL_NAME = /(URL|URI|ENDPOINT|API_BASE|ORIGIN)$/i;
const PATH_NAME = /_(PATH|DIR|FILE|ROOT|HOME|FOLDER|DIRECTORY)$/i;
const NUMBER = /^-?\d+(\.\d+)?$/;
const BOOLEAN = /^(true|false)$/i;
const trimmed = (text: string) => text.replace(/[.,;:]+$/, '');
/** A URL that a parser takes, with no <host> or {tenant} left in it. */
const usableUrl = (text: string | undefined): string | undefined => (text && !/[<>{}]/.test(text) && URL.canParse(text) ? text : undefined);

/**
 * A value of the kind a variable expects, for a server that checks its variables at start and stops on plain text.
 * In order: the value the entry fixes, its default, its first choice, the publisher's own example (the registry's
 * "placeholder" key), then what the format, the description and the name say: a number, true or false, a default
 * that the description names, a URL, a path. The last resort is the plain placeholder. The container has no network
 * at start, so a URL here is never called.
 */
export function typedValue(v: EnvVar): string {
  const fixed = fixedValue(v) ?? v.default ?? v.choices?.[0];
  if (fixed != null) return String(fixed);
  if (v.placeholder && !/\s/.test(v.placeholder)) return v.placeholder;
  const text = v.description ?? '';
  const named = trimmed(NAMED_DEFAULT.exec(text)?.[1] ?? '');
  if (v.format === 'number') return NUMBER.test(named) ? named : '1';
  if (v.format === 'boolean') return BOOLEAN.test(named) ? named.toLowerCase() : 'false';
  if (NUMBER.test(named) || BOOLEAN.test(named)) return named;
  const namedUrl = usableUrl(named);
  if (namedUrl) return namedUrl;
  if (URL_NAME.test(v.name)) return usableUrl(trimmed(URL_IN_TEXT.exec(text)?.[0] ?? '')) ?? `https://${PLAIN}.invalid`;
  if (v.format === 'filepath' || PATH_NAME.test(v.name)) return `/tmp/${PLAIN}`;
  return v.isSecret ? `${PLAIN}-secret` : PLAIN;
}

/**
 * The environments for the starts after a failed first one, in order, each tried until one lists the tools:
 * 1. without the optional variables, as a client that sets only what the entry requires,
 * 2. the same, with a typed value in each variable that stays (typedValue).
 * env is the environment of the first start with what the server asked for by name; keep holds values that no start
 * changes (the manifest of an MCPB bundle). An environment that was tried already is left out.
 */
export function fallbackEnvs(pkg: Listed, env: Record<string, string>, keep: Record<string, string> = {}): Array<Record<string, string>> {
  const optional = optionalEnvNames(pkg).filter((n) => !(n in keep));
  const lean = withoutNames(env, optional);
  const typed = { ...lean };
  for (const v of pkg.environmentVariables ?? []) if (v.name in lean && !(v.name in keep)) typed[v.name] = typedValue(v);
  const key = (e: Record<string, string>) => JSON.stringify(Object.entries(e).sort(([a], [b]) => a.localeCompare(b)));
  const seen = new Set([key(env)]);
  return [lean, typed].filter((e) => !seen.has(key(e)) && seen.add(key(e)));
}

/**
 * What the runtime arguments of an npm or PyPI entry mean. They are the arguments of the runner (npx, uvx, pipx,
 * python), not of the server: `uvx --from selvedge selvedge-server` installs the package selvedge and starts its
 * console script selvedge-server. The probe installs the package itself and starts the program, so it reads the
 * runner's line for the three things that it needs: which program to start, what else to install, and the arguments
 * that follow the program. Before 2026-12-08 the probe gave all runtime arguments to the program: Selvedge then
 * answered "No such option '--from'" and the board said "needs args" (issue 16, reported by its maintainer). About 500
 * entries had runtime arguments for npx or uvx at that time.
 */
export interface RunnerPlan {
  /** The console script or bin that the runner's line names, when it is not the package itself. */
  command?: string;
  /** `python -m <module>`, when the entry starts the server that way. */
  module?: string;
  /** The extras of the package from --from, "mcp" for gateco[mcp]. The server can need them to start. */
  extras?: string;
  /** More packages to install: uvx --with, or npx -p with a package that is not the entry's own. */
  withPackages: string[];
  /** The Python version the entry asks for. */
  python?: string;
  /**
   * The first package argument, when the runner's line names the package with --from (uvx) or -p (npx) and no program.
   * The runner then takes the next word as the program, and that word is with the package arguments:
   * uvx --from fidelis-memory, then "fidelis mcp serve" (issue 18, reported by its publisher). The probe takes it as
   * the program only when the package installs a program of that name; otherwise it stays an argument.
   */
  candidate?: string;
  /** The arguments of the program: what follows the program in the runner's line. */
  args: string[];
  /** Required runtime arguments that have no value. */
  missing: string[];
}

/** Options of npx, uvx, pipx and python that take a value. Any other option is a flag. */
const WITH_VALUE = new Set(['--from', '--spec', '--with', '--with-editable', '--with-requirements', '--python', '--package', '-p', '--index', '--index-url', '--extra-index-url', '--default-index', '--prerelease', '--cache-dir', '--registry', '-c', '--call', '-m']);
/** A package name without its version and extras, in the form that npm and PyPI compare by. */
const baseName = (spec: string) => (spec.startsWith('@') ? '@' + spec.slice(1).split(/[@=<>~!\[ ]/)[0] : spec.split(/[@=<>~!\[ ]/)[0]).toLowerCase().replace(/[_.]/g, '-');

/**
 * The runtime arguments as the words of the runner's line. A named argument with no value is a flag of the runner
 * (-y); a positional one with no value is a value that the user must give.
 */
function runnerWords(pkg: Pick<RegistryPackage, 'runtimeArguments'>): { words: string[]; missing: string[] } {
  const words: string[] = [];
  const missing: string[] = [];
  for (const a of pkg.runtimeArguments ?? []) {
    const value = a.value ?? a.default;
    if (a.type === 'positional') {
      if (value != null) words.push(String(value));
      else if (a.isRequired) missing.push(a.valueHint ?? a.name ?? 'positional');
      continue;
    }
    if (a.name) words.push(a.name);
    if (a.type === 'named' && value != null) words.push(String(value));
  }
  return { words, missing };
}

/** The options with which a runner's line names the package to install: the next word that is no option is then the program. */
const NAMES_PACKAGE = new Set(['--from', '--spec', '--package', '-p']);

export function runnerPlan(kind: 'npm' | 'pypi', pkg: Pick<RegistryPackage, 'identifier' | 'runtimeHint' | 'runtimeArguments' | 'packageArguments'>): RunnerPlan {
  const { words, missing } = runnerWords(pkg);
  const plan: RunnerPlan = { withPackages: [], args: [], missing };
  const own = baseName(pkg.identifier);
  /** The line names the package with --from or -p. */
  let named = false;
  let i = 0;
  // pipx run <command>: "run" is a word of pipx.
  if (pkg.runtimeHint === 'pipx' && words[0] === 'run') i = 1;
  let program = false;
  for (; i < words.length; i++) {
    const w = words[i];
    if (program) { plan.args.push(w); continue; }
    if (w === '--') { program = true; continue; }
    if (w.startsWith('-')) {
      const [name, inline] = w.includes('=') ? [w.slice(0, w.indexOf('=')), w.slice(w.indexOf('=') + 1)] : [w, undefined];
      if (!WITH_VALUE.has(name)) continue;
      const value = inline ?? words[++i];
      if (value == null) continue;
      // -p is a package for npx and a Python version for uvx.
      if (name === '--python' || (name === '-p' && kind === 'pypi')) plan.python = value;
      else if (name === '-m') { plan.module = value; program = true; }
      else if (NAMES_PACKAGE.has(name)) {
        named = true;
        if (baseName(value) === own) plan.extras ??= /\[([^\]]+)\]/.exec(value)?.[1];
        else plan.withPackages.push(value);
      } else if (name === '--with') {
        // uvx --with 'pkg[mcp]' with the entry's own package: its extras, not one more package.
        if (baseName(value) === own) plan.extras ??= /\[([^\]]+)\]/.exec(value)?.[1];
        else plan.withPackages.push(value);
      }
      continue;
    }
    // bun x <package>: "x" is a word of bun.
    if (kind === 'npm' && w === 'x' && /^bunx?$/.test(pkg.runtimeHint ?? '')) continue;
    // uvx --from pkg python -m module: the module, in the Python that has the package.
    if (kind === 'pypi' && /^python3?$/.test(w) && words[i + 1] === '-m' && words[i + 2]) {
      plan.module = words[i + 2];
      i += 2;
      program = true;
      continue;
    }
    // The first word that is not an option is the package or the program. The package itself means its own program.
    if (baseName(w) !== own) plan.command = w;
    else plan.extras ??= /\[([^\]]+)\]/.exec(w)?.[1];
    program = true;
  }
  // uvx --from <package> and no program in the runtime arguments: the program is the first package argument.
  if (named && !program) {
    const first = pkg.packageArguments?.[0];
    const value = first?.type === 'positional' ? (first.value ?? first.default) : undefined;
    if (value != null && /^[\w.@/-]+$/.test(String(value)) && !String(value).startsWith('-')) plan.candidate = String(value);
  }
  return plan;
}

/** A word of a command line for a shell: in single quotes when it has a character that the shell reads. */
const shellWord = (w: string) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`);

/**
 * The command line with which a user starts the package, when the plain one (npx -y <package>, uvx <package>) is not
 * enough: the entry has arguments for the runner or for the program. The page of the server shows it under "Run it".
 * Before issue 18 the page built the line from the package and its version alone, so for uvx --from fidelis-memory
 * with "fidelis mcp serve" it gave a command that asks for an executable name.
 *
 * The package gets its version, in the runner's line where the line names it and after the runner's words where it
 * does not. An argument that the user must give is <its name>. Undefined when the entry has no such arguments.
 */
export function runLine(kind: 'npm' | 'pypi', pkg: Pick<RegistryPackage, 'identifier' | 'version' | 'runtimeHint' | 'runtimeArguments' | 'packageArguments'>): string | undefined {
  const { words } = runnerWords(pkg);
  const program: string[] = [];
  for (const a of pkg.packageArguments ?? []) {
    const value = a.value ?? a.default;
    if (a.type === 'flag') { if (a.name) program.push(a.name); continue; }
    if (a.type === 'named') {
      if (!a.name || (value == null && !a.isRequired)) continue;
      // A required option with no value: its hint when the entry has one, else the option alone (many are flags).
      program.push(a.name, ...(value != null ? [String(value)] : a.valueHint ? [`<${a.valueHint}>`] : []));
      continue;
    }
    if (value != null) program.push(String(value));
    else if (a.isRequired) program.push(`<${a.valueHint ?? a.name ?? 'value'}>`);
  }
  if (!words.length && !program.length) return undefined;
  const own = baseName(pkg.identifier);
  /** The word is the entry's own package with no version and no extras: only then does it get the version. */
  const bare = (w: string) => w.toLowerCase().replace(/[_.]/g, '-') === own;
  // uvx <package>@<version> for the program, and <package>==<version> after --from, as uv reads them.
  const asProgram = pkg.version ? `${pkg.identifier}@${pkg.version}` : pkg.identifier;
  const asSource = pkg.version ? `${pkg.identifier}${kind === 'npm' ? '@' : '=='}${pkg.version}` : pkg.identifier;
  const runner = pkg.runtimeHint ?? (kind === 'npm' ? 'npx' : 'uvx');
  // Only the runners whose line this reads with confidence. node, bun, python and uv start a file or a module that
  // the entry does not have as a package, and their lines came out wrong on real entries.
  if (!['npx', 'uvx', 'bunx'].includes(runner)) return undefined;
  const line: string[] = [runner];
  /** The line names the package, and a word of it is a program that is not the package. */
  let has = false;
  let other = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith('-')) {
      const eq = w.indexOf('=');
      const name = eq > 0 ? w.slice(0, eq) : w;
      // -p is a package for npx and a Python version for uvx.
      const isPackage = NAMES_PACKAGE.has(name) && !(name === '-p' && kind === 'pypi');
      const source = (value: string) => {
        if (isPackage && baseName(value) === own) has = true;
        return isPackage && bare(value) ? asSource : value;
      };
      if (eq > 0) line.push(`${name}=${source(w.slice(eq + 1))}`);
      else {
        line.push(w);
        if (WITH_VALUE.has(name) && words[i + 1] != null) line.push(source(words[++i]));
      }
      continue;
    }
    if (baseName(w) === own) has = true;
    else if (!has && !/^(x|run|python3?)$/.test(w)) other = true;
    line.push(bare(w) ? asProgram : w);
  }
  // A program before the package, with no --from or -p that names the package (npx mcp <package>): the entry does not
  // say if that word is a program or an argument. The page then shows the plain line, as before.
  if (!has && other) return undefined;
  // npx asks before an install; -y answers for a line that a person copies.
  if (runner === 'npx' && !line.includes('-y') && !line.includes('--yes')) line.splice(1, 0, '-y');
  if (!has) line.push(asProgram);
  return [...line, ...program].map(shellWord).join(' ');
}

export type StdioStatus = ProbeResult['status'] | 'install_failed' | 'no_bin' | 'needs_env' | 'needs_args' | 'needs_network' | 'needs_old_sdk' | 'crashed';

/**
 * mcp 2.0 (PyPI, 2026-07-28) renamed FastMCP to MCPServer: an import of mcp.server.fastmcp fails with a message that
 * says to move to MCPServer or to pin mcp<2. A package that asks for mcp with no upper bound gets 2.x from a plain
 * install, the same as anyone who runs it with uvx.
 */
/** What an MCPB manifest says about one value that the user gives (user_config). */
export interface BundleValue {
  default?: unknown;
  type?: string;
  title?: string;
  description?: string;
  sensitive?: boolean;
  required?: boolean;
}

/**
 * The files and directories of the user that an MCPB bundle cannot start without: each value of user_config that is
 * required, has no default, has the type "directory" or "file", and is in the arguments or the environment of the
 * start command. The probe has no such path. A text or a key can get a placeholder and most servers start with one;
 * a path must be there, with the content that the server reads at start.
 *
 * Issue 19 (2026-12-21, from the publisher): novaspace-connector takes the directory of a paired profile as its one
 * argument and stops when the profile is not there. The board said "crashed on start" for a server that does what
 * its manifest says.
 */
export function bundlePaths(userConfig: Record<string, BundleValue> | undefined, config: { args?: string[]; env?: Record<string, string> } | undefined): Array<{ key: string; title: string; where: 'args' | 'env' }> {
  const out: Array<{ key: string; title: string; where: 'args' | 'env' }> = [];
  const uses = (texts: string[], key: string) => texts.some((t) => String(t).includes(`\${user_config.${key}}`));
  for (const [key, u] of Object.entries(userConfig ?? {})) {
    if (!u || u.required === false || u.default != null || (u.type !== 'directory' && u.type !== 'file')) continue;
    const where = uses(config?.args ?? [], key) ? 'args' : uses(Object.values(config?.env ?? {}), key) ? 'env' : undefined;
    if (where) out.push({ key, title: (u.title ?? key).replace(/\s+/g, ' ').trim().slice(0, 80), where });
  }
  return out;
}

/**
 * The result of a bundle that stopped at start and that needs a path of the user (bundlePaths): it needs setup, and it
 * did not crash. The status is needs_args when the path is an argument, else needs_env. The error names the value and
 * keeps what the process printed. Any other result stays as it is.
 */
export function bundleNeedsPath(status: StdioStatus, text: string, paths: ReturnType<typeof bundlePaths>): { status: StdioStatus; text: string } {
  if (status !== 'crashed' || !paths.length) return { status, text };
  const names = paths.map((p) => `"${p.title}" (user_config.${p.key})`).join(', ');
  return {
    status: paths.some((p) => p.where === 'args') ? 'needs_args' : 'needs_env',
    text: `requires a file or directory of the user that the probe does not have: ${names}. The process printed: ${text}`
  };
}

export const FASTMCP_MOVED = /No module named '?mcp\.server\.fastmcp'?/;

/** The pin to install a crashed package with once more: mcp<2 for a PyPI package that stopped at the import of FastMCP. */
export function sdkPin(kind: string, status: StdioStatus, text: string): string | undefined {
  return kind === 'pypi' && status === 'crashed' && FASTMCP_MOVED.test(text) ? 'mcp<2' : undefined;
}

/** The line that names the exception: Python's last traceback line, or Node's first error line. */
const KEY_LINE = /^(?:Uncaught )?(?:[A-Za-z_][\w.]*(?:Error|Exception|Exit)\b|(?:[A-Z]\w*)?Error(?: \[[A-Z0-9_]+\])?:)/;
/** The server reached for the network on start. With the network off that is not a defect; a bridge to a remote server is one. */
const NETWORK = /mcp-remote|ENOTFOUND|EAI_AGAIN|getaddrinfo|ECONNREFUSED|fetch failed|ConnectError|ConnectionError|ConnectTimeout|Name or service not known|Temporary failure in name resolution|Network is unreachable|StreamableHTTPClientTransport|SSEClientTransport|urlopen error/i;
/** The package itself is broken: a module, a file of its own or a name that is not there, or a syntax error. */
const BROKEN = /ModuleNotFoundError|ImportError|No module named|Cannot find module|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED|ERR_REQUIRE_ESM|SyntaxError|is not a function|is not defined|is not a constructor/;
/** The server wants a value from the user: a key, a token, a variable, a config file. */
const SETUP = /api[_ -]?key|\btokens?\b|credential|\bsecrets?\b|password|unauthori[sz]ed|environment variable|env var|must be set|must be provided|must be a valid|\bnot set\b|is required|are required|missing required|not configured|please set|placeholder|invalid (?:url|key|token)|not a valid (?:url|uri)|\.env\b/i;
/** A name such as OPENAI_API_KEY in a KeyError or a message, or "set X_Y" for any variable name. */
const SETUP_NAME = /KeyError: ['"]?[A-Z][A-Z0-9_]{2,}['"]?|\b[A-Z][A-Z0-9_]*_(?:KEY|TOKEN|SECRET|URL|URI|HOST|ID|PASSWORD|USER|ENDPOINT|DSN|PATH|DIR)\b|\b[Ss]et (?:the )?[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/;
/** The server printed its usage: it wants arguments the entry does not list. */
const USAGE = /^usage:|\busage:|unknown command|missing argument|expected a command|too few arguments|unrecognized arguments/im;
/** A binary for another system, or a command that is not in the image. */
const FOREIGN = /ENOEXEC|exec format error|cannot execute binary file|executable file not found in \$PATH/i;

export function classify(result: Pick<ProbeResult, 'status' | 'error'>): { status: StdioStatus; text: string } {
  const text = `${result.error ?? ''}`;
  if (result.status === 'ok') return { status: 'ok', text };
  // The server answered initialize, with a protocol version this client does not take or a refusal of the one it asked for.
  if (result.status === 'newer_protocol' || result.status === 'unsupported_version') return { status: result.status, text };
  const key = text.split('\n').map((l) => l.trim()).find((l) => KEY_LINE.test(l)) ?? '';
  let status: StdioStatus = result.status;
  if (FOREIGN.test(text)) status = 'no_bin';
  else if (NETWORK.test(text) && !BROKEN.test(key)) status = 'needs_network';
  else if (USAGE.test(text)) status = 'needs_args';
  else if (key && BROKEN.test(key)) status = 'crashed';
  else if (SETUP.test(key) || SETUP_NAME.test(key) || SETUP.test(text)) status = 'needs_env';
  else if (BROKEN.test(text) || /Traceback|Connection closed/.test(text)) status = 'crashed';
  return { status, text };
}
