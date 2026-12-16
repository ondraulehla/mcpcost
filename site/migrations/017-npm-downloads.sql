-- npm_downloads: the npm downloads of the last seven days of the package that the registry entry names
-- (probe/fetch-downloads.ts). Null when the entry names no npm package, npm has no count, or it is not read yet. No
-- index, for the reason in 016-stars.sql. Apply once to a database created before 2026-12-17:
--   npx wrangler d1 execute mcp-pulse --remote --file=migrations/017-npm-downloads.sql
ALTER TABLE servers ADD COLUMN npm_downloads INTEGER;
