-- #1456: a generated map's recipe (locations.map_recipe) holds the DM's pins, locks and the names of places the party
-- may not have found, so no player path carries it, and the shape check refuses what the screen could not read back.

begin;

create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('14560000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'issue1456-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('14560000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'issue1456-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('14560000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'issue1456-codm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system)
values ('14560000-0000-4000-8000-000000000010', '14560000-0000-4000-8000-000000000001', 'Mapwright campaign', 'dnd5e-2014');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values ('14560000-0000-4000-8000-000000000020', '14560000-0000-4000-8000-000000000001', '14560000-0000-4000-8000-000000000002', '14560000-0000-4000-8000-000000000010', 'Nessa', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('14560000-0000-4000-8000-000000000010', '14560000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('14560000-0000-4000-8000-000000000010', '14560000-0000-4000-8000-000000000002', 'player', 'Player', '14560000-0000-4000-8000-000000000020'),
  ('14560000-0000-4000-8000-000000000010', '14560000-0000-4000-8000-000000000003', 'dm', 'Co-DM', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.locations (id, user_id, campaign_id, name, location_type, map_url, is_map_shared, audience, map_recipe) values
  ('14560000-0000-4000-8000-000000000050', '14560000-0000-4000-8000-000000000001', '14560000-0000-4000-8000-000000000010',
   'Harmere', 'town', 'https://example.invalid/harmere.webp', true, 'party',
   '{"maker": "town", "hand": "quill", "paint": "flat", "town": {"seed": 7, "names": {"temple": "Secret shrine"}}}'::jsonb),
  ('14560000-0000-4000-8000-000000000051', '14560000-0000-4000-8000-000000000001', '14560000-0000-4000-8000-000000000010',
   'Caldmark', 'region', 'https://example.invalid/caldmark.webp', false, 'party', null);

select throws_ok(
  $$update public.locations set map_recipe = '[]'::jsonb where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'a recipe is an object');
select throws_ok(
  $$update public.locations set map_recipe = '{"hand": "quill", "paint": "flat", "town": {}}'::jsonb where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'a recipe with no maker is refused, not passed on NULL');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "castle", "hand": "quill", "paint": "flat", "town": {}}'::jsonb where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'an unknown maker is refused');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "town", "hand": "quill", "paint": "flat"}'::jsonb where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'a town recipe without its town is refused');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "land", "hand": "quill", "paint": "flat", "town": {}}'::jsonb where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'a land recipe that holds a town and no land is refused');
select lives_ok(
  $$update public.locations set map_recipe = '{"maker": "land", "hand": "quill", "paint": "flat", "land": {"seed": 7}}'::jsonb where id = '14560000-0000-4000-8000-000000000051'$$,
  'a land recipe is kept (#1456 decision 11)');
select is(
  (select map_recipe ->> 'maker' from public.locations where id = '14560000-0000-4000-8000-000000000051'),
  'land', 'and reads back as a land');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"14560000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is(
  (select map_url from public.get_player_visible_locations('14560000-0000-4000-8000-000000000010', '14560000-0000-4000-8000-000000000050')),
  'https://example.invalid/harmere.webp',
  'a player still reads the place and its published picture');
select is(
  (select map_recipe from public.get_player_visible_locations('14560000-0000-4000-8000-000000000010', '14560000-0000-4000-8000-000000000050')),
  null::jsonb,
  'but never the recipe, though the map is shared');
select is_empty(
  $$select map_recipe from public.locations where id = '14560000-0000-4000-8000-000000000050'$$,
  'and cannot read the row directly');

select set_config('request.jwt.claims', '{"sub":"14560000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select is(
  (select map_recipe ->> 'maker' from public.locations where id = '14560000-0000-4000-8000-000000000050'),
  'town', 'a co-DM reads the recipe');

reset role;
select is(
  (select map_recipe -> 'town' ->> 'seed' from public.locations where id = '14560000-0000-4000-8000-000000000050'),
  '7', 'the refused writes left the recipe as it was');

insert into public.open_books (campaign_id, slug, title) values ('14560000-0000-4000-8000-000000000010', 'ob-test-1456', 'Harmere');
select ok(
  private.open_book_snapshot('14560000-0000-4000-8000-000000000010')::text ~ 'harmere.webp'
    and private.open_book_snapshot('14560000-0000-4000-8000-000000000010')::text !~ 'Secret shrine',
  'the published book carries the picture and nothing from the recipe');

-- The recipe describes the picture in map_url.
update public.locations set name = 'Harmere-on-Sea' where id = '14560000-0000-4000-8000-000000000050';
update public.locations
  set map_url = 'https://example.invalid/kept-again.webp', map_recipe = map_recipe || '{"keptAs": "kept-again.webp"}'
  where id = '14560000-0000-4000-8000-000000000050';
select is(
  (select map_recipe ->> 'keptAs' from public.locations where id = '14560000-0000-4000-8000-000000000050'),
  'kept-again.webp', 'a Keep brings its own recipe with its picture, and it stays');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"14560000-0000-4000-8000-000000000001","role":"authenticated"}', true);
update public.locations set map_url = 'https://example.invalid/my-own.webp' where id = '14560000-0000-4000-8000-000000000050';
select is(
  (select map_recipe from public.locations where id = '14560000-0000-4000-8000-000000000050'),
  null::jsonb, 'a picture written over a generated map takes the recipe with it');
reset role;

update public.locations set map_recipe = '{"maker": "town", "hand": "quill", "paint": "flat", "town": {"seed": 7}}'
  where id = '14560000-0000-4000-8000-000000000050';
update public.locations set map_url = null where id = '14560000-0000-4000-8000-000000000050';
select is(
  (select map_recipe from public.locations where id = '14560000-0000-4000-8000-000000000050'),
  null::jsonb, 'and so does removing the picture');

-- The rest of the shape, each through the column itself.
update public.locations set map_recipe = null where id = '14560000-0000-4000-8000-000000000050';
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "town", "hand": 1, "paint": "flat", "town": {}}' where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'a hand is a word');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "town", "hand": "quill", "town": {}}' where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'and so is a paint, which must be there');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "town", "hand": "quill", "paint": "flat", "town": []}' where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'a town is an object');
select throws_ok(
  $$update public.locations set map_recipe = jsonb_build_object('maker', 'town', 'hand', 'quill', 'paint', 'flat', 'town', jsonb_build_object('pad', repeat('x', 1048576))) where id = '14560000-0000-4000-8000-000000000050'$$,
  '23514', null, 'a recipe stays under a megabyte');
update public.locations
  set map_url = 'https://example.invalid/first.webp', map_recipe = '{"maker": "town", "hand": "quill", "paint": "flat", "town": {"seed": 7}, "keptAs": "first.webp"}'
  where id = '14560000-0000-4000-8000-000000000050';
select is(
  (select map_recipe ->> 'keptAs' from public.locations where id = '14560000-0000-4000-8000-000000000050'),
  'first.webp', 'the first picture of a place arrives with its recipe');

-- A window on an ancestor's map (decision 7).
insert into public.locations (id, user_id, campaign_id, name, location_type, parent_id) values
  ('14560000-0000-4000-8000-000000000052', '14560000-0000-4000-8000-000000000001', '14560000-0000-4000-8000-000000000010',
   'Quayside', 'district', '14560000-0000-4000-8000-000000000050');
select lives_ok(
  $$update public.locations set map_recipe = '{"maker": "window", "window": {"cx": 12.5, "cy": -4, "width": 300}}' where id = '14560000-0000-4000-8000-000000000052'$$,
  'a window is kept, with no hand, paint or recipe of its own');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "window", "window": {"cx": 0, "cy": 0, "width": 0}}' where id = '14560000-0000-4000-8000-000000000052'$$,
  '23514', null, 'a window has a width');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "window", "window": {"cx": "0", "cy": 0, "width": 300}}' where id = '14560000-0000-4000-8000-000000000052'$$,
  '23514', null, 'and its centre is numbers');
select throws_ok(
  $$update public.locations set map_recipe = '{"maker": "window"}' where id = '14560000-0000-4000-8000-000000000052'$$,
  '23514', null, 'a window that looks nowhere is refused');
update public.locations set parent_id = '14560000-0000-4000-8000-000000000051' where id = '14560000-0000-4000-8000-000000000052';
select is(
  (select map_recipe from public.locations where id = '14560000-0000-4000-8000-000000000052'),
  null::jsonb, 'a place moved elsewhere loses its window');
update public.locations set map_recipe = '{"maker": "window", "window": {"cx": 0, "cy": 0, "width": 300}}' where id = '14560000-0000-4000-8000-000000000052';
update public.locations set name = 'Old Quay', parent_id = '14560000-0000-4000-8000-000000000051' where id = '14560000-0000-4000-8000-000000000052';
select is(
  (select map_recipe ->> 'maker' from public.locations where id = '14560000-0000-4000-8000-000000000052'),
  'window', 'an edit that does not move it keeps the window');
update public.locations set map_url = 'https://example.invalid/quay.webp' where id = '14560000-0000-4000-8000-000000000052';
select is(
  (select map_recipe from public.locations where id = '14560000-0000-4000-8000-000000000052'),
  null::jsonb, 'a map of its own replaces the window');

select * from finish();
rollback;
