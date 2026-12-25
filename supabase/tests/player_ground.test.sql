-- #1480, #1482: get_player_ground answers with the difficult and the impassable squares of a map that the party has
-- seen, in the picture's cells, and with nothing to anyone the map is not shown to.
--
-- Cast: 01 the DM, 02 Ada (the cave is revealed to her), 03 Bo (a member it is not revealed to), 04 Sam (a stranger).

begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('14800000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'slow-ground-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 4) as n;

insert into public.campaigns (id, user_id, name, game_system) values
  ('14800000-0000-4000-8000-0000000000c1', '14800000-0000-4000-8000-000000000001', 'Table one', 'dnd5e-2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('14800000-0000-4000-8000-0000000000c1', '14800000-0000-4000-8000-000000000001', 'dm', 'DM')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('14800000-0000-4000-8000-0000000000e1', '14800000-0000-4000-8000-000000000002', '14800000-0000-4000-8000-000000000002', '14800000-0000-4000-8000-0000000000c1', 'Ada''s ranger', '2014'),
  ('14800000-0000-4000-8000-0000000000e2', '14800000-0000-4000-8000-000000000003', '14800000-0000-4000-8000-000000000003', '14800000-0000-4000-8000-0000000000c1', 'Bo''s bard', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('14800000-0000-4000-8000-0000000000c1', '14800000-0000-4000-8000-000000000002', 'player', 'Ada', '14800000-0000-4000-8000-0000000000e1'),
  ('14800000-0000-4000-8000-0000000000c1', '14800000-0000-4000-8000-000000000003', 'player', 'Bo',  '14800000-0000-4000-8000-0000000000e2');

-- The Drawing's first square is map square (-2,3); the Picture under it says something else, and must not be read.
insert into public.locations (id, user_id, campaign_id, name, location_type, map_url, grid_calibration, map_layer_url, map_layer_calibration, is_map_shared, audience, audience_members) values
  ('14800000-0000-4000-8000-000000000051', '14800000-0000-4000-8000-000000000001', '14800000-0000-4000-8000-0000000000c1',
   'Bog cave', 'dungeon', 'https://example.invalid/scan.webp', '{"cells_per_image_width":10,"origin_x_pct":0,"origin_y_pct":0,"origin_cell_x":50,"origin_cell_y":50}',
   'https://example.invalid/drawing.webp', '{"cells_per_image_width":10,"origin_x_pct":0,"origin_y_pct":0,"origin_cell_x":-2,"origin_cell_y":3}',
   true, 'members', array['14800000-0000-4000-8000-0000000000e1']::uuid[]);

-- The second zone holds a square in digits no cast reads, which must not break the map.
-- In picture squares: mud on 1,1 and 2,1 and 3,1; a chasm in it on 2,1; paved ground on 4,1; a trap's square with a cost on 5,1;
-- on 6,1 a cost that is no number, which must not break the map either.
insert into public.location_map_regions (user_id, site_location_id, region_role, zone_kind, cells, zone_payload) values
  ('14800000-0000-4000-8000-000000000001', '14800000-0000-4000-8000-000000000051', 'zone', 'terrain', '["-1,4","0,4","1,4"]', '{"movement_cost":2}'),
  ('14800000-0000-4000-8000-000000000001', '14800000-0000-4000-8000-000000000051', 'zone', 'terrain', '["0,4","١,4"]', '{"movement_cost":3,"visible_to_players":false}'),
  ('14800000-0000-4000-8000-000000000001', '14800000-0000-4000-8000-000000000051', 'zone', 'terrain', '["2,4"]', '{"movement_cost":1}'),
  ('14800000-0000-4000-8000-000000000001', '14800000-0000-4000-8000-000000000051', 'zone', 'hazard', '["3,4"]', '{"movement_cost":2}'),
  ('14800000-0000-4000-8000-000000000001', '14800000-0000-4000-8000-000000000051', 'zone', 'terrain', '["4,4"]', '{"movement_cost":"deep"}');
-- Seen: everything but 3,1.
insert into public.map_memory (campaign_id, location_id, seen) values
  ('14800000-0000-4000-8000-0000000000c1', '14800000-0000-4000-8000-000000000051', '1,1;2,1;4,1;5,1;6,1');

create function pg_temp.as_user(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"14800000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n), true);
$$;
-- "difficult|impassable", so a square told as the wrong kind shows.
create function pg_temp.ground(p_as uuid default null) returns text language sql as $$
  select difficult || '|' || impassable from public.get_player_ground('14800000-0000-4000-8000-000000000051', p_as);
$$;

select ok(not has_function_privilege('anon', 'public.get_player_ground(uuid,uuid)', 'EXECUTE'),
  'anon cannot ask');

set local role authenticated;

select pg_temp.as_user(2);
select is(pg_temp.ground(), '1,1;2,1|2,1',
  'Ada hears the mud and the chasm her party has seen, each as its own kind, in the Drawing''s own squares: not the mud under fog, the paved ground or the trap');

select pg_temp.as_user(3);
select is_empty($$ select 1 from public.get_player_ground('14800000-0000-4000-8000-000000000051') where (difficult || impassable) is distinct from '' $$,
  'a member the cave is not revealed to hears nothing');
select pg_temp.as_user(4);
select is_empty($$ select 1 from public.get_player_ground('14800000-0000-4000-8000-000000000051') where (difficult || impassable) is distinct from '' $$,
  'a stranger hears nothing');
select throws_ok($$ select public.get_player_ground('14800000-0000-4000-8000-000000000051', '14800000-0000-4000-8000-0000000000e1') $$,
  '42501', 'Only the campaign DM plays a character', 'and naming a character does not make them a DM');
select pg_temp.as_user(1);
select is(pg_temp.ground('14800000-0000-4000-8000-0000000000e1'), '1,1;2,1|2,1',
  'the DM playing Ada''s ranger hears what Ada hears');
select is(pg_temp.ground('14800000-0000-4000-8000-0000000000e2'), '|',
  'and playing Bo''s bard, nothing');

-- A fight on the cave lets the whole table read its map, and so its known ground; it ends with the fight.
reset role;
insert into public.campaign_sessions (campaign_id, user_id, started_at)
values ('14800000-0000-4000-8000-0000000000c1', '14800000-0000-4000-8000-000000000001', now());
insert into public.encounters (id, user_id, location_id) values
  ('14800000-0000-4000-8000-0000000000f1', '14800000-0000-4000-8000-000000000001', '14800000-0000-4000-8000-000000000051');
insert into public.encounter_state (id, encounter_id, campaign_id, user_id, is_running, combatants_live) values
  ('14800000-0000-4000-8000-0000000000f2', '14800000-0000-4000-8000-0000000000f1',
   '14800000-0000-4000-8000-0000000000c1', '14800000-0000-4000-8000-000000000001', true, '[]');
set local role authenticated;
select pg_temp.as_user(3);
select is(pg_temp.ground(), '1,1;2,1|2,1', 'with a fight on the cave Bo hears the same ground');
select pg_temp.as_user(4);
select is(pg_temp.ground(), '|', 'a stranger still hears nothing');
reset role;
update public.locations set is_map_shared = false where id = '14800000-0000-4000-8000-000000000051';
set local role authenticated;
select pg_temp.as_user(3);
select is(pg_temp.ground(), '|', 'a map the DM does not share says nothing, fight or not');
reset role;

-- With no Drawing the Picture's own first square counts, and one that names none, or no number, starts at 0,0.
update public.locations set is_map_shared = true, map_layer_url = null, grid_calibration = '{"cells_per_image_width":10,"origin_x_pct":0,"origin_y_pct":0,"origin_cell_x":"left"}'
 where id = '14800000-0000-4000-8000-000000000051';
update public.map_memory set seen = '0,4;1,1' where location_id = '14800000-0000-4000-8000-000000000051';
set local role authenticated;
select pg_temp.as_user(2);
select is(pg_temp.ground(), '0,4|0,4', 'a Picture with no Drawing is read by its own calibration');
reset role;
update public.map_memory set seen = '' where location_id = '14800000-0000-4000-8000-000000000051';
set local role authenticated;
select is(pg_temp.ground(), '|', 'a map nobody has seen anything of says nothing');
reset role;
delete from public.map_memory where location_id = '14800000-0000-4000-8000-000000000051';
set local role authenticated;
select is(pg_temp.ground(), '|', 'nor does one with no memory at all');

select * from finish();
rollback;
