begin;
-- #1383: a fight in a room the party has not been shown still opens on its site's shared map for the players.
-- get_player_encounter_state names the STRUCTURE of the battle place (type and parent id), nothing else, so the
-- player's map can find the site by id; get_player_visible_locations stays as narrow as before (no room row).
set constraints all immediate;

create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('13830000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'i1383-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('13830000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'i1383-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('13830000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'i1383-outsider@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name)
values ('13830000-0000-4000-8000-000000000010', '13830000-0000-4000-8000-000000000001', 'Unlisted room');

insert into public.campaign_members (campaign_id, user_id, role, display_name)
values ('13830000-0000-4000-8000-000000000010', '13830000-0000-4000-8000-000000000002', 'player', 'Player');

-- The site's map is shared; the room, and a sibling room nobody fights in, are listed for nobody and share nothing.
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, map_url, is_map_shared, audience)
values
  ('13830000-0000-4000-8000-000000000060', '13830000-0000-4000-8000-000000000001', '13830000-0000-4000-8000-000000000010', 'Old Keep', 'dungeon', null, 'https://example.invalid/keep.webp', true, 'nobody');
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, audience)
values
  ('13830000-0000-4000-8000-000000000061', '13830000-0000-4000-8000-000000000001', '13830000-0000-4000-8000-000000000010', 'Secret Vault', 'room', '13830000-0000-4000-8000-000000000060', 'nobody'),
  ('13830000-0000-4000-8000-000000000062', '13830000-0000-4000-8000-000000000001', '13830000-0000-4000-8000-000000000010', 'Other Vault', 'room', '13830000-0000-4000-8000-000000000060', 'nobody');

insert into public.encounters (id, user_id, campaign_id, name, location_id)
values ('13830000-0000-4000-8000-000000000020', '13830000-0000-4000-8000-000000000001', '13830000-0000-4000-8000-000000000010', 'Vault fight', '13830000-0000-4000-8000-000000000061');

set local role authenticated;
select set_config('request.jwt.claim.sub', '13830000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- Before the fight: no state, so no structure, and the site's map is not readable by id either.
select is(
  (select count(*)::integer from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  0, 'before the fight the state, and with it the structure, is not available');
select is(
  (select count(*)::integer from public.get_player_visible_locations(null, '13830000-0000-4000-8000-000000000060')),
  0, 'before the fight the site is not readable by id');

reset role;
-- Players are in a fight only while a session is open (#1437).
insert into public.campaign_sessions (campaign_id, user_id, started_at)
values ('13830000-0000-4000-8000-000000000010', '13830000-0000-4000-8000-000000000001', now());
insert into public.encounter_state (encounter_id, campaign_id, user_id, is_running, combatants_live, started_at, events_fired)
values ('13830000-0000-4000-8000-000000000020', '13830000-0000-4000-8000-000000000010', '13830000-0000-4000-8000-000000000001', true, '[]'::jsonb, now(),
        '["ev-1", "rule:morale:half:goblin-2"]'::jsonb);
set local role authenticated;
select set_config('request.jwt.claim.sub', '13830000-0000-4000-8000-000000000002', true);

-- Bug caught: the built-in rules' memory sent to players, telling that a creature they may not see fell below half its hit points.
select is(
  (select events_fired from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  '["ev-1"]'::jsonb, 'a player is told which events fired, and nothing of what the rules remember');
select is(
  (select location_type from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  'room', 'during the fight a member is given the battle place''s type');
select is(
  (select location_parent_id from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  '13830000-0000-4000-8000-000000000060'::uuid, 'and its parent id');
select is(
  (select location_id from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  '13830000-0000-4000-8000-000000000061'::uuid, 'positive control: the state still names the battle place (existing column kept)');
select is(
  (select map_url from public.get_player_visible_locations(null, '13830000-0000-4000-8000-000000000060')),
  'https://example.invalid/keep.webp', 'the site is readable by id with its shared map while the fight runs');
select is(
  (select count(*)::integer from public.get_player_visible_locations(null, '13830000-0000-4000-8000-000000000061')),
  0, 'the room itself is still withheld by id (its name and notes stay home)');
select is(
  (select count(*)::integer from public.get_player_visible_locations('13830000-0000-4000-8000-000000000010') where id in ('13830000-0000-4000-8000-000000000061', '13830000-0000-4000-8000-000000000062', '13830000-0000-4000-8000-000000000060')),
  0, 'and no unlisted place is in the list');
select is(
  (select count(*)::integer from public.get_player_visible_locations(null, '13830000-0000-4000-8000-000000000062')),
  0, 'a sibling room nobody fights in is withheld too');

-- A fight with no place at all carries no structure.
reset role;
update public.encounters set location_id = null where id = '13830000-0000-4000-8000-000000000020';
set local role authenticated;
select set_config('request.jwt.claim.sub', '13830000-0000-4000-8000-000000000002', true);
select is(
  (select (location_type is null and location_parent_id is null) from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  true, 'a fight with no place has no structure');
reset role;
update public.encounters set location_id = '13830000-0000-4000-8000-000000000061' where id = '13830000-0000-4000-8000-000000000020';
set local role authenticated;

-- A non-member gets nothing, not even the structure.
select set_config('request.jwt.claim.sub', '13830000-0000-4000-8000-000000000003', true);
select is(
  (select count(*)::integer from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  0, 'a non-member is given no state, so no structure');
select is(
  (select count(*)::integer from public.get_player_visible_locations(null, '13830000-0000-4000-8000-000000000060')),
  0, 'and cannot read the site by id');

-- After the fight ends neither is available to the player again.
reset role;
update public.encounter_state set is_running = false, ended_at = now() where encounter_id = '13830000-0000-4000-8000-000000000020';
set local role authenticated;
select set_config('request.jwt.claim.sub', '13830000-0000-4000-8000-000000000002', true);
select is(
  (select count(*)::integer from public.get_player_encounter_state('13830000-0000-4000-8000-000000000010')),
  0, 'after the fight the structure is gone');
select is(
  (select count(*)::integer from public.get_player_visible_locations(null, '13830000-0000-4000-8000-000000000060')),
  0, 'and the site is withheld again');

select * from finish();
rollback;
