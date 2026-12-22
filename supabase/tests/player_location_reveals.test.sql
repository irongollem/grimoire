begin;

create extension if not exists pgtap with schema extensions;
select plan(31);

-- What a player's read of places may name (#1460): a revealed place hands out nothing of an unrevealed one. No pin
-- for it, no id of it among the related places, and no parent id of it: the parent is the nearest revealed ancestor,
-- except while a fight needs the real one (the place it is on, and that place's site when it is a room). The open
-- book keeps the same rule for its pins and for where its people are.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('14601000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reveals-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('14601000-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reveals-wren@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('14601000-0000-4000-8000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reveals-ash@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000a1', 'The Coast', 'dnd5e-2024');

insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('14601000-0000-4000-8000-0000000000d1', '14601000-0000-4000-8000-0000000000a2', '14601000-0000-4000-8000-0000000000b1', 'Wren', '2024'),
  ('14601000-0000-4000-8000-0000000000d2', '14601000-0000-4000-8000-0000000000a3', '14601000-0000-4000-8000-0000000000b1', 'Ash', '2024');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000a1', 'dm', 'DM', null),
  ('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000a2', 'player', 'Wren', '14601000-0000-4000-8000-0000000000d1'),
  ('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000a3', 'player', 'Ash', '14601000-0000-4000-8000-0000000000d2')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- World (party) > Region (nobody) > Town (Wren only, map shared) > Inn (nobody), Smithy (Ash only), Hall (party).
-- Shut is a party place whose map is not shared. Keep is a hidden site with a shared map; its room is Wren's.
insert into public.locations (id, user_id, campaign_id, parent_id, name, location_type, audience, audience_members, is_map_shared, map_url, is_level) values
  ('14601000-0000-4000-8000-0000000000c1', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', null, 'World', 'world', 'party', '{}', false, null, false),
  ('14601000-0000-4000-8000-0000000000c2', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c1', 'Region', 'region', 'nobody', '{}', false, null, false),
  ('14601000-0000-4000-8000-0000000000c3', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c2', 'Town', 'town', 'members', '{14601000-0000-4000-8000-0000000000d1}', true, 'https://example.invalid/town.webp', false),
  ('14601000-0000-4000-8000-0000000000c4', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c3', 'Inn', 'inn', 'nobody', '{}', false, null, false),
  ('14601000-0000-4000-8000-0000000000c5', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c3', 'Smithy', 'building', 'members', '{14601000-0000-4000-8000-0000000000d2}', false, null, false),
  ('14601000-0000-4000-8000-0000000000c6', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c3', 'Hall', 'building', 'party', '{}', false, null, false),
  ('14601000-0000-4000-8000-0000000000c7', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c1', 'Shut', 'village', 'party', '{}', false, 'https://example.invalid/shut.webp', false),
  ('14601000-0000-4000-8000-0000000000c8', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c3', 'Keep', 'dungeon', 'nobody', '{}', true, 'https://example.invalid/keep.webp', false),
  ('14601000-0000-4000-8000-0000000000c9', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c8', 'Crypt', 'room', 'members', '{14601000-0000-4000-8000-0000000000d1}', false, null, false);

update public.locations set
  related_location_ids = array['14601000-0000-4000-8000-0000000000c4', '14601000-0000-4000-8000-0000000000c6']::uuid[],
  map_pins = '[
    {"child_location_id":"14601000-0000-4000-8000-0000000000c4","child_name":"Inn","visible_to_players":true},
    {"child_location_id":"14601000-0000-4000-8000-0000000000c5","child_name":"Smithy","visible_to_players":true},
    {"child_location_id":"14601000-0000-4000-8000-0000000000c6","child_name":"Hall","visible_to_players":true},
    {"child_name":"A mark","visible_to_players":true},
    {"child_name":"A secret mark","visible_to_players":false}
  ]'::jsonb
where id = '14601000-0000-4000-8000-0000000000c3';

update public.locations set map_pins = '[{"child_name":"A mark","visible_to_players":true}]'::jsonb
where id = '14601000-0000-4000-8000-0000000000c7';

insert into public.open_books (campaign_id, slug, title) values ('14601000-0000-4000-8000-0000000000b1', 'reveals-coast', 'The Coast');
update public.locations set audience = 'party' where id = '14601000-0000-4000-8000-0000000000c7';
update public.locations set
  map_pins = '[
    {"child_location_id":"14601000-0000-4000-8000-0000000000c4","child_name":"Inn","visible_to_players":true},
    {"child_location_id":"14601000-0000-4000-8000-0000000000c7","child_name":"Shut","visible_to_players":true}
  ]'::jsonb,
  is_map_shared = true, map_url = 'https://example.invalid/world.webp'
where id = '14601000-0000-4000-8000-0000000000c1';

select is(
  (select jsonb_path_query_array(private.open_book_snapshot('14601000-0000-4000-8000-0000000000b1'),
     '$.places[*] ? (@.name == "World").pins[*].child_name')),
  '["Shut"]'::jsonb,
  'the open book pins only places it holds'
);

select is(
  (select jsonb_path_query_first(private.open_book_snapshot('14601000-0000-4000-8000-0000000000b1'),
     '$.places[*] ? (@.name == "Hall").parent_id') #>> '{}'),
  '14601000-0000-4000-8000-0000000000c1',
  'the open book hangs a place off the nearest place it holds'
);

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);

-- ── Wren ───────────────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000a2', true);

create temporary view seen as
  select * from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1');

select results_eq(
  $$ select name from seen order by name $$,
  $$ values ('Crypt'), ('Hall'), ('Shut'), ('Town'), ('World') $$,
  'Wren reads the places revealed to them (positive control)'
);
select results_eq(
  $$ select p->>'child_name' from seen, jsonb_array_elements(map_pins) p where name = 'Town' order by 1 $$,
  $$ values ('Hall') $$,
  'no pin for an unrevealed place, for another character''s place, or for no place at all'
);
select is((select related_location_ids from seen where name = 'Town'), array['14601000-0000-4000-8000-0000000000c6']::uuid[],
  'a hidden related place is not named');
select is((select parent_id from seen where name = 'Town'), '14601000-0000-4000-8000-0000000000c1'::uuid,
  'the parent of a place under a hidden one is the nearest revealed ancestor');
select is((select parent_id from seen where name = 'Hall'), '14601000-0000-4000-8000-0000000000c3'::uuid,
  'a revealed parent is kept');
select is((select parent_id from seen where name = 'Crypt'), '14601000-0000-4000-8000-0000000000c3'::uuid,
  'a room of a hidden site hangs off the nearest revealed ancestor when nothing is live');
select is((select map_pins from seen where name = 'Shut'), '[]'::jsonb, 'an unshared map sends no pins');
select is((select map_url from seen where name = 'Town'), 'https://example.invalid/town.webp',
  'a shared map is still read (positive control)');

-- ── Ash: another character, another view ───────────────────────────────────
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000a3', true);
select results_eq(
  $$ select name from seen order by name $$,
  $$ values ('Hall'), ('Shut'), ('Smithy'), ('World') $$,
  'Ash reads their own places'
);
select is((select parent_id from seen where name = 'Smithy'), '14601000-0000-4000-8000-0000000000c1'::uuid,
  'Ash does not know the town, so the smithy hangs off the world');

-- ── The DM playing a character ─────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000a1', true);
select results_eq(
  $$ select p->>'child_name' from public.get_player_visible_locations(
       '14601000-0000-4000-8000-0000000000b1', null, '14601000-0000-4000-8000-0000000000d1') l,
       jsonb_array_elements(l.map_pins) p where l.name = 'Town' order by 1 $$,
  $$ values ('Hall') $$,
  'a DM playing Wren gets Wren''s pins'
);
select is(
  (select parent_id from public.get_player_visible_locations(
     null, '14601000-0000-4000-8000-0000000000c5', '14601000-0000-4000-8000-0000000000d2')),
  '14601000-0000-4000-8000-0000000000c1'::uuid,
  'a DM playing Ash gets Ash''s parent, read by id and with no campaign named'
);
select is_empty(
  $$ select 1 from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1') $$,
  'a DM with no character played reads nothing here'
);

-- ── While a fight is on the Crypt ──────────────────────────────────────────
reset role;
insert into public.encounters (id, user_id, campaign_id, name, location_id) values
  ('14601000-0000-4000-8000-0000000000e1', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', 'Bones', '14601000-0000-4000-8000-0000000000c9');
insert into public.campaign_sessions (campaign_id, user_id, started_at)
values ('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000a1', now());
insert into public.encounter_state (id, encounter_id, campaign_id, user_id, is_running, current_round, active_combatant_index, combatants_live, started_at, events_fired)
values ('14601000-0000-4000-8000-0000000000f1', '14601000-0000-4000-8000-0000000000e1', '14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000a1', true, 1, 0, '[]'::jsonb, now(), '{}');
set local role authenticated;
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000a2', true);

select is(
  (select parent_id from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c9')),
  '14601000-0000-4000-8000-0000000000c8'::uuid,
  'the fight''s room, read by id, names its site so its map can be found'
);
select is(
  (select map_url from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c8')),
  'https://example.invalid/keep.webp',
  'the hidden site is still readable by id while the fight runs'
);
select is(
  (select parent_id from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c8')),
  '14601000-0000-4000-8000-0000000000c3'::uuid,
  'the live site still hides its own hidden ancestors'
);
select is((select parent_id from seen where name = 'Crypt'), '14601000-0000-4000-8000-0000000000c3'::uuid,
  'the list read keeps the rewrite during a fight');

-- ── While a fight is on the Keep itself, a hidden site under Wren's Town ────
reset role;
update public.encounters set location_id = '14601000-0000-4000-8000-0000000000c8' where id = '14601000-0000-4000-8000-0000000000e1';
set local role authenticated;
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000a3', true);
select is(
  (select name from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c8')),
  'Keep',
  'another member reads the place the fight is on (positive control)'
);
select is_empty(
  $$ select 1 from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c3') $$,
  'but not the hidden place above it, which is no room''s site'
);
select is(
  (select parent_id from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1', '14601000-0000-4000-8000-0000000000c5')),
  '14601000-0000-4000-8000-0000000000c1'::uuid,
  'and a sibling of the fight''s place does not name that hidden parent'
);
select throws_ok(
  $$ select 1 from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1', null, '14601000-0000-4000-8000-0000000000d1') $$,
  '42501', null,
  'a player cannot read as someone else''s character'
);

-- ── Pins nothing in the app writes ─────────────────────────────────────────
reset role;
update public.locations set map_pins = '[
    "junk", 7, null,
    {"child_location_id":"14601000-0000-4000-8000-0000000000c7","child_name":"Shut","visible_to_players":"yes please"},
    {"child_location_id":"not-a-uuid","child_name":"Broken","visible_to_players":true},
    {"child_location_id":"14601000-0000-4000-8000-0000000000c6","child_name":"Hall","visible_to_players":true}
  ]'::jsonb
where id = '14601000-0000-4000-8000-0000000000c1';
update public.locations set map_pins = '{"not":"a list"}'::jsonb, is_map_shared = true where id = '14601000-0000-4000-8000-0000000000c7';
insert into public.npcs (id, user_id, campaign_id, name, audience, player_visible_fields, location_id) values
  ('14601000-0000-4000-8000-0000000000f8', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', 'Hidden Home', 'party', '{name,location}', '14601000-0000-4000-8000-0000000000c4'),
  ('14601000-0000-4000-8000-0000000000f9', '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', 'Known Home', 'party', '{name,location}', '14601000-0000-4000-8000-0000000000c6');
select is(
  (select jsonb_path_query_array(private.open_book_snapshot('14601000-0000-4000-8000-0000000000b1'), '$.places[*] ? (@.name == "World").pins[*].child_name')),
  '["Hall"]'::jsonb,
  'a malformed pin does not break the open book, which drops it'
);
select is(
  (select jsonb_path_query_first(private.open_book_snapshot('14601000-0000-4000-8000-0000000000b1'), '$.folk[*] ? (@.name == "Known Home").location_id') #>> '{}'),
  '14601000-0000-4000-8000-0000000000c6',
  'the open book says where someone is when it holds the place (positive control)'
);
select is(
  (select jsonb_path_query_first(private.open_book_snapshot('14601000-0000-4000-8000-0000000000b1'), '$.folk[*] ? (@.name == "Hidden Home").location_id')),
  'null'::jsonb,
  'and not when it does not'
);
set local role authenticated;
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000a2', true);
select is((select map_pins->0->>'child_name' || ' of ' || jsonb_array_length(map_pins) from seen where name = 'World'), 'Hall of 1',
  'a malformed pin does not break a player''s read, which drops it');
select is((select map_pins from seen where name = 'Shut'), '[]'::jsonb, 'pins that are not a list are read as none');

-- ── A loop of parents ──────────────────────────────────────────────────────
reset role;
update public.locations set parent_id = '14601000-0000-4000-8000-0000000000c7' where id = '14601000-0000-4000-8000-0000000000c6';
update public.locations set parent_id = '14601000-0000-4000-8000-0000000000c6' where id = '14601000-0000-4000-8000-0000000000c7';
set local role authenticated;
select results_eq(
  $$ select name, parent_id from seen where name in ('Hall', 'Shut') order by name $$,
  $$ values ('Hall', null::uuid), ('Shut', null::uuid) $$,
  'places that are each other''s parent are read once, with no parent'
);
reset role;
update public.locations set parent_id = '14601000-0000-4000-8000-0000000000c3' where id = '14601000-0000-4000-8000-0000000000c6';
update public.locations set parent_id = '14601000-0000-4000-8000-0000000000c1' where id = '14601000-0000-4000-8000-0000000000c7';

-- ── A deep chain ───────────────────────────────────────────────────────────
reset role;
do $$
declare
  prev uuid := '14601000-0000-4000-8000-0000000000c6';
  next_id uuid;
begin
  for i in 1..30 loop
    next_id := ('14601000-0000-4000-8001-' || lpad(i::text, 12, '0'))::uuid;
    insert into public.locations (id, user_id, campaign_id, parent_id, name, audience)
    values (next_id, '14601000-0000-4000-8000-0000000000a1', '14601000-0000-4000-8000-0000000000b1', prev, 'Deep ' || i,
      (case when i = 30 then 'party' else 'nobody' end)::public.audience);
    prev := next_id;
  end loop;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000a2', true);
select is((select parent_id from seen where name = 'Deep 30'), '14601000-0000-4000-8000-0000000000c6'::uuid,
  'thirty hidden levels are climbed in one read');

-- ── A stranger ─────────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '14601000-0000-4000-8000-0000000000ff', true);
select is_empty(
  $$ select 1 from public.get_player_visible_locations('14601000-0000-4000-8000-0000000000b1') $$,
  'someone outside the campaign reads nothing'
);

select * from finish();
rollback;
