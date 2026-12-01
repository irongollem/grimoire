-- How many tables there are, as a number someone has to change on purpose (#1292). The schema passed 240 tables one reasonable table at
-- a time. A new one is the last resort (CLAUDE.md, "One Fact, One Place"): if this fails, first look for the table or column that
-- already holds the fact. If a table is right, raise the number in the same change; when tables go, lower it.

begin;

create extension if not exists pgtap with schema extensions;
select plan(1);

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')),
  242,
  'the number of tables in public is the one written here'
);

select * from finish();
rollback;
