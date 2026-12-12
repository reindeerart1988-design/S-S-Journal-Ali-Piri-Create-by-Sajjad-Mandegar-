-- Undo 001_journal_v2.sql. Removes ONLY the new v2 table.
-- The old journal's data (public.trades, subscriptions, users) is not touched.
-- Note: this deletes anything saved through the new journal.
drop table if exists public.journal_v2;
