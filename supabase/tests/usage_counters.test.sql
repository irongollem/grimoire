begin;

create extension if not exists pgtap with schema extensions;
select plan(22);

-- #1437 d1: anonymous weekly usage counters. Every assertion is scoped to the
-- fixture's own route name so a seeded or shared local table cannot change it.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('64370000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'usage-plain@example.invalid', '', '{"provider":"email"}'::jsonb, '{}'::jsonb),
  ('64370000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'usage-admin@example.invalid', '', '{"provider":"email","role":"admin"}'::jsonb, '{}'::jsonb),
  ('64370000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'usage-parent@example.invalid', '', '{"provider":"email"}'::jsonb, '{}'::jsonb),
  ('64370000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'usage-child@example.invalid', '', '{"provider":"email"}'::jsonb, '{}'::jsonb),
  ('64370000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'usage-minter@example.invalid', '', '{"provider":"email"}'::jsonb, '{}'::jsonb),
  ('64370000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'usage-late@example.invalid', '', '{"provider":"email"}'::jsonb, '{}'::jsonb);

insert into public.child_accounts (child_user_id, parent_user_id, login_name, adult_on, consent_version)
values ('64370000-0000-4000-8000-000000000004', '64370000-0000-4000-8000-000000000003', 'pgtap-usage-k', current_date + 400, '2026-09-28');

-- ── Structure: nothing in the table can name a person ──────────────────────
select is(
  (select array_agg(column_name::text order by column_name)
     from information_schema.columns
    where table_schema = 'public' and table_name = 'usage_counters'),
  array['kind', 'lens', 'n', 'name', 'week'],
  'usage_counters has no user, campaign, entity or timestamp column'
);

select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'usage_counters'),
  0,
  'usage_counters is deny-all: RLS on, no policy'
);

-- ── record_usage ─────────────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"provider":"email"}}', true);

select lives_ok(
  $$ select public.record_usage('[{"kind":"route","name":"pgtap-usage","lens":"dm","n":3},{"kind":"route","name":"pgtap-usage","lens":"dm","n":4},{"kind":"action","name":"rest_long","lens":"player","n":1}]'::jsonb) $$,
  'a signed-in account can flush counts, duplicate cells in one call included'
);

reset role;
select is(
  (select n from public.usage_counters where kind = 'route' and name = 'pgtap-usage' and lens = 'dm'),
  7::bigint,
  'duplicate cells are summed into one row'
);
select is(
  (select week from public.usage_counters where kind = 'route' and name = 'pgtap-usage' and lens = 'dm'),
  date_trunc('week', now() at time zone 'utc')::date,
  'the row sits in the current ISO week (a Monday), not at a time of day'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"provider":"email"}}', true);

select public.record_usage('[{"kind":"route","name":"pgtap-clamp","lens":"dm","n":99999}]'::jsonb);
reset role;
select is(
  (select n from public.usage_counters where name = 'pgtap-clamp'),
  200::bigint,
  'one item adds at most 200 to a cell'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"provider":"email"}}', true);

select throws_ok(
  $$ select public.record_usage('[{"kind":"route","name":"/npcs/4f2c","lens":"dm","n":1}]'::jsonb) $$,
  'record_usage: malformed item',
  'a concrete path (not a route name) is refused'
);
select throws_ok(
  $$ select public.record_usage('[{"kind":"action","name":"free text here","lens":"dm","n":1}]'::jsonb) $$,
  'record_usage: malformed item',
  'an action outside the fixed list is refused'
);
select throws_ok(
  $$ select public.record_usage('[{"kind":"route","name":"pgtap-good","lens":"dm","n":1},{"kind":"route","name":"pgtap-bad","lens":"admin","n":1}]'::jsonb) $$,
  'record_usage: malformed item',
  'one bad item refuses the whole call'
);
select throws_ok(
  format('select public.record_usage(%L::jsonb)',
    (select jsonb_agg(jsonb_build_object('kind','route','name','pgtap-many','lens','dm','n',1)) from generate_series(1, 61))),
  'record_usage: expected an array of at most 60 items',
  'more than 60 items is refused'
);

select throws_ok(
  $$ select public.record_usage('[{"kind":"route","name":"pgtap-nolens","n":1}]'::jsonb) $$,
  'record_usage: malformed item',
  'an item with no lens is refused by the guard itself, not by a column constraint'
);

select public.record_usage(
  (select jsonb_agg(jsonb_build_object('kind','route','name','pgtap-flood','lens','dm','n',200)) from generate_series(1, 60))
);
reset role;
select is(
  (select n from public.usage_counters where name = 'pgtap-flood'),
  200::bigint,
  'sixty items naming one cell add 200 in total, not 12,000'
);

-- ── The wrong callers ───────────────────────────────────────────────────────
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000004","role":"authenticated","app_metadata":{"provider":"email"}}', true);
select public.record_usage('[{"kind":"route","name":"pgtap-child","lens":"player","n":5}]'::jsonb);
reset role;
select is_empty(
  $$ select 1 from public.usage_counters where name = 'pgtap-child' $$,
  'a child account sends nothing: record_usage stores no row for it'
);

-- The 31st call within the hour is a silent no-op. check_rate_limit is keyed on
-- user and action, so a fresh user with 30 events recorded is at the limit.
insert into public.rate_limit_events (user_id, action)
select '64370000-0000-4000-8000-000000000001', 'usage_flush' from generate_series(1, 30);
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"provider":"email"}}', true);
select public.record_usage('[{"kind":"route","name":"pgtap-limited","lens":"dm","n":1}]'::jsonb);
reset role;
select is_empty(
  $$ select 1 from public.usage_counters where name = 'pgtap-limited' $$,
  'past 30 flushes an hour, record_usage stores nothing and does not raise'
);

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$ select public.record_usage('[]'::jsonb) $$,
  '42501',
  null,
  'anon cannot call record_usage'
);

-- ── get_usage_counters: admin only, small cells hidden ──────────────────────
reset role;
insert into public.usage_counters (week, kind, name, lens, n)
values (date_trunc('week', now() at time zone 'utc')::date, 'route', 'pgtap-floor', 'dm', 4);
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"provider":"email"}}', true);
select throws_ok(
  $$ select * from public.get_usage_counters(current_date - 30, current_date) $$,
  'Not authorized',
  'an ordinary user cannot read the counters'
);

select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000002","role":"authenticated","app_metadata":{"provider":"email","role":"admin"}}', true);
select is(
  (select array_agg(name order by name) from public.get_usage_counters(current_date - 30, current_date)
    where name like 'pgtap-%'),
  array['pgtap-clamp', 'pgtap-flood', 'pgtap-usage'],
  'the admin reads the counters, and a cell under 5 (pgtap-floor, 4) is not shown'
);

-- ── New cells are capped per account and per week; existing cells keep counting
-- The minter has used its 60 new cells for the day (check_rate_limit keeps the
-- events 25 hours, the window here is 24).
reset role;
insert into public.rate_limit_events (user_id, action)
select '64370000-0000-4000-8000-000000000005', 'usage_new_cell' from generate_series(1, 60);
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000005","role":"authenticated","app_metadata":{"provider":"email"}}', true);
select public.record_usage('[{"kind":"route","name":"pgtap-nomint","lens":"dm","n":1},{"kind":"route","name":"pgtap-usage","lens":"dm","n":1}]'::jsonb);
reset role;
select is_empty(
  $$ select 1 from public.usage_counters where name = 'pgtap-nomint' $$,
  'an account past 60 new cells a day mints no more cells'
);
select is(
  (select n from public.usage_counters where kind = 'route' and name = 'pgtap-usage' and lens = 'dm'),
  8::bigint,
  'the same call still counts an existing cell'
);

delete from public.rate_limit_events
 where user_id = '64370000-0000-4000-8000-000000000005' and action = 'usage_new_cell';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000005","role":"authenticated","app_metadata":{"provider":"email"}}', true);
select public.record_usage('[{"kind":"route","name":"pgtap-nomint","lens":"dm","n":1}]'::jsonb);
reset role;
select is(
  (select n from public.usage_counters where name = 'pgtap-nomint'),
  1::bigint,
  'positive control: with its allowance back the same account mints the cell'
);

-- A week already holding 4,000 cells takes no new ones, for anybody.
insert into public.usage_counters (week, kind, name, lens, n)
select date_trunc('week', now() at time zone 'utc')::date, 'route', 'pgtap-fill-' || g, 'dm', 1
  from generate_series(1, 4000) g
on conflict do nothing;
insert into public.usage_counters (week, kind, name, lens, n)
select date_trunc('week', now() at time zone 'utc')::date, 'route', 'pgtap-fill2-' || g, 'dm', 1
  from generate_series(1, greatest(0, 4000 - (select count(*)::int from public.usage_counters where week = date_trunc('week', now() at time zone 'utc')::date)) + 0) g;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"64370000-0000-4000-8000-000000000006","role":"authenticated","app_metadata":{"provider":"email"}}', true);
select public.record_usage('[{"kind":"route","name":"pgtap-overflow","lens":"dm","n":1},{"kind":"route","name":"pgtap-usage","lens":"dm","n":1}]'::jsonb);
reset role;
select is_empty(
  $$ select 1 from public.usage_counters where name = 'pgtap-overflow' $$,
  'a week at 4,000 cells takes no new cell'
);
select is(
  (select n from public.usage_counters where kind = 'route' and name = 'pgtap-usage' and lens = 'dm'),
  9::bigint,
  'a full week still counts its existing cells'
);

select * from finish();
rollback;
