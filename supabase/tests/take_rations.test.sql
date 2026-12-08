begin;

create extension if not exists pgtap with schema extensions;
select plan(9);

-- The AI table's meal on the road (`take_rations`, #1222 story 8): what was planned is taken from the rows as they
-- stand, the hunger is written with it, and a row or a sheet that moved since it was read refuses the whole meal.
-- Only the service role may call it.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('12222000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rations-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('12222000-0000-4000-8000-0000000000b1', '12222000-0000-4000-8000-0000000000a1', 'The Road', 'dnd5e-2024'),
  ('12222000-0000-4000-8000-0000000000b2', '12222000-0000-4000-8000-0000000000a1', 'Elsewhere', 'dnd5e-2024');

insert into public.party_members (id, user_id, campaign_id, name, ruleset, days_without_food) values
  ('12222000-0000-4000-8000-0000000000d1', '12222000-0000-4000-8000-0000000000a1', '12222000-0000-4000-8000-0000000000b1', 'Brannor', '2024', 0);

insert into public.party_inventory (id, user_id, campaign_id, name, quantity, carried_by) values
  ('12222000-0000-4000-8000-0000000000e1', '12222000-0000-4000-8000-0000000000a1', '12222000-0000-4000-8000-0000000000b1', 'Rations', 5, '12222000-0000-4000-8000-0000000000d1'),
  ('12222000-0000-4000-8000-0000000000e2', '12222000-0000-4000-8000-0000000000a1', '12222000-0000-4000-8000-0000000000b1', 'Rations', 2, null);

-- ── Not for a client ───────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claim.sub', '12222000-0000-4000-8000-0000000000a1', true);
select throws_ok(
  $$ select public.take_rations('12222000-0000-4000-8000-0000000000b1', '[]'::jsonb, '12222000-0000-4000-8000-0000000000d1', 0::smallint, '[]'::jsonb, 9::smallint, '[]'::jsonb) $$,
  '42501', null,
  'a signed-in user cannot call it, not even the campaign''s DM'
);
reset role;

set local role service_role;

-- ── A meal against rows as they were read ──────────────────────────────────
select lives_ok(
  $$ select public.take_rations('12222000-0000-4000-8000-0000000000b1',
       '[{"id": "12222000-0000-4000-8000-0000000000e1", "taken": 3, "seen": 5}, {"id": "12222000-0000-4000-8000-0000000000e2", "taken": 2, "seen": 2}]'::jsonb,
       '12222000-0000-4000-8000-0000000000d1', 0::smallint, '[]'::jsonb, 1::smallint, '[]'::jsonb) $$,
  'the service role takes a meal planned against the rows as they stand (positive control)'
);
select is((select quantity from public.party_inventory where id = '12222000-0000-4000-8000-0000000000e1'), 2, 'what was eaten is taken from the pack');
select is_empty($$ select 1 from public.party_inventory where id = '12222000-0000-4000-8000-0000000000e2' $$, 'a stack eaten to nothing is gone');
select is((select days_without_food from public.party_members where id = '12222000-0000-4000-8000-0000000000d1'), 1::smallint, 'the run without food is written with it');

-- ── A row that moved since it was read ─────────────────────────────────────
-- The pack holds 2 now; a meal planned when it held 5 is refused, and nothing of it is taken.
select throws_ok(
  $$ select public.take_rations('12222000-0000-4000-8000-0000000000b1',
       '[{"id": "12222000-0000-4000-8000-0000000000e1", "taken": 1, "seen": 5}]'::jsonb,
       '12222000-0000-4000-8000-0000000000d1', 1::smallint, '[]'::jsonb, 0::smallint, '[]'::jsonb) $$,
  '40001', null,
  'a meal planned against rows that moved is refused'
);
select is((select quantity from public.party_inventory where id = '12222000-0000-4000-8000-0000000000e1'), 2, 'and the row keeps what it holds');

-- ── A sheet that moved since it was read ───────────────────────────────────
select throws_ok(
  $$ select public.take_rations('12222000-0000-4000-8000-0000000000b1', '[]'::jsonb,
       '12222000-0000-4000-8000-0000000000d1', 0::smallint, '[]'::jsonb, 3::smallint, '[]'::jsonb) $$,
  '40001', null,
  'hunger planned against a run without food that moved is refused'
);

-- ── Another campaign's character ───────────────────────────────────────────
select throws_ok(
  $$ select public.take_rations('12222000-0000-4000-8000-0000000000b2', '[]'::jsonb,
       '12222000-0000-4000-8000-0000000000d1', 1::smallint, '[]'::jsonb, 2::smallint, '[]'::jsonb) $$,
  '22023', null,
  'a character of another campaign is refused'
);

select * from finish();
rollback;
