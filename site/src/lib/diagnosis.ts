import type { ServerRecord } from './db';
import { fixFor } from './fixes';

/**
 * Why a client cannot use a server now, and what a person who wants to use it can do.
 *
 * The server page has its own text for each result (pages/s/[...name].astro), written for the publisher: what to
 * change in the registry entry or in the package. This text is for the other side, the person whose client does not
 * connect, and for the assistant that helps that person. The tools lookup_server and check_server of the board's MCP
 * server give it as `diagnosis`. One short cause and one action, so that an assistant can act on it at once.
 */
export interface Diagnosis {
  /** Why the server gives no tool list, in one or two sentences. */
  cause: string;
  /** What the user of the server can do. */
  whatToDo: string;
  /** A page of the board with the code change, for a known start error. */
  fixPage?: string;
}

/** The fields of a board record or of a live probe that the text needs. */
export interface Diagnosed {
  status: string;
  transport?: string | null;
  url?: string | null;
  httpStatus?: number | null;
  error?: string | null;
  authKind?: string | null;
  authDocumentation?: string | null;
  protocolVersion?: string | null;
}

const SITE = 'https://mcpcost.ulehla.dev';

/** The package of a board URL such as pypi:name==1.2.3 or npm:@scope/name@1.2.3, without the version. */
export function packageOf(url: string | null | undefined): { registry: 'npm' | 'pypi'; name: string } | undefined {
  const m = /^(npm|pypi):(.+)$/.exec(url ?? '');
  if (!m) return undefined;
  const name = m[1] === 'pypi' ? m[2].split(/==|@/)[0] : m[2].replace(/(.)@[^@/]*$/, '$1');
  return name ? { registry: m[1] as 'npm' | 'pypi', name } : undefined;
}

/** A Python distribution name as PyPI compares names: lower case, with one hyphen for each run of ".", "_" and "-". */
const pypiName = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-');

/**
 * The extra that a Python package asks for in its start error, such as `pip install "datoon[mcp]"`.
 *
 * A publisher can put the MCP SDK, or the command line of the package, into an optional part of the package (an
 * "extra"). The registry entry names the package with no extra, so `uvx <package>` installs it without that part and
 * the process stops at an import. Many of these packages print the install command that has the extra. On 2026-12-21
 * the board had 39 PyPI packages of this kind, of 948 that stop at start.
 *
 * `own` says if the extra is of the package itself. The error can name another package (`pydantic[email]`,
 * `x402[evm]`): then the requirement is added next to the package, not in place of it.
 */
export function missingExtra(error: string | null | undefined, pkg: string): { requirement: string; own: boolean } | undefined {
  const m = /\b(?:install|add)\s+(?:-U\s+|--upgrade\s+)?["'`]?([A-Za-z0-9][A-Za-z0-9._-]*)\[([A-Za-z0-9][A-Za-z0-9_.,-]*)\]/.exec(error ?? '');
  if (!m) return undefined;
  return { requirement: `${m[1]}[${m[2]}]`, own: pypiName(m[1]) === pypiName(pkg) };
}

/** The probe's text for a bundle that stopped because it needs a file or a directory of the user (probe/stdio-classify.ts, bundleNeedsPath). */
export const needsUserPath = (error: string | null | undefined): boolean => /^requires a file or directory of the user/.test(error ?? '');

const another = 'If you need the job done now, find another server with search_servers.';

export function diagnose(s: Diagnosed): Diagnosis | undefined {
  const pkg = packageOf(s.url);
  const stdio = s.transport === 'stdio';
  const pinned = pkg?.registry === 'pypi' ? `uvx --with "mcp<2" ${pkg.name}` : 'uvx --with "mcp<2" <package>';
  const withMcp1 = `Start the package with mcp below 2 until the publisher has a fix: ${pinned}. In a client config: "command": "uvx", "args": ["--with", "mcp<2", "${pkg?.registry === 'pypi' ? pkg.name : '<package>'}"].`;
  switch (s.status) {
    case 'ok':
      return undefined;
    case 'auth': {
      const guide = s.authDocumentation ? ` The publisher's guide: ${s.authDocumentation}` : '';
      const how =
        s.authKind === 'oauth-dcr'
          ? 'Add the server to your client and sign in when the client opens the browser. The server lets a client register itself, so you need no key.'
          : s.authKind === 'oauth'
            ? 'The server uses OAuth with a client id that the publisher gives. Use a client that the publisher supports, or ask the publisher for access.'
            : s.authKind === 'token'
              ? 'Get a key or token from the publisher and put it in the Authorization header of the server in your client config.'
              : 'The server does not say how a client gets in. Read the documentation of the publisher.';
      return { cause: `The server is up and needs sign-in: it answers HTTP ${s.httpStatus ?? 401} to a request with no credentials.`, whatToDo: `${how}${guide}` };
    }
    case 'payment':
      return { cause: 'The server answers HTTP 402: it wants a payment for each request.', whatToDo: `Use it only with a client that can pay (for example x402). ${another}` };
    case 'needs_url':
      return { cause: 'The URL in the registry has a placeholder that each user fills in, such as a tenant, a project or a host.', whatToDo: 'Put your own value into the URL in your client config. The board cannot call the server without it, so it has no result.' };
    case 'not_found':
      return { cause: `The endpoint answers HTTP ${s.httpStatus ?? 404}: the URL in the registry is not an MCP endpoint now.`, whatToDo: `Look for the current URL in the repository or the documentation of the publisher. The registry entry is out of date. ${another}` };
    case 'protocol_error':
      return { cause: 'The URL answers HTTP 200, but not with a valid MCP initialize result. It is a web page, a REST API, or a server that answers initialize with an error.', whatToDo: 'Make sure that the URL is the MCP endpoint (it often ends with /mcp or /sse) and that the transport in your config is the one the server has.' };
    case 'unsupported_version':
      return { cause: 'The server is up, but it refuses the protocol version that a current client asks for.', whatToDo: 'A client on the current SDK cannot connect until the publisher updates the server. A client that offers an older protocol version can connect.' };
    case 'newer_protocol':
      return { cause: `The server answers with protocol ${s.protocolVersion ?? 'a version'} that the current TypeScript SDK refuses.`, whatToDo: 'Update your client. If it is up to date, it cannot connect until its SDK accepts that version.' };
    case 'dns':
      return { cause: 'The host name does not resolve. The domain has lapsed or its DNS record is gone.', whatToDo: `The server is gone at this address. No setting on your side helps. ${another}` };
    case 'tls':
      return { cause: 'The TLS handshake fails: the certificate is expired or is for another host.', whatToDo: `Only the publisher can fix it. Do not turn off the certificate check. ${another}` };
    case 'timeout':
      return stdio
        ? { cause: 'The package started but did not answer initialize in time.', whatToDo: 'Start it on your machine and look at its output: npx mcpcost starts each server of your config the way your client does.' }
        : { cause: 'The server gave no answer in 15 seconds.', whatToDo: `Call check_server for the state at this minute. A server that is slow can still connect in a client with a longer timeout. ${another}` };
    case 'refused':
      return { cause: 'The connection is refused: nothing listens on that host and port.', whatToDo: `The server is off. Only the publisher can start it. ${another}` };
    case 'server_error':
      return { cause: `The server answers HTTP ${s.httpStatus ?? '5xx'} to initialize: it has a fault of its own.`, whatToDo: `No setting on your side helps. Try again later. ${another}` };
    case 'rate_limited':
      return { cause: 'The server is up and limits the requests of a client (HTTP 429, or a rate limit in its answer).', whatToDo: 'Wait and try again. A server with a low limit can refuse your client too.' };
    case 'install_failed':
      return { cause: 'npx, uvx or docker could not install the package: the name in the registry entry is wrong, the package is not published, or it needs a build step or another operating system.', whatToDo: 'Read errorOutput. Compare the package name with the repository of the publisher, and install it by hand to see the full error.' };
    case 'no_bin':
      return { cause: 'The package installs, but it has no command to run.', whatToDo: 'Look in the repository of the publisher for the start command (for example python -m <module>) and put that command in your client config.' };
    case 'needs_env':
    case 'needs_args':
      if (needsUserPath(s.error))
        return { cause: 'The bundle needs a file or a directory of the user, which its manifest marks as required. The board has no such path, so it has no tool list. The server is not broken.', whatToDo: 'Install the bundle in your client and give it the path that errorOutput names. Read the documentation of the publisher for the setup that makes that file or directory.' };
      return s.status === 'needs_env'
        ? { cause: 'The package stops at start because an environment variable or a credential file is missing.', whatToDo: 'Set the variables that errorOutput and the README of the publisher name, in the "env" block of the server in your client config.' }
        : { cause: 'The package stops at start because it needs command line arguments.', whatToDo: 'Add the arguments that errorOutput and the README of the publisher name to "args" of the server in your client config.' };
    case 'needs_network':
      return { cause: 'The package calls the network at start, and the board starts packages with the network off. It can work on your machine.', whatToDo: 'Start it on your machine: npx mcpcost starts each server of your config the way your client does and shows the result.' };
    case 'needs_old_sdk':
      return {
        cause: 'The package imports FastMCP from mcp.server.fastmcp. mcp 2.0, the Python SDK of 28 July 2026, renamed FastMCP to MCPServer, and a plain install gets mcp 2.x, so the package stops at the import. With mcp below 2 it starts and lists its tools.',
        whatToDo: withMcp1,
        fixPage: `${SITE}/errors/no-module-named-mcp-server-fastmcp`
      };
    case 'crashed': {
      const fix = fixFor(s.error);
      if (fix) return { cause: `${fix.changed} The package was written for mcp 1.x and a plain install gets mcp 2.x.`, whatToDo: withMcp1, fixPage: `${SITE}/errors/${fix.slug}` };
      const extra = pkg?.registry === 'pypi' ? missingExtra(s.error, pkg.name) : undefined;
      if (extra) {
        // uvx --with adds a requirement to the environment of the package. With the package's own name it adds the
        // extra, and the program stays the one that a plain uvx <package> starts. Publishers use this form in the
        // registry (stdio-classify.ts).
        const args = ['--with', extra.requirement, pkg!.name];
        return {
          cause: extra.own
            ? `The package needs its optional part "${extra.requirement}" to run as an MCP server, and the registry entry names the package without it. A plain uvx ${pkg!.name} installs the package without that part, and the process stops at start.`
            : `The package stops at start because ${extra.requirement} is not installed. Its error names that requirement.`,
          whatToDo: `Start it with that requirement: uvx --with "${extra.requirement}" ${pkg!.name}. In a client config: "command": "uvx", "args": ${JSON.stringify(args)}. The board did not start the package this way, so read the output if it still stops.`
        };
      }
      return { cause: 'The process stops at start before it answers initialize.', whatToDo: 'Read errorOutput: it is the first lines that the process printed. Start the package on your machine to see the full output.' };
    }
    case 'unprobed':
      return { cause: s.error ?? 'The board does not run this entry.', whatToDo: 'The board has no result for it. Start it on your machine: npx mcpcost.' };
    default:
      return { cause: 'The handshake did not complete.', whatToDo: 'Call check_server for the state at this minute, and read the error.' };
  }
}

/**
 * The cause, the action and the error text of a board record that is not ok; nothing for one that is. The MCP tools
 * and the JSON of a server (/api/s/<name>.json) give the same two fields.
 */
export function failureOf(s: Pick<ServerRecord, 'status' | 'transport' | 'url' | 'http_status' | 'error' | 'auth_kind' | 'auth_documentation' | 'protocol_version'>): { diagnosis?: Diagnosis; errorOutput?: string } {
  const diagnosis = diagnose({ status: s.status, transport: s.transport, url: s.url, httpStatus: s.http_status, error: s.error, authKind: s.auth_kind, authDocumentation: s.auth_documentation, protocolVersion: s.protocol_version });
  if (!diagnosis) return {};
  return { diagnosis, ...(s.error ? { errorOutput: s.error.slice(0, 600) } : {}) };
}
