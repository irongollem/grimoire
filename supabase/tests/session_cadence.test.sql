begin;

create extension if not exists pgtap with schema extensions;
select plan(17);

-- Access rules for a campaign's cadence and players' absences (#1213,
-- 20261116074905). The rhythm is the DM's to set and the table's to read; an
-- absence is the player's own to say and the table's to read. Each refusal has
-- a positive control beside it, so a policy that refuses everyone fails too.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('7a5b0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cad-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('7a5b0000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cad-p1@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('7a5b0000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cad-p2@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('7a5b0000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cad-out@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name)
values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'Cadence campaign');

insert into public.campaign_members (campaign_id, user_id, role, display_name)
values
  ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'dm', 'DM'),
  ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000002', 'player', 'P1'),
  ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000003', 'player', 'P2')
on conflict (campaign_id, user_id) do update set role = excluded.role;

set local role authenticated;

-- ── The rhythm ───────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"7a5b0000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$ insert into public.session_cadences (campaign_id, user_id, repeat, weekday, start_time, starts_on)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000002', 'weekly', 4, '19:30', current_date) $$,
  '42501', null, 'a player cannot set the table''s rhythm');

select set_config('request.jwt.claims', '{"sub":"7a5b0000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.session_cadences (campaign_id, user_id, repeat, weekday, start_time, starts_on)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'weekly', 4, '19:30', current_date) $$,
  'the DM sets it');

select throws_ok(
  $$ insert into public.session_cadences (campaign_id, user_id, repeat, weekday, start_time, starts_on)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'monthly', 4, '19:30', current_date) $$,
  '23514', null, 'a monthly rhythm without a week of the month is refused');

select set_config('request.jwt.claims', '{"sub":"7a5b0000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.session_cadences), 1, 'a player reads the rhythm');
select is_empty(
  $$ update public.session_cadences set weekday = 5 returning id $$,
  'a player cannot change it');

select set_config('request.jwt.claims', '{"sub":"7a5b0000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select is((select count(*)::int from public.session_cadences), 0, 'someone outside the campaign reads nothing');

-- ── "I can't make it" ────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"7a5b0000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.session_absences (campaign_id, user_id, absent_on)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000002', current_date + 3) $$,
  'a player says they cannot make an evening');
select throws_ok(
  $$ insert into public.session_absences (campaign_id, user_id, absent_on)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000003', current_date + 3) $$,
  '42501', null, 'a player cannot say it for someone else');

select set_config('request.jwt.claims', '{"sub":"7a5b0000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select is_empty(
  $$ delete from public.session_absences returning id $$,
  'another player cannot take back someone''s absence');

select set_config('request.jwt.claims', '{"sub":"7a5b0000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select count(*)::int from public.session_absences), 1, 'the DM sees who is out');

-- ── A renamed evening (20261209224347, 20261214072747) ──────────────────────
-- A 'regular' row renames its own evening and nothing else, so it must stand
-- on the evening it replaces; one on another date would be a move in disguise.
-- The plan is columns on the session now: campaign_sessions_plan_has_a_date and
-- campaign_sessions_regular_is_its_own_evening fail on a row that breaks them.

select lives_ok(
  $$ insert into public.campaign_sessions (campaign_id, user_id, title, scheduled_on, schedule_status, replaces_date)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'The Heist', current_date + 7, 'regular', current_date + 7) $$,
  'the DM renames one regular evening');
select throws_ok(
  $$ insert into public.campaign_sessions (campaign_id, user_id, title, scheduled_on, schedule_status, replaces_date)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'Elsewhere', current_date + 15, 'regular', current_date + 14) $$,
  '23514', 'new row for relation "campaign_sessions" violates check constraint "campaign_sessions_regular_is_its_own_evening"',
  'a rename off its own evening is refused');
select throws_ok(
  $$ insert into public.campaign_sessions (campaign_id, user_id, title, scheduled_on, schedule_status, replaces_date)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'Again', current_date + 7, 'regular', current_date + 7) $$,
  '23505', null, 'a regular evening has one row, not two');
select throws_ok(
  $$ insert into public.campaign_sessions (campaign_id, user_id, title, schedule_status)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'No date', 'confirmed') $$,
  '23514', 'new row for relation "campaign_sessions" violates check constraint "campaign_sessions_plan_has_a_date"',
  'a plan without a date is refused');
select throws_ok(
  $$ insert into public.campaign_sessions (campaign_id, user_id, title, scheduled_on)
     values ('7a5b0000-0000-4000-8000-000000000010', '7a5b0000-0000-4000-8000-000000000001', 'No status', current_date + 20) $$,
  '23514', 'new row for relation "campaign_sessions" violates check constraint "campaign_sessions_plan_has_a_date"',
  'a date without a plan status is refused');

-- ── A cancelled regular evening is a date on the rule ───────────────────────

select lives_ok(
  $$ update public.session_cadences set skipped_dates = array[current_date + 21]
      where campaign_id = '7a5b0000-0000-4000-8000-000000000010' $$,
  'the DM skips one regular evening');
select is(
  (select skipped_dates from public.session_cadences where campaign_id = '7a5b0000-0000-4000-8000-000000000010'),
  array[current_date + 21],
  'and the rule remembers it');

select * from finish();
rollback;
