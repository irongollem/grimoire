begin;

create extension if not exists pgtap with schema extensions;
select plan(154);

-- #1292 PR 2c: the refusals and positive controls of the six decisions that resolved the readers' disagreements.
-- audience_matrix.test.sql pins who sees what; this file pins what each decision refuses, with the call it must still
-- allow beside it, so a refusal that goes missing (or a guard that refuses everyone) fails here:
--   1. one reader rule: a DM with no character reads nothing on a player read; a DM seated at a character reads as it
--   2. play-as: a non-DM that names a character is refused (42501) on every read that takes one, the DM's own
--      character is read as, a character of another campaign is refused (22023)
--   3. handouts and NPC memories take the same argument; the caller-supplied member id is gone
--   4. the place path: a person met through a place is one the player may rate
--   5. a battle map outside the audience is readable only while a fight is live on it
--   6. a member with no character reads no party-wide discovery
--
-- One campaign (the Kind Country), readers: DM (no seat) · ds (a second DM seated at Hob, a character no player owns)
-- · A (Tansy) · B (Bram) · seatless (a member with no character) · stranger · and the other campaign's DM with a character.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292c000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'decisions-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'decisions-a@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'decisions-b@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'decisions-seatless@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'decisions-stranger@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'decisions-ds@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'decisions-dm2@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f001', 'The Kind Country', 'dnd5e-2014'),
  ('1292c000-0000-4000-8000-000000000101', '1292c000-0000-4000-8000-00000000f007', 'Elsewhere', 'dnd5e-2014');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292c000-0000-4000-8000-000000000102', '1292c000-0000-4000-8000-00000000f002', '1292c000-0000-4000-8000-00000000f002', '1292c000-0000-4000-8000-000000000100', 'Tansy', '2014'),
  ('1292c000-0000-4000-8000-000000000103', '1292c000-0000-4000-8000-00000000f003', '1292c000-0000-4000-8000-00000000f003', '1292c000-0000-4000-8000-000000000100', 'Bram', '2014'),
  ('1292c000-0000-4000-8000-000000000104', '1292c000-0000-4000-8000-00000000f001', null, '1292c000-0000-4000-8000-000000000100', 'Hob', '2014'),
  ('1292c000-0000-4000-8000-000000000105', '1292c000-0000-4000-8000-00000000f007', null, '1292c000-0000-4000-8000-000000000101', 'Zed', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f006', 'dm', 'dmseat', '1292c000-0000-4000-8000-000000000104'),
  ('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f002', 'player', 'A', '1292c000-0000-4000-8000-000000000102'),
  ('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f003', 'player', 'B', '1292c000-0000-4000-8000-000000000103'),
  ('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f004', 'player', 'seatless', null),
  ('1292c000-0000-4000-8000-000000000101', '1292c000-0000-4000-8000-00000000f007', 'dm', 'Other DM', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Things shared with Tansy, with Hob, and with nobody.
insert into public.notes (id, user_id, campaign_id, title, player_visible_to) values
  ('1292c000-0000-4000-8000-000000000106', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'note-A', array['1292c000-0000-4000-8000-000000000102']::uuid[]),
  ('1292c000-0000-4000-8000-000000000107', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'note-H', array['1292c000-0000-4000-8000-000000000104']::uuid[]),
  ('1292c000-0000-4000-8000-000000000108', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'note-nobody', '{}'::uuid[]);
insert into public.factions (id, user_id, campaign_id, name, faction_type, player_visible_to) values
  ('1292c000-0000-4000-8000-000000000109', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'faction-A', 'House', array['1292c000-0000-4000-8000-000000000102']::uuid[]),
  ('1292c000-0000-4000-8000-00000000010a', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'faction-H', 'Guild', array['1292c000-0000-4000-8000-000000000104']::uuid[]);
insert into public.locations (id, user_id, campaign_id, name, location_type, is_npcs_shared, player_visible_to) values
  ('1292c000-0000-4000-8000-00000000010b', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'place-A', 'town', true, array['1292c000-0000-4000-8000-000000000102']::uuid[]);
insert into public.npcs (id, user_id, campaign_id, name, player_visible_fields, location_id, player_visible_to) values
  ('1292c000-0000-4000-8000-00000000010c', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'npc-A', array['name'], null, array['1292c000-0000-4000-8000-000000000102']::uuid[]),
  ('1292c000-0000-4000-8000-00000000010d', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'npc-via-place', array['name'], '1292c000-0000-4000-8000-00000000010b', '{}'::uuid[]),
  ('1292c000-0000-4000-8000-00000000010e', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'npc-nobody', array['name'], null, '{}'::uuid[]);
insert into public.scriptorium_documents (id, user_id, campaign_id, title, player_visible_to) values
  ('1292c000-0000-4000-8000-00000000010f', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'doc-A', array['1292c000-0000-4000-8000-000000000102']::uuid[]),
  ('1292c000-0000-4000-8000-000000000110', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'doc-nobody', '{}'::uuid[]);
insert into public.npc_memories (id, campaign_id, npc_id, kind, body, player_visible_to) values
  ('1292c000-0000-4000-8000-000000000111', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000010c', 'learned', 'mem-A', array['1292c000-0000-4000-8000-000000000102']::uuid[]),
  ('1292c000-0000-4000-8000-000000000112', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000010c', 'learned', 'mem-nobody', '{}'::uuid[]);
insert into public.canon_entries (id, campaign_id, user_id, part, knowledge, title) values
  ('1292c000-0000-4000-8000-000000000113', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f001', 'truth', 'all', 'truth-all');
insert into public.quests (id, user_id, campaign_id, title, status) values ('1292c000-0000-4000-8000-000000000114', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'quest-null', 'active');
insert into public.quest_beats (id, quest_id, campaign_id, title, visibility, visible_to) values
  ('1292c000-0000-4000-8000-000000000115', '1292c000-0000-4000-8000-000000000114', '1292c000-0000-4000-8000-000000000100', 'beat-null', 'revealed', null);
insert into public.puzzle_rooms (id, user_id, campaign_id, name, player_visible_to) values ('1292c000-0000-4000-8000-000000000116', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'puzzle-A', array['1292c000-0000-4000-8000-000000000102']::uuid[]);
-- A party-wide discovery: visible_to NULL means every character.
insert into public.monsters (id, user_id, name) values ('1292c000-0000-4000-8000-000000000117', '1292c000-0000-4000-8000-00000000f001', 'monster-null');
insert into public.discovered_monsters (id, campaign_id, monster_id, visible_to) values ('1292c000-0000-4000-8000-000000000118', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000117', null);
-- A battle map shared by its flag only, a site holding one room, and a map elsewhere that no fight is on.
insert into public.locations (id, user_id, campaign_id, name, location_type, is_map_shared, is_battle_map, map_url, player_visible_to) values
  ('1292c000-0000-4000-8000-000000000119', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'battle-map', 'dungeon', true, true, 'https://example.invalid/battle.webp', '{}'::uuid[]),
  ('1292c000-0000-4000-8000-00000000011a', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'site-mapshared', 'dungeon', true, false, 'https://example.invalid/site.webp', '{}'::uuid[]),
  ('1292c000-0000-4000-8000-00000000011b', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'quiet-map', 'dungeon', true, true, 'https://example.invalid/quiet.webp', '{}'::uuid[]);
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id) values ('1292c000-0000-4000-8000-00000000011c', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'room-of-site', 'room', '1292c000-0000-4000-8000-00000000011a');
insert into public.location_map_regions (user_id, site_location_id, space_location_id, cells, label, sort_order) values ('1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-00000000011a', '1292c000-0000-4000-8000-00000000011c', '["0,0"]'::jsonb, 'room-of-site', 1);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_user), true);
$$;
-- The sqlstate a statement raises, or 'ok' when it runs.
create function pg_temp.raises(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
-- The sorted values of a one-column query, or 'ERR <sqlstate>'.
create function pg_temp.seen(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select coalesce(string_agg(t.x::text, '','' order by t.x::text), '''') from (%s) t(x)', p_sql) into v;
  return v;
exception when others then
  return 'ERR ' || sqlstate;
end $$;

-- Every read that takes a play-as argument, as the statement a caller would write ({c} campaign, {pa} character).
-- foreign_code: what naming another campaign's character raises (22023 when the call names the campaign; reads that find
-- the campaign from the character or the place raise 42501, the caller not being that campaign's DM).
create temp table reads (name text primary key, sql text not null, foreign_code text not null default '22023');
insert into reads (name, sql) values
  ('get_player_visible_npcs', $$select * from public.get_player_visible_npcs('{c}', null, '{pa}')$$),
  ('get_player_visible_factions', $$select * from public.get_player_visible_factions('{c}', '{pa}')$$),
  ('get_player_visible_kin', $$select public.get_player_visible_kin('{c}', '{pa}')$$),
  ('get_player_visible_notes', $$select * from public.get_player_visible_notes('{c}', '{pa}')$$),
  ('get_player_canon', $$select * from public.get_player_canon('{c}', '{pa}')$$),
  ('get_player_lore_passages', $$select * from public.get_player_lore_passages('{c}', '{pa}')$$),
  ('get_player_common_beliefs', $$select * from public.get_player_common_beliefs('{c}', '{pa}')$$),
  ('get_player_roads', $$select * from public.get_player_roads('{c}', '{pa}')$$),
  ('get_player_world_ties', $$select * from public.get_player_world_ties('{c}', '{pa}')$$),
  ('get_player_connections', $$select * from public.get_player_connections('{c}', 'party_member', '1292c000-0000-4000-8000-000000000102', '{pa}')$$),
  ('get_my_unread', $$select * from public.get_my_unread('{c}', '{pa}')$$),
  ('get_player_visible_quests', $$select * from public.get_player_visible_quests('{c}', null, '{pa}')$$),
  ('get_player_visible_puzzles', $$select * from public.get_player_visible_puzzles('{c}', null, '{pa}')$$),
  ('get_player_visible_quest_beats', $$select * from public.get_player_visible_quest_beats('{c}', null, '{pa}')$$),
  ('get_player_visible_site_state', $$select public.get_player_visible_site_state('1292c000-0000-4000-8000-00000000011a', '{pa}')$$),
  ('get_player_handouts', $$select * from public.get_player_handouts('{c}', '{pa}')$$),
  ('get_player_npc_memories', $$select * from public.get_player_npc_memories('1292c000-0000-4000-8000-00000000010c', '{pa}')$$),
  ('get_player_visible_locations', $$select * from public.get_player_visible_locations('{c}', null, '{pa}')$$),
  ('get_player_visible_monsters', $$select * from public.get_player_visible_monsters('{c}', '{pa}')$$),
  ('get_player_notice_boards', $$select public.get_player_notice_boards('{c}', '{pa}')$$),
  ('get_player_book_nook', $$select * from public.get_player_book_nook('1292c000-0000-4000-8000-00000000010b', '{pa}')$$),
  ('get_player_handout', $$select public.get_player_handout('1292c000-0000-4000-8000-00000000010f', null, '{pa}')$$);
insert into reads (name, sql, foreign_code) values
  ('get_player_visible_items', $$select * from public.get_player_visible_items('{pa}')$$, '42501'),
  ('get_player_visible_mini', $$select * from public.get_player_visible_mini('npcs', '1292c000-0000-4000-8000-00000000010c', '{pa}')$$, '42501');
grant select on reads to authenticated;

set local role authenticated;

-- ── Decision 1: one reader rule ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f001');
select is(pg_temp.seen($q$select title from public.get_player_visible_notes('1292c000-0000-4000-8000-000000000100')$q$), '',
  'a DM with no seat and no character to play reads no note on a player read (fails if the DM branch that lists anything shared with anyone returns)');
select is(pg_temp.seen($q$select name from public.get_player_visible_npcs('1292c000-0000-4000-8000-000000000100')$q$), '',
  'a DM with no seat reads no NPC on a player read');
select is(pg_temp.seen($q$select name from public.get_player_visible_factions('1292c000-0000-4000-8000-000000000100')$q$), '',
  'a DM with no seat reads no faction on a player read');
select is(pg_temp.seen($q$select title from public.get_player_visible_notes('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000102')$q$), 'note-A',
  'positive control: the same DM playing Tansy reads what is shared with Tansy');
select is(pg_temp.seen($q$select name from public.get_player_visible_npcs('1292c000-0000-4000-8000-000000000100', null, '1292c000-0000-4000-8000-000000000102')$q$), 'npc-A,npc-via-place',
  'positive control: playing Tansy reads her NPCs, the one met through a place included');
select is(pg_temp.raises($q$select public.get_player_handout('1292c000-0000-4000-8000-00000000010f')$q$), '42501',
  'a DM with no seat does not open a handout through the player read, shared or not (fails if the DM bypass returns)');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100')$q$), '',
  'a DM with no seat reads no place on a player read');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', null, '1292c000-0000-4000-8000-000000000102')$q$), 'place-A',
  'positive control: playing Tansy reads her places, the same as her player does');
select is(pg_temp.raises($q$select public.get_player_handout('1292c000-0000-4000-8000-00000000010f', null, '1292c000-0000-4000-8000-000000000102')$q$), 'ok',
  'positive control: playing Tansy opens the handout shared with her');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f006');
select is(pg_temp.raises($q$select public.get_player_handout('1292c000-0000-4000-8000-00000000010f')$q$), '42501',
  'a DM seated at Hob does not open a handout shared with Tansy: they read as Hob');
select is(pg_temp.seen($q$select title from public.get_player_visible_notes('1292c000-0000-4000-8000-000000000100')$q$), 'note-H',
  'a DM seated at Hob reads as Hob: the note shared with Hob, not the one shared with Tansy (fails if a seated DM reads as the DM)');
select is(pg_temp.seen($q$select name from public.get_player_visible_factions('1292c000-0000-4000-8000-000000000100')$q$), 'faction-H',
  'a DM seated at Hob reads the faction shared with Hob and not the one shared with Tansy');
select is(private.faction_is_visible_to_caller('1292c000-0000-4000-8000-00000000010a'), true,
  'the faction helper reads a DM''s seat (fails if the role = player test returns)');
select is(private.faction_is_visible_to_caller('1292c000-0000-4000-8000-000000000109'), false,
  'and still refuses a faction shared with someone else');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.raises($q$select public.get_player_handout('1292c000-0000-4000-8000-00000000010f')$q$), 'ok',
  'positive control: Tansy opens the handout shared with her');
select throws_ok($$ select * from public.get_player_visible_items('1292c000-0000-4000-8000-000000000102') $$, '42501', null,
  'a player naming a character on the items read is refused (the registry holds every read of this kind to a refusal test)');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select title from public.get_player_canon('1292c000-0000-4000-8000-000000000100')$q$), '',
  'a member with no character reads no canon (the truth known to all is the positive control below)');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select title from public.get_player_canon('1292c000-0000-4000-8000-000000000100')$q$), 'truth-all',
  'positive control: Tansy reads the truth known to all');

-- ── Decision 2: play-as ─────────────────────────────────────────────────────────────────────────────────────────
-- Tansy names her own character: refused on every read that takes the argument.
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.raises(replace(replace(r.sql, '{c}', '1292c000-0000-4000-8000-000000000100'), '{pa}', '1292c000-0000-4000-8000-000000000102')), '42501',
          r.name || ': a player naming a character, their own included, is refused')
  from reads r order by r.name;
-- The DM naming a character of the campaign reads as it.
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f001');
select is(pg_temp.raises(replace(replace(r.sql, '{c}', '1292c000-0000-4000-8000-000000000100'), '{pa}', '1292c000-0000-4000-8000-000000000102')), 'ok',
          r.name || ': positive control, the campaign''s DM plays a character')
  from reads r order by r.name;
-- ...but not a character of another campaign (22023).
select is(pg_temp.raises(replace(replace(r.sql, '{c}', '1292c000-0000-4000-8000-000000000100'), '{pa}', '1292c000-0000-4000-8000-000000000105')), r.foreign_code,
          r.name || ': the DM cannot play a character of another campaign')
  from reads r order by r.name;
-- Another campaign's DM is not this campaign's DM.
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f007');
select is(pg_temp.raises(replace(replace(r.sql, '{c}', '1292c000-0000-4000-8000-000000000100'), '{pa}', '1292c000-0000-4000-8000-000000000102')),
          case when r.name = 'get_player_npc_memories' then 'P0001' else '42501' end,
          r.name || ': another campaign''s DM naming a character is refused'
            || case when r.name = 'get_player_npc_memories' then ' (as a stranger: the one message that also covers a missing NPC)' else '' end)
  from reads r order by r.name;
-- A seated DM still plays someone else when asked to.
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f006');
select is(pg_temp.seen($q$select title from public.get_player_visible_notes('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000102')$q$), 'note-A',
  'positive control: a DM seated at Hob who names Tansy reads as Tansy, not as Hob');

-- ── Decision 3: handouts and NPC memories name no member id ────────────────────────────────────────────────────
select is((select (proargnames)[1:2]::text from pg_proc where oid = 'public.get_player_handouts(uuid, uuid)'::regprocedure),
          '{p_campaign_id,p_play_as_member_id}', 'get_player_handouts takes the play-as argument, not a member id');
select is((select (proargnames)[1:2]::text from pg_proc where oid = 'public.get_player_npc_memories(uuid, uuid)'::regprocedure),
          '{p_npc_id,p_play_as_member_id}', 'get_player_npc_memories takes the play-as argument, not a member id');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select title from public.get_player_handouts('1292c000-0000-4000-8000-000000000100')$q$), 'doc-A',
  'positive control: Tansy lists her handouts naming no one');
select is(pg_temp.seen($q$select body from public.get_player_npc_memories('1292c000-0000-4000-8000-00000000010c')$q$), 'mem-A',
  'positive control: Tansy reads what the NPC told her, naming no one');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f003');
select is(pg_temp.seen($q$select title from public.get_player_handouts('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000102')$q$), 'ERR 42501',
  'Bram naming Tansy''s character for her handouts is refused (fails if a caller may name a member id)');
select is(pg_temp.seen($q$select body from public.get_player_npc_memories('1292c000-0000-4000-8000-00000000010c', '1292c000-0000-4000-8000-000000000102')$q$), 'ERR 42501',
  'Bram naming Tansy''s character for her NPC memories is refused');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select title from public.get_player_handouts('1292c000-0000-4000-8000-000000000100')$q$), 'ERR 42501',
  'a member with no seat, naming no one, is refused a handout list');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f005');
select is(pg_temp.seen($q$select body from public.get_player_npc_memories('1292c000-0000-4000-8000-00000000010c')$q$), 'ERR P0001',
  'a stranger is refused NPC memories with the one message that also covers a missing NPC');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f001');
select is(pg_temp.seen($q$select title from public.get_player_handouts('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000102')$q$), 'doc-A',
  'positive control: the DM playing Tansy lists her handouts');
select is(pg_temp.seen($q$select title from public.get_player_handouts('1292c000-0000-4000-8000-000000000100')$q$), '',
  'the DM playing no one lists no handout');
select is(pg_temp.seen($q$select body from public.get_player_npc_memories('1292c000-0000-4000-8000-00000000010c', '1292c000-0000-4000-8000-000000000102')$q$), 'mem-A',
  'positive control: the DM playing Tansy reads what the NPC told her');
select is(pg_temp.raises($q$select * from public.get_player_book_nook('1292c000-0000-4000-8000-0000000fffff', '1292c000-0000-4000-8000-000000000102')$q$), 'ok',
  'a DM playing a character asks for the nook of a place that does not exist and gets nothing, not a refusal (fails if reader_of runs against a null campaign)');
select is(pg_temp.raises($q$select public.get_player_visible_site_state('1292c000-0000-4000-8000-0000000fffff', '1292c000-0000-4000-8000-000000000102')$q$), 'ok',
  'and the same for the plan state of a place that does not exist');

-- ── Decision 4: the place path ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.raises($q$insert into public.player_npc_ratings (user_id, campaign_id, npc_id, rating) values ('1292c000-0000-4000-8000-00000000f002', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000010c', 4)$q$), 'ok',
  'positive control: Tansy rates an NPC shared with her');
select is(pg_temp.raises($q$insert into public.player_npc_ratings (user_id, campaign_id, npc_id, rating) values ('1292c000-0000-4000-8000-00000000f002', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000010d', 5)$q$), 'ok',
  'Tansy rates a person she meets through a place that shares its people with her (fails if the helper skips the place path)');
select is(pg_temp.raises($q$insert into public.player_npc_ratings (user_id, campaign_id, npc_id, rating) values ('1292c000-0000-4000-8000-00000000f002', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000010e', 3)$q$), '42501',
  'and is refused one shared with nobody');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f003');
select is(pg_temp.raises($q$insert into public.player_npc_ratings (user_id, campaign_id, npc_id, rating) values ('1292c000-0000-4000-8000-00000000f003', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000010d', 2)$q$), '42501',
  'Bram, to whom the place shares nothing, cannot rate the person met there');

-- ── Decision 5: a battle map is readable while it is live ───────────────────────────────────────────────────────
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000010b')$q$), 'place-A',
  'positive control: a place in the reader''s audience is read by id');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000119')$q$), '',
  'a battle map shared by its flag alone, with no fight on it, is not read (fails if the map flag opens it)');
reset role;
insert into public.encounters (id, user_id, name, campaign_id, location_id) values
  ('1292c000-0000-4000-8000-00000000011d', '1292c000-0000-4000-8000-00000000f001', 'The Ferry', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000119'),
  ('1292c000-0000-4000-8000-00000000011e', '1292c000-0000-4000-8000-00000000f001', 'The Cellar', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000011c');
insert into public.encounter_state (encounter_id, campaign_id, user_id, is_running) values ('1292c000-0000-4000-8000-00000000011d', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f001', false);
select is(private.place_is_live('1292c000-0000-4000-8000-000000000119'), false, 'a fight that has not started does not make its place live');
update public.encounter_state set is_running = true where encounter_id = '1292c000-0000-4000-8000-00000000011d';
select is(private.place_is_live('1292c000-0000-4000-8000-000000000119'), true, 'a running fight makes the place it is anchored in live');
select is(private.place_is_live('1292c000-0000-4000-8000-00000000011b'), false, 'and no other place');
select is(private.place_is_live(null), false, 'place_is_live is total: no place is not live');
set local role authenticated;
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000119')$q$), 'battle-map',
  'while a fight is running on it, the battle map is read by id');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000011b')$q$), '',
  'a map with no fight on it is still not read, with a fight running elsewhere');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100')$q$), 'place-A',
  'and the list never held it: only the audience lists');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f005');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000119')$q$), '',
  'a stranger reads no map, live or not');
reset role;
update public.encounter_state set is_running = false, ended_at = now() where encounter_id = '1292c000-0000-4000-8000-00000000011d';
set local role authenticated;
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-000000000119')$q$), '',
  'once the fight has ended the map closes again');
reset role;
insert into public.encounter_state (encounter_id, campaign_id, user_id, is_running) values ('1292c000-0000-4000-8000-00000000011e', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f001', true);
select is(private.place_is_live('1292c000-0000-4000-8000-00000000011a'), true, 'a fight in a room makes its site live: the room plays on the site''s plan');
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id) values
  ('1292c000-0000-4000-8000-0000000001a1', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'floor-of-quiet', 'dungeon', '1292c000-0000-4000-8000-00000000011b');
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id) values
  ('1292c000-0000-4000-8000-0000000001a2', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000100', 'room-of-floor', 'room', '1292c000-0000-4000-8000-0000000001a1');
insert into public.encounters (id, user_id, name, campaign_id, location_id) values ('1292c000-0000-4000-8000-0000000001a3', '1292c000-0000-4000-8000-00000000f001', 'The Deep Room', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-0000000001a2');
insert into public.encounter_state (encounter_id, campaign_id, user_id, is_running) values ('1292c000-0000-4000-8000-0000000001a3', '1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000f001', true);
select is(private.place_is_live('1292c000-0000-4000-8000-00000000011b'), true, 'a fight in a room of a floor makes the site live two levels up (fails if only the anchor''s direct parent counts)');
set local role authenticated;
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000100', '1292c000-0000-4000-8000-00000000011a')$q$), 'site-mapshared',
  'while a fight runs in a room, the site that holds its plan is read by id');

-- ── Decision 6: a member with no character reads no party-wide discovery ───────────────────────────────────────
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select name from public.get_player_visible_monsters('1292c000-0000-4000-8000-000000000100')$q$), 'monster-null',
  'positive control: a character reads what the whole party discovered');
select is(pg_temp.seen($q$select id from public.discovered_monsters where campaign_id = '1292c000-0000-4000-8000-000000000100'$q$), '1292c000-0000-4000-8000-000000000118',
  'positive control: a character selects the party-wide discovery row');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select name from public.get_player_visible_monsters('1292c000-0000-4000-8000-000000000100')$q$), '',
  'a member with no character reads no party-wide discovery (fails if "everyone" includes nobody)');
select is(pg_temp.seen($q$select id from public.discovered_monsters where campaign_id = '1292c000-0000-4000-8000-000000000100'$q$), '',
  'and selects none of its rows');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f001');
select is(pg_temp.seen($q$select name from public.get_player_visible_monsters('1292c000-0000-4000-8000-000000000100')$q$), '',
  'a DM with no character reads none through the player read');
select is(pg_temp.seen($q$select id from public.discovered_monsters where campaign_id = '1292c000-0000-4000-8000-000000000100'$q$), '1292c000-0000-4000-8000-000000000118',
  'positive control: the DM''s own screen (the table) still lists it');
reset role;
select is(private.in_audience(true, null, null), false, 'the audience rule: everyone is every character, so nobody is not in it');
select is(private.in_audience(true, null, '1292c000-0000-4000-8000-000000000102'), true, 'positive control: everyone includes a character');

select * from finish();
rollback;
