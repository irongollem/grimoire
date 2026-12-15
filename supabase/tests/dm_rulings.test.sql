-- #1437 t11: a DM's ruling on a character's rolls. It is an active_effects entry the DM writes through a definer; the
-- player can neither forge it, rewrite it nor end it, and a next-roll ruling is spent once.
--
--   1 DM of c1   2 player in c1 (owns pm1)   3 player in c1 (owns pm2)   4 DM of c2 (a DM of another table)
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('14370000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'ruling-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 4) as n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('14370000-0000-4000-8000-0000000000c1', '14370000-0000-4000-8000-000000000001', 'Rulings c1', 'dnd5e-2024'),
  ('14370000-0000-4000-8000-0000000000c2', '14370000-0000-4000-8000-000000000004', 'Rulings c2', 'dnd5e-2024');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('14370000-0000-4000-8000-0000000000c1', '14370000-0000-4000-8000-000000000001', 'dm', 'DM one'),
  ('14370000-0000-4000-8000-0000000000c1', '14370000-0000-4000-8000-000000000002', 'player', 'Player two'),
  ('14370000-0000-4000-8000-0000000000c1', '14370000-0000-4000-8000-000000000003', 'player', 'Player three'),
  ('14370000-0000-4000-8000-0000000000c2', '14370000-0000-4000-8000-000000000004', 'dm', 'DM two')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, player_name, ruleset) values
  ('14370000-0000-4000-8000-0000000000e1', '14370000-0000-4000-8000-000000000002', '14370000-0000-4000-8000-000000000002', '14370000-0000-4000-8000-0000000000c1', 'Pm one', 'x', '2024'),
  ('14370000-0000-4000-8000-0000000000e2', '14370000-0000-4000-8000-000000000003', '14370000-0000-4000-8000-000000000003', '14370000-0000-4000-8000-0000000000c1', 'Pm two', 'x', '2024');

create function pg_temp.act(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"14370000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n), true);
$$;
create function pg_temp.held(p_member uuid) returns text language sql security definer as $$
  select coalesce(string_agg(coalesce(e ->> 'source', 'spell') || ':' || (e ->> 'ends') || ':' || coalesce(e ->> 'reason', '-') || ':' || (e #>> '{effects,0,mode}'), ', ' order by e ->> 'ends'), 'none')
    from public.party_members pm, jsonb_array_elements(pm.active_effects) e where pm.id = p_member;
$$;
create function pg_temp.one_id(p_member uuid) returns uuid language sql security definer as $$
  select (active_effects -> 0 ->> 'id')::uuid from public.party_members where id = p_member;
$$;
grant execute on function pg_temp.held(uuid), pg_temp.act(integer), pg_temp.one_id(uuid) to authenticated;

set local role authenticated;
select pg_temp.act(2);
-- grant_roll_ruling
select throws_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'next_roll', null) $$,
  '42501', 'Access denied', 'a player cannot rule on their own rolls');
select pg_temp.act(4);
select throws_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'next_roll', null) $$,
  '42501', 'Access denied', 'the DM of another table cannot rule on this table''s characters');
select throws_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000ff', 'advantage', 'next_roll', null) $$,
  '42501', 'Access denied', 'a character that does not exist answers the same as one that is not yours');
select pg_temp.act(1);
select throws_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'normal', 'next_roll', null) $$,
  '22023', null, 'only advantage or disadvantage can be ruled');
select throws_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'forever', null) $$,
  '22023', null, 'a ruling lasts for the next roll or until removed');
select throws_ok(format($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'next_roll', %L) $$, repeat('x', 121)),
  '22023', null, 'a reason is at most 120 characters');
select lives_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'next_roll', '  High ground  ') $$,
  'the DM rules on a character at their table');
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e1'), 'dm:next_roll:High ground:advantage', 'the entry is the DM''s, the reason trimmed');
select lives_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'disadvantage', 'dismissed', '   ') $$, 'a second grant');
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e1'), 'dm:dismissed:-:disadvantage', 'replaces the first (one ruling per character), a blank reason becomes none');

-- a spell on the character is not the DM's to replace
reset role;
update public.party_members set active_effects = active_effects || '[{"id":"14370000-0000-4000-8000-0000000000b5","label":"Quick Feet","ends":"short_rest","effects":[{"mode":"spell"}]}]'::jsonb
 where id = '14370000-0000-4000-8000-0000000000e1';
set local role authenticated;
select pg_temp.act(1);
select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'dismissed', null);
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e1'), 'dm:dismissed:-:advantage, spell:short_rest:-:spell', 'a new grant replaces the old ruling and leaves the spell alone');
select public.end_active_effect('14370000-0000-4000-8000-0000000000e1', '14370000-0000-4000-8000-0000000000b5');
select pg_temp.act(1);
select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'disadvantage', 'dismissed', null);

-- the player's own writes to the column are ignored
select pg_temp.act(2);
update public.party_members set active_effects = '[]'::jsonb where id = '14370000-0000-4000-8000-0000000000e1';
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e1'), 'dm:dismissed:-:disadvantage', 'a player''s direct update cannot wipe the ruling');
update public.party_members set active_effects = (select active_effects from public.party_members where id = '14370000-0000-4000-8000-0000000000e1') || '[{"id":"14370000-0000-4000-8000-0000000000b1","label":"Mine","ends":"dismissed","effects":[]}]'::jsonb
 where id = '14370000-0000-4000-8000-0000000000e1';
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e1'), 'dm:dismissed:-:disadvantage', 'nor add an entry of their own');
select throws_ok(format($$ select public.end_active_effect('14370000-0000-4000-8000-0000000000e1', %L) $$, pg_temp.one_id('14370000-0000-4000-8000-0000000000e1')),
  '42501', 'Access denied', 'the player cannot end the DM''s ruling');
select pg_temp.act(1);
select lives_ok(format($$ select public.end_active_effect('14370000-0000-4000-8000-0000000000e1', %L) $$, pg_temp.one_id('14370000-0000-4000-8000-0000000000e1')),
  'the DM removes it');
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e1'), 'none', 'and it is gone');

-- take_next_roll_effects
select lives_ok($$ select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'next_roll', null) $$, 'a next-roll ruling again');
create temporary table the_ruling as select pg_temp.one_id('14370000-0000-4000-8000-0000000000e1') as id;
grant select on the_ruling to authenticated;
select pg_temp.act(3);
select throws_ok($$ select public.take_next_roll_effects('14370000-0000-4000-8000-0000000000e1', array[(select id from the_ruling)]) $$,
  '42501', 'Access denied', 'another player cannot spend the ruling');
select pg_temp.act(2);
select is(public.take_next_roll_effects('14370000-0000-4000-8000-0000000000e1', array[(select id from the_ruling)]), array[(select id from the_ruling)],
  'the player''s roll spends it and learns it did');
select is(public.take_next_roll_effects('14370000-0000-4000-8000-0000000000e1', array[(select id from the_ruling)]), '{}'::uuid[],
  'a second claim of the same grant gets nothing (a second tab lost the race)');

-- what every roll reads, and the shape the column accepts (as the owner: the trigger would ignore a player's write)
select pg_temp.act(1);
select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e1', 'advantage', 'next_roll', null);
reset role;
select is((select r ->> 'once_for' from jsonb_array_elements(private.member_rule_effects('14370000-0000-4000-8000-0000000000e1')) r where r ->> 'source' = 'dm'),
  '14370000-0000-4000-8000-0000000000e1', 'a next-roll ruling names the character whose claim it needs');
select is((select r ->> 'reason' from jsonb_array_elements(private.member_rule_effects('14370000-0000-4000-8000-0000000000e1')) r where r ->> 'source' = 'dm'),
  null, 'and carries its (absent) reason');
update public.party_members set active_effects = '[{"id":"14370000-0000-4000-8000-0000000000b2","label":"DM''s ruling","source":"dm","reason":"Slippery","ends":"dismissed","effects":[{"kind":"d20_mode","test":{"roll":"any"},"mode":"disadvantage"}]}]'::jsonb
 where id = '14370000-0000-4000-8000-0000000000e1';
select is((select (r ->> 'once_for' is null)::text || '/' || (r ->> 'reason') from jsonb_array_elements(private.member_rule_effects('14370000-0000-4000-8000-0000000000e1')) r where r ->> 'source' = 'dm'),
  'true/Slippery', 'a standing ruling has no claim to win (once_for is null) but keeps its reason');
select throws_ok($$ update public.party_members set active_effects = '[{"id":"14370000-0000-4000-8000-0000000000b3","label":"x","source":"player","ends":"dismissed","effects":[]}]'::jsonb where id = '14370000-0000-4000-8000-0000000000e1' $$,
  '23514', null, 'the column refuses a source other than the DM');
select throws_ok(format($$ update public.party_members set active_effects = '[{"id":"14370000-0000-4000-8000-0000000000b4","label":"x","source":"dm","reason":"%s","ends":"dismissed","effects":[]}]'::jsonb where id = '14370000-0000-4000-8000-0000000000e1' $$, repeat('x', 121)),
  '23514', null, 'nor a reason longer than 120 characters');
-- only a next-roll grant is spent by a roll: a standing ruling named in a claim stays
set local role authenticated;
select pg_temp.act(2);
select is(public.take_next_roll_effects('14370000-0000-4000-8000-0000000000e1', array['14370000-0000-4000-8000-0000000000b2'::uuid]), '{}'::uuid[], 'a player''s claim cannot spend a ruling that stands until removed');

-- a ruling does not follow the character out of the campaign
reset role;
insert into public.campaigns (id, user_id, name, game_system) values
  ('14370000-0000-4000-8000-0000000000c3', '14370000-0000-4000-8000-000000000004', 'Rulings c3', 'dnd5e-2024');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, player_name, ruleset) values
  ('14370000-0000-4000-8000-0000000000e3', '14370000-0000-4000-8000-000000000004', '14370000-0000-4000-8000-000000000004', '14370000-0000-4000-8000-0000000000c3', 'Pm three', 'x', '2024');
-- (a new character starts with nothing on it, so the entries are written after)
update public.party_members set active_effects = '[{"id":"14370000-0000-4000-8000-0000000000b6","label":"DM''s ruling","source":"dm","ends":"dismissed","effects":[{"mode":"advantage"}]},{"id":"14370000-0000-4000-8000-0000000000b7","label":"Quick Feet","ends":"short_rest","effects":[{"mode":"spell"}]}]' where id = '14370000-0000-4000-8000-0000000000e3';
delete from public.campaigns where id = '14370000-0000-4000-8000-0000000000c3';
select is((select count(*) from public.party_members where id = '14370000-0000-4000-8000-0000000000e3'), 1::bigint, 'the character outlives its campaign');
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e3'), 'spell:short_rest:-:spell', 'deleting the campaign takes its ruling off the character and leaves the spell');
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.party_members set campaign_id = '14370000-0000-4000-8000-0000000000c1' where id = '14370000-0000-4000-8000-0000000000e3';
update public.party_members set active_effects = '[{"id":"14370000-0000-4000-8000-0000000000b8","label":"DM''s ruling","source":"dm","ends":"dismissed","effects":[{"mode":"advantage"}]}]' where id = '14370000-0000-4000-8000-0000000000e3';
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e3'), 'dm:dismissed:-:advantage', 'a ruling written with the character in its campaign stays');
update public.party_members set campaign_id = '14370000-0000-4000-8000-0000000000c2' where id = '14370000-0000-4000-8000-0000000000e3';
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e3'), 'none', 'moving the character to another campaign takes the ruling off');
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.party_members set campaign_id = '14370000-0000-4000-8000-0000000000c1' where id = '14370000-0000-4000-8000-0000000000e3';
update public.party_members set active_effects = '[{"id":"14370000-0000-4000-8000-0000000000b9","label":"DM''s ruling","source":"dm","ends":"dismissed","effects":[{"mode":"advantage"}]}]' where id = '14370000-0000-4000-8000-0000000000e3';
set local role authenticated;
select pg_temp.act(4);
select public.detach_party_member_from_campaign('14370000-0000-4000-8000-0000000000e3');
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e3'), 'none', 'a player who takes their character out of the campaign leaves the ruling behind');

-- One trigger guards the column, the definers' rule first: a signed-in write that moves the character and rewrites the column
-- in the same statement has its column write put back, and only then are the rulings dropped. Bug caught: the two guards as
-- separate triggers ran alphabetically, the drop first, so putting back the old column brought the dropped ruling back.
reset role;
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.party_members set campaign_id = '14370000-0000-4000-8000-0000000000c1' where id = '14370000-0000-4000-8000-0000000000e3';
update public.party_members set active_effects = '[{"id":"14370000-0000-4000-8000-0000000000ba","label":"DM''s ruling","source":"dm","ends":"dismissed","effects":[{"mode":"advantage"}]}]' where id = '14370000-0000-4000-8000-0000000000e3';
set local role authenticated;
select pg_temp.act(4);
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.party_members
   set campaign_id = '14370000-0000-4000-8000-0000000000c2',
       active_effects = '[{"id":"14370000-0000-4000-8000-0000000000bb","label":"DM''s ruling","source":"dm","ends":"dismissed","effects":[{"mode":"advantage"}]}]'
 where id = '14370000-0000-4000-8000-0000000000e3';
reset role;
select is((select campaign_id from public.party_members where id = '14370000-0000-4000-8000-0000000000e3'), '14370000-0000-4000-8000-0000000000c2'::uuid, 'the owner moved the character');
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e3'), 'none', 'and neither the old ruling nor the one written beside the move came with it');

-- spend_next_roll_effects: the fight server's door, service role only
select pg_temp.act(1);
set local role authenticated;
select public.grant_roll_ruling('14370000-0000-4000-8000-0000000000e2', 'disadvantage', 'next_roll', 'Mud');
reset role;
create temporary table served as select pg_temp.one_id('14370000-0000-4000-8000-0000000000e2') as id;
grant select on served to authenticated, service_role;
set local role authenticated;
select pg_temp.act(1);
select ok(not has_function_privilege('authenticated', 'public.spend_next_roll_effects(uuid,uuid[])', 'execute'), 'a signed-in role may not execute the server''s door');
select ok(not has_function_privilege('authenticated', 'private.take_next_roll_effects_core(uuid,uuid[])', 'execute'), 'nor the spending core behind both doors');
select throws_ok($$ select public.spend_next_roll_effects('14370000-0000-4000-8000-0000000000e2', array[(select id from served)]) $$,
  '42501', null, 'a signed-in caller, even the DM, cannot use the server''s door');
reset role;
set local role service_role;
select is(public.spend_next_roll_effects('14370000-0000-4000-8000-0000000000e2', array[(select id from served)]), array[(select id from served)],
  'the fight server spends the ruling its roll counted');
select is(public.spend_next_roll_effects('14370000-0000-4000-8000-0000000000e2', array[(select id from served)]), '{}'::uuid[],
  'and a retried write spends nothing twice');
reset role;
select is(pg_temp.held('14370000-0000-4000-8000-0000000000e2'), 'none', 'the ruling is gone from the character');

select * from finish();
rollback;
