-- stars: the GitHub stars of the repository that the registry entry names (probe/fetch-stars.ts). Null when the entry
-- names no GitHub repository, GitHub has none, or the count is not read yet. No index: a sort by stars is for a search
-- or a small list, which sort their own rows. An index would cost two more writes for each changed count. Apply once
-- to a database created before 2026-12-12:
--   npx wrangler d1 execute mcp-pulse --remote --file=migrations/016-stars.sql
ALTER TABLE servers ADD COLUMN stars INTEGER;
