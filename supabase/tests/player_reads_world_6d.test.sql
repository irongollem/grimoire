begin;

create extension if not exists pgtap with schema extensions;
select plan(23);

-- #1292 PR 6d (part B): a player selects none of `deities`, `pantheons` or `crafting_recipes` directly, because a
-- direct select returns `audience_members`, the ids of the other characters a row is shown to. The DM still does; a
-- player reads through get_player_deities / get_player_recipes (member list withheld), and the recipe's child tables
-- (ingredients, outputs, modifiers), which used to pass through the recipes policy, still reach the player who may
-- read the recipe and nobody else.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292e000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-ada@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-fen@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-stranger@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f001', 'Six D', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292e000-0000-4000-8000-0000000000b2', '1292e000-0000-4000-8000-00000000f002', '1292e000-0000-4000-8000-00000000f002', '1292e000-0000-4000-8000-000000000001', 'Ada', '2014'),
  ('1292e000-0000-4000-8000-0000000000b3', '1292e000-0000-4000-8000-00000000f003', '1292e000-0000-4000-8000-00000000f003', '1292e000-0000-4000-8000-000000000001', 'Fen', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f002', 'player', 'Ada', '1292e000-0000-4000-8000-0000000000b2'),
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f003', 'player', 'Fen', '1292e000-0000-4000-8000-0000000000b3')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.deities (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000041', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'deity-party', 'party', '{}'),
  ('1292e000-0000-4000-8000-000000000042', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'deity-Ada-Fen', 'members',
   array['1292e000-0000-4000-8000-0000000000b2', '1292e000-0000-4000-8000-0000000000b3']::uuid[]),
  ('1292e000-0000-4000-8000-000000000043', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'deity-nobody', 'nobody', '{}');
insert into public.pantheons (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000051', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'pantheon-party', 'party', '{}'),
  ('1292e000-0000-4000-8000-000000000052', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'pantheon-nobody', 'nobody', '{}');
insert into public.crafting_recipes (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000061', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'recipe-party', 'party', '{}'),
  ('1292e000-0000-4000-8000-000000000062', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'recipe-Ada-Fen', 'members',
   array['1292e000-0000-4000-8000-0000000000b2', '1292e000-0000-4000-8000-0000000000b3']::uuid[]),
  ('1292e000-0000-4000-8000-000000000063', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'recipe-nobody', 'nobody', '{}');
insert into public.crafting_recipe_ingredients (recipe_id, tags, quantity) values
  ('1292e000-0000-4000-8000-000000000061', array['ing-party'], 1),
  ('1292e000-0000-4000-8000-000000000063', array['ing-nobody'], 1);
insert into public.crafting_recipe_modifiers (recipe_id, description) values
  ('1292e000-0000-4000-8000-000000000061', 'mod-party'),
  ('1292e000-0000-4000-8000-000000000063', 'mod-nobody');
insert into public.crafting_recipe_outputs (recipe_id, quantity) values
  ('1292e000-0000-4000-8000-000000000061', 7),
  ('1292e000-0000-4000-8000-000000000063', 8);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_user), true);
$$;
create function pg_temp.seen(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select coalesce(string_agg(t.x::text, '','' order by t.x::text), '''') from (%s) t(x)', p_sql) into v;
  return v;
exception when others then
  return 'ERR ' || sqlstate;
end $$;
grant execute on function pg_temp.as_user(uuid) to authenticated;

set local role authenticated;

-- ── The DM reads every row ──────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f001');
select is(pg_temp.seen($q$select name from public.deities where campaign_id = '1292e000-0000-4000-8000-000000000001'$q$), 'deity-Ada-Fen,deity-nobody,deity-party', 'the DM still selects every deity');
select is(pg_temp.seen($q$select name from public.pantheons where campaign_id = '1292e000-0000-4000-8000-000000000001'$q$), 'pantheon-nobody,pantheon-party', 'the DM still selects every pantheon');
select is(pg_temp.seen($q$select name from public.crafting_recipes where campaign_id = '1292e000-0000-4000-8000-000000000001'$q$), 'recipe-Ada-Fen,recipe-nobody,recipe-party', 'the DM still selects every recipe');
select is(pg_temp.seen($q$select tags[1] from public.crafting_recipe_ingredients$q$), 'ing-nobody,ing-party', 'the DM still reads every recipe''s ingredients');

-- ── A player selects none of the three tables, whatever the row's audience ─────────────────────────────────────
-- Bug caught: the member branch of the select policy let a player read audience_members, the other characters' ids.
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select name from public.deities where campaign_id = '1292e000-0000-4000-8000-000000000001'$q$), '', 'a player selects no deity directly, not even one shown to them');
select is(pg_temp.seen($q$select audience_members from public.deities$q$), '', 'a player cannot read a deity''s audience_members by selecting it');
select is(pg_temp.seen($q$select name from public.pantheons where campaign_id = '1292e000-0000-4000-8000-000000000001'$q$), '', 'a player selects no pantheon directly');
select is(pg_temp.seen($q$select name from public.crafting_recipes where campaign_id = '1292e000-0000-4000-8000-000000000001'$q$), '', 'a player selects no recipe directly');
select is(pg_temp.seen($q$select audience_members from public.crafting_recipes$q$), '', 'a player cannot read a recipe''s audience_members by selecting it');

-- ── What the player still reads goes through the projections ────────────────────────────────────────────────────
-- A character being made reads the deities the party knows: the ones shown to the party and to them, member list empty.
select is(pg_temp.seen($q$select d->>'name' from public.get_player_deities('1292e000-0000-4000-8000-000000000001') d$q$), 'deity-Ada-Fen,deity-party',
  'a player (creating or playing a character) still reads the deities shown to the party and to them');
select is(pg_temp.seen($q$select jsonb_array_length(d->'audience_members') from public.get_player_deities('1292e000-0000-4000-8000-000000000001') d where d->>'name' = 'deity-Ada-Fen'$q$), '0',
  'get_player_deities returns no member ids');
select is(pg_temp.seen($q$select name from public.get_player_recipes('1292e000-0000-4000-8000-000000000001')$q$), 'recipe-Ada-Fen,recipe-party', 'a player still reads the recipes shown to them');
select is(pg_temp.seen($q$select cardinality(audience_members) from public.get_player_recipes('1292e000-0000-4000-8000-000000000001') where name = 'recipe-Ada-Fen'$q$), '0', 'get_player_recipes returns no member ids');

-- ── The recipe's children still reach the player who may read the recipe, and nobody else ──────────────────────
-- Bug caught: the children's policy asked the recipes table under the caller's own rights, so removing the player branch
-- from the recipes policy would have emptied the Workshop bench (no ingredients, outputs or modifiers).
select is(pg_temp.seen($q$select tags[1] from public.crafting_recipe_ingredients$q$), 'ing-party', 'a player reads the ingredients of a recipe shown to them, not of one that is nobody''s');
select is(pg_temp.seen($q$select quantity from public.crafting_recipe_outputs$q$), '7', 'a player reads the outputs of a recipe shown to them, not of one that is nobody''s');
select is(pg_temp.seen($q$select description from public.crafting_recipe_modifiers$q$), 'mod-party', 'a player reads the modifiers of a recipe shown to them, not of one that is nobody''s');

-- Fen is named on Ada's recipe too, and sees only what is shown to Fen; a stranger to the campaign reads nothing.
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select tags[1] from public.crafting_recipe_ingredients$q$), '', 'someone outside the campaign reads no ingredients');
select is(pg_temp.seen($q$select name from public.deities$q$), '', 'someone outside the campaign selects no deity');
select throws_ok($$select * from public.get_player_deities('1292e000-0000-4000-8000-000000000001')$$, '42501', null, 'someone outside the campaign is refused by get_player_deities');
select throws_ok($$select * from public.get_player_recipes('1292e000-0000-4000-8000-000000000001')$$, '42501', null, 'someone outside the campaign is refused by get_player_recipes');

reset role;
-- The helper is total: an absent recipe is false, never NULL (a NULL would fall through a negated guard).
select is(private.recipe_shown_to_reader('1292e000-0000-4000-8000-0000000000ff'), false, 'recipe_shown_to_reader answers false, not NULL, for a recipe that does not exist');
select is(private.recipe_shown_to_reader(null), false, 'recipe_shown_to_reader answers false for no recipe at all');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('deities', 'pantheons', 'crafting_recipes') and cmd = 'SELECT'), 3,
  'each of the three tables still has exactly one select policy');

select * from finish();
rollback;
