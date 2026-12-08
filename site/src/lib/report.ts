/**
 * The link with which a publisher tells the board that a result is wrong: a new issue in the repository, with the
 * server and what the board shows already written. The three publishers who wrote in November and December 2026 each
 * had to find the repository and write these lines by hand, and each report was right.
 */
const ISSUES = 'https://github.com/ondraulehla/mcpcost/issues/new';

export interface Reported {
  name: string;
  /** The status in words, as the page shows it. */
  statusLabel: string;
  /** The day of the probe, YYYY-MM-DD. */
  probed: string;
  /** The page of the server on the board. */
  page: string;
}

/** A new issue for one server, or with no server: the form of the issue with empty lines to fill in. */
export function reportUrl(server?: Reported): string {
  const title = server ? `Wrong result for ${server.name}` : 'Wrong result for <registry name>';
  const body = [
    `Server: ${server ? server.name : '<registry name, for example io.github.owner/name>'}`,
    ...(server ? [`Page: ${server.page}`, `The board shows: ${server.statusLabel}, probe of ${server.probed}`] : []),
    '',
    'What is wrong:',
    '',
    '',
    'How a client starts or reaches the server (the command, the arguments, the environment variables it needs to start):',
    '',
    ''
  ].join('\n');
  return `${ISSUES}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
