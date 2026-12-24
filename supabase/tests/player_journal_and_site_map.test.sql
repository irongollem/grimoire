-- #798: the player journal (objectives filtered to raised-and-revealed) and the
-- filling-in site map (only explored rooms leave the database).

begin;

create extension if not exists pgtap with schema extensions;
select plan(24);

select has_function('public', 'get_player_visible_site_state', array['uuid', 'uuid'],
  'the inside of a site reaches players through a dedicated projection');
select ok(pg_get_function_result('public.get_player_visible_site_state(uuid,uuid)'::regprocedure) = 'jsonb',
  'the projection returns one composed document, not a row set to mask (#868)');
select ok(not has_function_privilege('anon', 'public.get_player_visible_site_state(uuid,uuid)', 'EXECUTE'),
  'anonymous callers cannot execute the site projection');
select ok(position('staged_at_location_id' in pg_get_functiondef('public.get_player_visible_quest_beats(uuid,uuid,uuid)'::regprocedure)) > 0,
  'the player beats projection carries the place a beat stages at, so the map can follow the story');
select ok(position('location_set' in pg_get_functiondef('public.get_player_visible_quest_beats(uuid,uuid,uuid)'::regprocedure)) = 0,
  'and no longer carries an arm for the attachment type #797 deleted');

-- ── Fixtures ────────────────────────────────────────────────────────────────

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('79800000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'issue798-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('79800000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'issue798-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('79800000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'issue798-outsider@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system)
values ('79800000-0000-4000-8000-000000000010', '79800000-0000-4000-8000-000000000001', 'Journal campaign', 'dnd5e-2014');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values ('79800000-0000-4000-8000-000000000020', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000002', '79800000-0000-4000-8000-000000000010', 'Nessa', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('79800000-0000-4000-8000-000000000010', '79800000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('79800000-0000-4000-8000-000000000010', '79800000-0000-4000-8000-000000000002', 'player', 'Player', '79800000-0000-4000-8000-000000000020')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.quests (id, user_id, campaign_id, title)
values ('79800000-0000-4000-8000-000000000030', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000010', 'The Sunken Courtyard');
-- A quest shows to players through a beat they can see.
insert into public.quest_beats (id, quest_id, campaign_id, title, visibility)
values ('79800000-0000-4000-8000-000000000039', '79800000-0000-4000-8000-000000000030', '79800000-0000-4000-8000-000000000010', 'Rumour', 'rumored');

-- Three raised statuses, plus a dormant branch.
insert into public.quest_objectives (id, quest_id, description, status) values
  ('79800000-0000-4000-8000-000000000040', '79800000-0000-4000-8000-000000000030', 'Find the rider',   'pending'),
  ('79800000-0000-4000-8000-000000000041', '79800000-0000-4000-8000-000000000030', 'Reach the gate',   'complete'),
  ('79800000-0000-4000-8000-000000000042', '79800000-0000-4000-8000-000000000030', 'Save the princess','failed'),
  ('79800000-0000-4000-8000-000000000043', '79800000-0000-4000-8000-000000000030', 'Avenge Sildar',    'dormant');

-- A site with two rooms; one explored, one not.
insert into public.locations (id, user_id, campaign_id, name, location_type, map_url, is_map_shared, audience, audience_members) values
  ('79800000-0000-4000-8000-000000000050', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000010', 'Caldron Caves', 'dungeon', 'https://example.invalid/map.webp', true, 'members', array['79800000-0000-4000-8000-000000000020']::uuid[]);
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id) values
  ('79800000-0000-4000-8000-000000000051', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000010', 'Sunken courtyard', 'room', '79800000-0000-4000-8000-000000000050'),
  ('79800000-0000-4000-8000-000000000052', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000010', 'The vault',        'room', '79800000-0000-4000-8000-000000000050');

insert into public.location_map_regions (id, user_id, site_location_id, space_location_id, cells, label, sort_order) values
  ('79800000-0000-4000-8000-000000000060', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000050', '79800000-0000-4000-8000-000000000051', '["0,0","0,1"]'::jsonb, 'Courtyard', 1),
  ('79800000-0000-4000-8000-000000000061', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000050', '79800000-0000-4000-8000-000000000052', '["5,5"]'::jsonb, 'Vault', 2);

-- The courtyard is explored and looted; the vault is untouched.
insert into public.location_state_events (user_id, location_id, fact, value) values
  ('79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000051', 'explored', true),
  ('79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000051', 'looted',   true);

-- ── The journal: raised and revealed only ───────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is(
  (select count(*)::integer from public.quest_objectives where quest_id = '79800000-0000-4000-8000-000000000030'),
  3,
  'a player sees the pending, complete and failed objectives — three of the four'
);

select is(
  (select count(*)::integer from public.quest_objectives
    where quest_id = '79800000-0000-4000-8000-000000000030' and status = 'dormant'),
  0,
  'a dormant objective is an untaken branch and never reaches the party'
);

select is(
  (select count(*)::integer from public.quest_objectives
    where quest_id = '79800000-0000-4000-8000-000000000030' and status = 'failed'),
  1,
  'a failed objective stays visible — "we lost that one" is worth remembering'
);

-- ── The map: explored rooms only ────────────────────────────────────────────
--
-- #868: the projection now returns one composed jsonb document
-- ({spaces, glimpsed, ways, zones}) rather than a row set, so "nothing" for an
-- outsider or an unshared map is every array coming back empty, not zero rows.

select is(
  jsonb_array_length((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'spaces'),
  1,
  'only the explored room comes back'
);

select is(
  ((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'spaces'->0->>'space_location_id')::uuid,
  '79800000-0000-4000-8000-000000000051'::uuid,
  'and it is the courtyard, not the vault'
);

select is(
  (public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'spaces'->0->'cells',
  '["0,0","0,1"]'::jsonb,
  'the region geometry travels with it, so the map can draw the shape'
);

select is(
  ((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'spaces'->0->>'is_looted')::boolean,
  true,
  'facts the party established themselves come back alongside'
);

select ok(
  not exists (
    select 1
      from jsonb_array_elements((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'spaces') s
     where s->>'space_location_id' = '79800000-0000-4000-8000-000000000052'
  ),
  'the unexplored vault is ABSENT from the payload, not flagged in it — a room '
  'withheld on the client would sit in the network tab'
);

-- ── A region may not straddle two campaigns ────────────────────────────────
--
-- Found by exploit during the #798 audit. The projection was fixed first; #827
-- then closed the write path, so the malformed row can no longer be created at
-- all — which is why this now asserts the guard rather than building the row
-- and checking it is filtered. The stronger property, asserted at the stronger
-- place.

reset role;

insert into public.campaigns (id, user_id, name, game_system)
values ('79800000-0000-4000-8000-000000000011', '79800000-0000-4000-8000-000000000001', 'The other table', 'dnd5e-2014');

-- The room needs a legitimate home in the other campaign first: a room cannot
-- exist without a parent that can hold it, so the exploit is a *reparent*, not
-- an orphan insert.
insert into public.locations (id, user_id, campaign_id, name, location_type)
values ('79800000-0000-4000-8000-000000000054', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000011', 'Sunken Crypt', 'dungeon');

insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id)
values ('79800000-0000-4000-8000-000000000053', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000011', 'The lich phylactery', 'room', '79800000-0000-4000-8000-000000000054');

select throws_ok($$
  update public.locations
     set parent_id = '79800000-0000-4000-8000-000000000050'
   where id = '79800000-0000-4000-8000-000000000053'
$$, '23514', null,
  'a room from another campaign cannot be parented under this campaign''s site');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000002","role":"authenticated"}', true);

-- ── Who may ask ─────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000003","role":"authenticated"}', true);

select is(
  jsonb_array_length((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'spaces'),
  0,
  'someone outside the campaign gets nothing at all'
);

reset role;
update public.locations set is_map_shared = false where id = '79800000-0000-4000-8000-000000000050';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is(
  jsonb_array_length((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'spaces'),
  0,
  'an unshared map withholds its geometry too — coordinates are a floor plan'
);

-- ── DM preview ──────────────────────────────────────────────────────────────
--
-- Without this the DM cannot see what the journal shows, because a DM's own
-- campaign_members row has a null party_member_id and -- the audience of any row — the feature would be unpreviewable by the one person able
-- to change what it reveals.

reset role;
update public.locations set is_map_shared = true where id = '79800000-0000-4000-8000-000000000050';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select is(
  jsonb_array_length((public.get_player_visible_site_state(
     '79800000-0000-4000-8000-000000000050', '79800000-0000-4000-8000-000000000020'))->'spaces'),
  1,
  'the DM can preview exactly what a given character sees'
);

select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select throws_ok(
  $$ select public.get_player_visible_site_state(
     '79800000-0000-4000-8000-000000000050', '79800000-0000-4000-8000-000000000020') $$,
  '42501', 'Only the campaign DM plays a character',
  'a player cannot use the play-as argument to read as somebody else (#1292 2c decision 2: refused, was an empty answer)'
);

-- ── #1468: a way out tells a player nothing new ─────────────────────────────

reset role;
insert into public.location_doors (id, user_id, from_location_id, leads_out, is_secret, edge_key) values
  ('79800000-0000-4000-8000-000000000070', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000051', true, false, '0,0:N'),
  ('79800000-0000-4000-8000-000000000071', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000051', true, true, '0,1:N'),
  ('79800000-0000-4000-8000-000000000072', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000052', true, false, '5,5:N');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select results_eq(
  $$select w->>'edge_key', w->>'to_space_id'
      from jsonb_array_elements((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'ways') w$$,
  $$values ('0,0:N', null::text)$$,
  'a player gets the open way out of the explored room only: not the secret one, not the unexplored room''s'
);

select ok(
  position('Caldron Caves' in (public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))::text) = 0,
  'and no word of the place it leads out into'
);

reset role;
insert into public.location_state_events (user_id, location_id, door_id, fact, value) values
  ('79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000050', '79800000-0000-4000-8000-000000000071', 'found', true);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is(
  jsonb_array_length((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000050'))->'ways'),
  2,
  'the secret way out appears once found'
);

select is(
  (select count(*)::integer from public.location_doors),
  0,
  'and the player still cannot read the ways table itself'
);

reset role;
-- ── A moved room's door facts move with it ──────────────────────────────────
reset role;
insert into public.locations (id, user_id, campaign_id, name, location_type, map_url, is_map_shared, audience, audience_members) values
  ('79800000-0000-4000-8000-000000000080', '79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000010', 'Upper Caves', 'dungeon', 'https://example.invalid/map2.webp', true, 'members', array['79800000-0000-4000-8000-000000000020']::uuid[]);
update public.locations set parent_id = '79800000-0000-4000-8000-000000000080' where id = '79800000-0000-4000-8000-000000000051';
update public.location_map_regions set site_location_id = '79800000-0000-4000-8000-000000000080' where id = '79800000-0000-4000-8000-000000000060';
insert into public.location_state_events (user_id, location_id, door_id, fact, value) values
  ('79800000-0000-4000-8000-000000000001', '79800000-0000-4000-8000-000000000080', '79800000-0000-4000-8000-000000000071', 'found', true);
select is(
  (select count(*)::integer from public.location_state where door_id = '79800000-0000-4000-8000-000000000071' and fact = 'found'),
  1,
  'a door found before and after its room moved has one state, not one per site'
);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"79800000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(
  jsonb_array_length((public.get_player_visible_site_state('79800000-0000-4000-8000-000000000080'))->'ways'),
  2,
  'and the player can still read the site the room moved to'
);

select * from finish();
rollback;
