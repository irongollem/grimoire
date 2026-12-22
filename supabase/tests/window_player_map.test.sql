-- #1456 story 13: players see a shared window's map. A window stores a published picture in its own recipe; the
-- player reads hand it out as map_url only while it is still a picture of this window on the ancestor's map as kept,
-- and never the recipe, the ancestor's picture or a place the reader was not shown.

begin;

create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('13560000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'window-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('13560000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'window-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('13560000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'window-stranger@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system)
values ('13560000-0000-4000-8000-000000000010', '13560000-0000-4000-8000-000000000001', 'Window campaign', 'dnd5e-2014');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values ('13560000-0000-4000-8000-000000000020', '13560000-0000-4000-8000-000000000001', '13560000-0000-4000-8000-000000000002', '13560000-0000-4000-8000-000000000010', 'Nessa', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('13560000-0000-4000-8000-000000000010', '13560000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('13560000-0000-4000-8000-000000000010', '13560000-0000-4000-8000-000000000002', 'player', 'Player', '13560000-0000-4000-8000-000000000020')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- The host town, revealed but its map NOT shared. Sheet: centre 0,0, 1000 m wide.
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, map_url, is_map_shared, audience, map_recipe)
values ('13560000-0000-4000-8000-000000000050', '13560000-0000-4000-8000-000000000001', '13560000-0000-4000-8000-000000000010',
  'Harmere', 'town', null, 'http://127.0.0.1:54321/storage/v1/object/public/location-images/u/hosta.webp', false, 'party',
  '{"maker":"town","hand":"quill","paint":"flat","town":{"seed":7},"keptAs":"hosta.webp","keptView":{"cx":0,"cy":0,"width":1000}}');

-- Places on the town. 62 is not revealed.
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, audience)
select ('13560000-0000-4000-8000-0000000000' || n)::uuid, '13560000-0000-4000-8000-000000000001', '13560000-0000-4000-8000-000000000010',
       'Place ' || n, 'building', '13560000-0000-4000-8000-000000000050', case when n = 62 then 'nobody'::public.audience else 'party'::public.audience end
from unnest(array[61, 62, 63, 64, 65]) n;

-- The window: centre 100,0, 500 m wide, shared, with a current publication.
create temporary table win (recipe jsonb) on commit drop;
insert into win values ('{"maker":"window","window":{"cx":100,"cy":0,"width":500},"shared":{
  "url":"http://127.0.0.1:54321/storage/v1/object/public/location-images/u/winpic.webp","host":"hosta.webp",
  "window":{"cx":100,"cy":0,"width":500},"name":"Quay","sentence":"District",
  "scale":{"unit":"km","distance":0.5,"a":{"x":0,"y":0.5},"b":{"x":1,"y":0.5}},"printed":[]}}');
grant select on win to authenticated;

insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, is_map_shared, audience, map_recipe)
select '13560000-0000-4000-8000-000000000060', '13560000-0000-4000-8000-000000000001', '13560000-0000-4000-8000-000000000010',
       'Quay', 'district', '13560000-0000-4000-8000-000000000050', true, 'party', recipe from win;
-- A window under the window looks at the same town.
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, is_map_shared, audience, map_recipe)
select '13560000-0000-4000-8000-000000000066', '13560000-0000-4000-8000-000000000001', '13560000-0000-4000-8000-000000000010',
       'Steps', 'district', '13560000-0000-4000-8000-000000000060', true, 'party', recipe from win;
-- A district with a rolled map of its own, and a window under it that was drawn from the town.
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, audience, map_url, map_recipe)
values ('13560000-0000-4000-8000-000000000067', '13560000-0000-4000-8000-000000000001', '13560000-0000-4000-8000-000000000010',
  'Hill', 'district', '13560000-0000-4000-8000-000000000050', 'party',
  'http://127.0.0.1:54321/storage/v1/object/public/location-images/u/hill.webp',
  '{"maker":"town","hand":"quill","paint":"flat","town":{"seed":8},"keptAs":"hill.webp","keptView":{"cx":0,"cy":0,"width":400}}');
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id, is_map_shared, audience, map_recipe)
select '13560000-0000-4000-8000-000000000068', '13560000-0000-4000-8000-000000000001', '13560000-0000-4000-8000-000000000010',
       'Lane', 'district', '13560000-0000-4000-8000-000000000067', true, 'party', recipe from win;

-- The town's pins: in the frame and revealed (61, 65), hidden (62), kept from players (63), outside it (64), and
-- the window's own. One is not what the app writes.
update public.locations set map_pins = '[
  {"child_location_id":"13560000-0000-4000-8000-000000000060","x":0.6,"y":0.5,"visible_to_players":true},
  {"child_location_id":"13560000-0000-4000-8000-000000000061","x":0.6,"y":0.5,"visible_to_players":true},
  {"child_location_id":"13560000-0000-4000-8000-000000000062","x":0.55,"y":0.5,"visible_to_players":true},
  {"child_location_id":"13560000-0000-4000-8000-000000000063","x":0.6,"y":0.5,"visible_to_players":false},
  {"child_location_id":"13560000-0000-4000-8000-000000000064","x":0.1,"y":0.5,"visible_to_players":true},
  {"child_location_id":"13560000-0000-4000-8000-000000000061","x":"0.6","visible_to_players":true},
  {"child_location_id":"13560000-0000-4000-8000-000000000065","x":0.7,"y":0.6,"visible_to_players":true}
]'::jsonb where id = '13560000-0000-4000-8000-000000000050';

create function pg_temp.seen(p_id text) returns public.locations language sql as $$
  select * from public.get_player_visible_locations('13560000-0000-4000-8000-000000000010', p_id::uuid)
$$;
create function pg_temp.as_user(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_sub), true)
$$;
create function pg_temp.pins(p jsonb) returns text language sql as $$
  select string_agg(format('%s %s %s', right(pin->>'child_location_id', 2), round((pin->>'x')::numeric, 6), round((pin->>'y')::numeric, 6)), '; ' order by n)
  from jsonb_array_elements(p) with ordinality as t(pin, n)
$$;

set local role authenticated;
select pg_temp.as_user('13560000-0000-4000-8000-000000000002');

select is((pg_temp.seen('13560000-0000-4000-8000-000000000060')).map_url,
  'http://127.0.0.1:54321/storage/v1/object/public/location-images/u/winpic.webp', 'a shared window shows players its picture');
select is((pg_temp.seen('13560000-0000-4000-8000-000000000060')).map_scale ->> 'distance', '0.5', 'and its scale');
select is((pg_temp.seen('13560000-0000-4000-8000-000000000060')).map_recipe, null::jsonb, 'but never a recipe');
select is(pg_temp.pins((pg_temp.seen('13560000-0000-4000-8000-000000000060')).map_pins),
  '61 0.500000 0.500000; 65 0.700000 0.700000',
  'pins in the window''s frame: not its own, not a hidden place, not one kept from players, none from outside');
select is((select count(*)::int from public.get_player_visible_locations('13560000-0000-4000-8000-000000000010') r
  where to_jsonb(r)::text like '%hosta%'), 0, 'sharing a window never sends the ancestor''s picture');
select is((pg_temp.seen('13560000-0000-4000-8000-000000000066')).map_url,
  'http://127.0.0.1:54321/storage/v1/object/public/location-images/u/winpic.webp', 'a window under a window looks at the town');
select is((pg_temp.seen('13560000-0000-4000-8000-000000000068')).map_url, null::text,
  'a nearer rolled map makes the town''s picture stale');
select is_empty($$select 1 from public.locations where id = '13560000-0000-4000-8000-000000000060'$$,
  'a player cannot read the row, so not the recipe in it');

select pg_temp.as_user('13560000-0000-4000-8000-000000000003');
select is_empty($$select 1 from public.get_player_visible_locations('13560000-0000-4000-8000-000000000010', '13560000-0000-4000-8000-000000000060')$$,
  'a stranger gets nothing');

reset role;
select is((select count(*)::int from public.storage_stems_in_use(array['u/winpic'])), 1,
  'the drain sees the published picture as in use');

-- The town is kept again: the old picture is gone at that commit.
update public.locations set map_url = 'http://127.0.0.1:54321/storage/v1/object/public/location-images/u/hostb.webp',
  map_recipe = jsonb_set(map_recipe, '{keptAs}', '"hostb.webp"') where id = '13560000-0000-4000-8000-000000000050';
set local role authenticated;
select pg_temp.as_user('13560000-0000-4000-8000-000000000002');
select is(
  (select format('%s|%s|%s', s.map_url, s.map_scale, s.map_pins) from pg_temp.seen('13560000-0000-4000-8000-000000000060') s),
  '||[]', 'a changed ancestor map withdraws the picture, its scale and its pins');
reset role;
update public.locations set map_url = 'http://127.0.0.1:54321/storage/v1/object/public/location-images/u/hosta.webp',
  map_recipe = jsonb_set(map_recipe, '{keptAs}', '"hosta.webp"') where id = '13560000-0000-4000-8000-000000000050';

-- The window is moved on the town.
update public.locations set map_recipe = jsonb_set(map_recipe, '{window,cx}', '120') where id = '13560000-0000-4000-8000-000000000060';
set local role authenticated;
select is((pg_temp.seen('13560000-0000-4000-8000-000000000060')).map_url, null::text, 'a moved window withdraws the old frame''s picture');
reset role;
update public.locations set map_recipe = (select recipe from win) where id = '13560000-0000-4000-8000-000000000060';

-- The DM stops sharing.
update public.locations set is_map_shared = false where id = '13560000-0000-4000-8000-000000000060';
set local role authenticated;
select is(
  (select format('%s|%s|%s', s.map_url, s.map_scale, s.map_pins) from pg_temp.seen('13560000-0000-4000-8000-000000000060') s),
  '||[]', 'an unshared window sends nothing of its map');
reset role;
update public.locations set is_map_shared = true where id = '13560000-0000-4000-8000-000000000060';

-- What is not what the app writes shows nothing and never raises.
update public.locations set map_recipe = jsonb_set(map_recipe, '{shared}', '"nonsense"') where id = '13560000-0000-4000-8000-000000000066';
set local role authenticated;
select is((pg_temp.seen('13560000-0000-4000-8000-000000000066')).map_url, null::text, 'a malformed publication is nothing');
reset role;
update public.locations set map_recipe = jsonb_set(map_recipe, '{keptView}', '{"cx":"a","cy":0,"width":1000}') where id = '13560000-0000-4000-8000-000000000050';
set local role authenticated;
select lives_ok($$select * from public.get_player_visible_locations('13560000-0000-4000-8000-000000000010')$$,
  'a malformed sheet view breaks no read');
select is((pg_temp.seen('13560000-0000-4000-8000-000000000060')).map_url, null::text, 'and publishes nothing');
reset role;
update public.locations set map_recipe = jsonb_set(map_recipe, '{keptView}', '{"cx":0,"cy":0,"width":1000}') where id = '13560000-0000-4000-8000-000000000050';

-- The released book's snapshot.
insert into public.open_books (campaign_id, slug, title) values ('13560000-0000-4000-8000-000000000010', 'window-test-book', 'Windows');
set local role authenticated;
select pg_temp.as_user('13560000-0000-4000-8000-000000000001');
create temporary table book on commit drop as
  select p from jsonb_array_elements(public.preview_open_book('13560000-0000-4000-8000-000000000010') -> 'places') p;
select is((select p -> 'map' ->> 'url' from book where p ->> 'id' = '13560000-0000-4000-8000-000000000060'),
  'http://127.0.0.1:54321/storage/v1/object/public/location-images/u/winpic.webp', 'the book shows a shared window''s picture');
select is((select pg_temp.pins(p -> 'pins') from book where p ->> 'id' = '13560000-0000-4000-8000-000000000060'),
  '61 0.500000 0.500000; 65 0.700000 0.700000', 'and pins only the places the book holds, in the window''s frame');
select is((select count(*)::int from book where p::text like '%hosta%'), 0, 'and never the ancestor''s picture');

reset role;

-- The file is let go by the row's own triggers.
delete from private.storage_release_queue;
update public.locations set map_recipe = jsonb_set(map_recipe, '{shared,url}', '"http://127.0.0.1:54321/storage/v1/object/public/location-images/u/winpic2.webp"')
  where id = '13560000-0000-4000-8000-000000000060';
select is((select string_agg(stem, ',') from private.storage_release_queue), 'u/winpic', 'a replaced picture is queued for release');
delete from private.storage_release_queue;
update public.locations set parent_id = null where id = '13560000-0000-4000-8000-000000000060';
select is((select map_recipe from public.locations where id = '13560000-0000-4000-8000-000000000060'), null::jsonb, 'a moved place is no window');
select is((select string_agg(stem, ',') from private.storage_release_queue), 'u/winpic2', 'and its picture is queued for release');

select * from finish();
rollback;
