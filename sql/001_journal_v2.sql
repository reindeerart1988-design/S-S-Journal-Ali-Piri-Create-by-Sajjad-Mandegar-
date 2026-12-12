-- S&S Journal v2 — new storage table.
-- ADDITIVE ONLY: creates one new table. No existing table, function,
-- policy or row is changed or removed. The old journal keeps working.
-- Rollback: sql/001_journal_v2_rollback.sql

begin;

create table if not exists public.journal_v2 (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  data          jsonb not null,
  version       integer not null default 1,
  migrated_from bigint,                       -- id of the old public.trades row it was copied from
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint journal_v2_data_object check (jsonb_typeof(data) = 'object'),
  constraint journal_v2_data_size   check (octet_length(data::text) < 5000000)
);

alter table public.journal_v2 enable row level security;

-- Only signed-in users; never the anonymous role.
revoke all on table public.journal_v2 from anon;
revoke all on table public.journal_v2 from authenticated;
grant select, insert, update on table public.journal_v2 to authenticated;

-- Everyone can read their own data (also when the subscription has expired).
create policy journal_v2_select_own on public.journal_v2
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Writing needs an approved account with an active subscription (same rule as the old journal).
create policy journal_v2_insert_own on public.journal_v2
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.journal_can_write());

create policy journal_v2_update_own on public.journal_v2
  for update to authenticated
  using (user_id = (select auth.uid()) and public.journal_can_write())
  with check (user_id = (select auth.uid()) and public.journal_can_write());

commit;

-- Check: should print one row "journal_v2 | t"
select c.relname, c.relrowsecurity from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'journal_v2';
