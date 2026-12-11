-- run_line: the command line that starts an npm or PyPI package for a user, when the registry entry has arguments for
-- the runner or for the program (uvx --from fidelis-memory==0.2.0 fidelis mcp serve). Null when the plain line is right,
-- and on every row that is not such a package. See runLine in probe/stdio-classify.ts. Apply once to a database
-- created before 2026-12-11:
--   npx wrangler d1 execute mcp-pulse --remote --file=migrations/015-run-line.sql
ALTER TABLE servers ADD COLUMN run_line TEXT;
