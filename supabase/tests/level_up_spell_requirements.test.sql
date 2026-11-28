begin;

create extension if not exists pgtap with schema extensions;
select plan(9);

-- The wizard reads its pick counts from the function that enforces them (#1287). Two things are held here: the
-- counts a 2014 Cleric gets (the level the report failed on), and that nobody but the character's owner or the DM
-- may ask about a character.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('12870000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lr-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12870000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lr-owner@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12870000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lr-other@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12870000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lr-stranger@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('12870000-0000-4000-8000-000000000010', '12870000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('12870000-0000-4000-8000-000000000020', '12870000-0000-4000-8000-000000000002', '12870000-0000-4000-8000-000000000002',
   '12870000-0000-4000-8000-000000000010', 'Sister Wren', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12870000-0000-4000-8000-000000000010', '12870000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('12870000-0000-4000-8000-000000000010', '12870000-0000-4000-8000-000000000002', 'player', 'Owner', '12870000-0000-4000-8000-000000000020'),
  ('12870000-0000-4000-8000-000000000010', '12870000-0000-4000-8000-000000000003', 'player', 'Other', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- What the enforcing function says, read while still the owner of the schema: a client cannot call it.
create temporary table enforced on commit drop as
  select spell_count, cantrip_count
    from public.required_level_up_spell_choices('12870000-0000-4000-8000-000000000020', 'Cleric', 4);
grant select on enforced to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);

-- ── The owner asks, and gets what apply_level_up will hold them to ───────────
select set_config('request.jwt.claim.sub', '12870000-0000-4000-8000-000000000002', true);
select is((select cantrip_count from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 3)), 0,
          'a 2014 Cleric learns no cantrip at level 3');
select is((select cantrip_count from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 4)), 1,
          'and one at level 4, the level the report could not reach');
select is((select cantrip_count from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 10)), 1,
          'and one at level 10');
select is((select spell_count from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 4)), 0,
          'a prepared caster picks no spells to know');
select results_eq(
  $$ select spell_count, cantrip_count from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 4) $$,
  $$ select spell_count, cantrip_count from enforced $$,
  'the answer is the enforcing function''s own');

-- ── The DM may ask too ───────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '12870000-0000-4000-8000-000000000001', true);
select lives_ok($$ select * from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 4) $$,
          'the campaign''s DM asks about a player''s character');

-- ── Nobody else ──────────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '12870000-0000-4000-8000-000000000003', true);
select throws_ok($$ select * from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 4) $$,
          '42501', 'Not authorized', 'another player at the table is refused');
select set_config('request.jwt.claim.sub', '12870000-0000-4000-8000-000000000004', true);
select throws_ok($$ select * from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 4) $$,
          '42501', 'Not authorized', 'an account outside the campaign is refused');

reset role;
set local role anon;
select throws_ok($$ select * from public.level_up_spell_requirements('12870000-0000-4000-8000-000000000020', 'Cleric', 4) $$,
          '42501', null, 'anon cannot call it');

select * from finish();
rollback;
