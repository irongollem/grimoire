-- A chest never stores the real picture of an item nobody has identified (#1437 t7, 20261216094524).
begin;

create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('c4e57000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'chest-art-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system)
values ('c4e57000-0000-4000-8000-000000000010', 'c4e57000-0000-4000-8000-000000000001', 'Chest art', 'dnd5e-2014');
insert into public.items (id, user_id, campaign_id, name, item_type, rarity, image_url, mundane_image_url) values
  ('c4e57000-0000-4000-8000-000000000030', 'c4e57000-0000-4000-8000-000000000001', 'c4e57000-0000-4000-8000-000000000010', 'Sun ring', 'gear', 'rare', 'https://art/sun-ring', 'https://art/plain-ring'),
  ('c4e57000-0000-4000-8000-000000000031', 'c4e57000-0000-4000-8000-000000000001', 'c4e57000-0000-4000-8000-000000000010', 'Rope', 'gear', 'mundane', 'https://art/rope', null);
insert into public.library_items (id, name, item_type, rarity, image_url, mundane_image_url, source, source_document_key, source_record_key) values
  ('test_flame_tongue', 'Test Flame Tongue', 'weapon', 'rare', 'https://art/flame-tongue', null, 'srd-2014', 'test', 'test_flame_tongue'),
  ('test_longsword', 'Test Longsword', 'weapon', 'mundane', 'https://art/longsword', null, 'srd-2014', 'test', 'test_longsword');

create function pg_temp.chest(p_entry text default null) returns jsonb language sql as $$
  select jsonb_build_object('claims_total', 1, 'claims', '[]'::jsonb, 'loot_table_name', 'Hoard', 'rolled_atoms', jsonb_build_array(
    jsonb_build_object('atom_id', 'ring', 'type', 'item', 'item_id', 'c4e57000-0000-4000-8000-000000000030', 'item_rarity', 'rare', 'item_image_url', 'https://art/sun-ring'),
    jsonb_build_object('atom_id', 'sword', 'type', 'item', 'item_id', 'test_flame_tongue@test_longsword', 'item_rarity', 'rare', 'item_image_url', 'https://art/flame-tongue'),
    jsonb_build_object('atom_id', 'unread', 'type', 'item', 'item_id', 'test_flame_tongue', 'item_rarity', null, 'item_image_url', 'https://art/flame-tongue'),
    jsonb_build_object('atom_id', 'rope', 'type', 'item', 'item_id', 'c4e57000-0000-4000-8000-000000000031', 'item_rarity', 'mundane', 'item_image_url', 'https://art/rope'),
    jsonb_build_object('atom_id', 'coins', 'type', 'currency', 'coins', jsonb_build_object('gp', 5))))
$$;
create function pg_temp.art(p_chest jsonb) returns text language sql as $$
  select string_agg((atom ->> 'atom_id') || '=' || coalesce(atom ->> 'item_image_url', '-'), ' ' order by n)
  from jsonb_array_elements(p_chest -> 'rolled_atoms') with ordinality as a(atom, n)
$$;

-- The picture of the entry, else of the base it is on, else none; a mundane thing keeps its own.
\set masked 'ring=https://art/plain-ring sword=https://art/longsword unread=- rope=https://art/rope coins=-'

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c4e57000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select lives_ok($$
  insert into public.campaign_messages (id, campaign_id, user_id, sender_name, message, type, metadata)
  values ('c4e57000-0000-4000-8000-000000000040', 'c4e57000-0000-4000-8000-000000000010', 'c4e57000-0000-4000-8000-000000000001', 'DM', 'dropped a chest', 'loot_chest', pg_temp.chest())
$$, 'the DM can drop a chest');
select is(
  (select pg_temp.art(metadata) from public.campaign_messages where id = 'c4e57000-0000-4000-8000-000000000040'),
  :'masked', 'a dropped chest holds no real art of anything unidentified');
select is(
  (select metadata #>> '{rolled_atoms,0,item_rarity}' from public.campaign_messages where id = 'c4e57000-0000-4000-8000-000000000040'),
  'rare', 'rarity stays: claiming reads it to file the item as unidentified');

insert into public.locations (id, user_id, campaign_id, name, location_type)
values ('c4e57000-0000-4000-8000-000000000060', 'c4e57000-0000-4000-8000-000000000001', 'c4e57000-0000-4000-8000-000000000010', 'Vault', 'building');
insert into public.loot_placements (id, location_id, campaign_id, kind, payload)
values ('c4e57000-0000-4000-8000-000000000050', 'c4e57000-0000-4000-8000-000000000060', 'c4e57000-0000-4000-8000-000000000010', 'loot_chest', pg_temp.chest());
select is(
  (select pg_temp.art(payload) from public.loot_placements where id = 'c4e57000-0000-4000-8000-000000000050'),
  :'masked', 'a prepared chest is masked too');

-- A chest stored before the rule, as the backfill finds it.
reset role;
alter table public.campaign_messages disable trigger chest_art_stays_mundane;
alter table public.loot_placements disable trigger chest_art_stays_mundane;
update public.campaign_messages set metadata = pg_temp.chest() where id = 'c4e57000-0000-4000-8000-000000000040';
update public.loot_placements set payload = pg_temp.chest() where id = 'c4e57000-0000-4000-8000-000000000050';
alter table public.campaign_messages enable trigger chest_art_stays_mundane;
alter table public.loot_placements enable trigger chest_art_stays_mundane;
select isnt(
  (select pg_temp.art(metadata) from public.campaign_messages where id = 'c4e57000-0000-4000-8000-000000000040'),
  :'masked', 'the old chest holds the real art (control)');
-- The backfill's own statements.
update public.campaign_messages set metadata = metadata where id = 'c4e57000-0000-4000-8000-000000000040';
update public.loot_placements set payload = payload where id = 'c4e57000-0000-4000-8000-000000000050';
select is(
  (select pg_temp.art(metadata) from public.campaign_messages where id = 'c4e57000-0000-4000-8000-000000000040'),
  :'masked', 'rewriting an old chat chest masks it');
select is(
  (select pg_temp.art(payload) from public.loot_placements where id = 'c4e57000-0000-4000-8000-000000000050'),
  :'masked', 'and an old prepared one');

select * from finish();
rollback;
