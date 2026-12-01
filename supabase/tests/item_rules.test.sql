begin;

create extension if not exists pgtap with schema extensions;
select plan(11);

-- #911 wave 5b (20261130162340): an item's armour and magic are data on its row. A player gets the mundane armour of what
-- they carry and none of its magic until it is identified; neither does the copy an import keeps in `provenance` reach them.

select hasnt_column('public', 'items', 'armor_class', 'no armour text on items');
select hasnt_column('public', 'library_items', 'armor_class', 'nor on the library');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('91105b00-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'itemrules-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 2) as n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('91105b00-0000-4000-8000-0000000000c1', '91105b00-0000-4000-8000-000000000001', 'Vault', 'dnd5e-2024');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('91105b00-0000-4000-8000-0000000000c1', '91105b00-0000-4000-8000-000000000001', 'dm', 'Dana'),
  ('91105b00-0000-4000-8000-0000000000c1', '91105b00-0000-4000-8000-000000000002', 'player', 'Pia')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.items (id, user_id, campaign_id, name, item_type, rarity, armor, mechanics, provenance) values
  ('91105b00-0000-4000-8000-0000000000f1', '91105b00-0000-4000-8000-000000000001', '91105b00-0000-4000-8000-0000000000c1', 'Odd mail', 'armor', 'rare',
   '{"kind":"body","category":"heavy","base":16,"dex":"none"}', '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}',
   '{"provider":"open5e-v2","imported":{"mechanics":{"passive":[{"kind":"ac_bonus"}]}}}');
insert into public.party_inventory (id, user_id, campaign_id, name, item_id, quantity, is_identified) values
  ('91105b00-0000-4000-8000-0000000000e1', '91105b00-0000-4000-8000-000000000001', '91105b00-0000-4000-8000-0000000000c1', 'Odd mail', '91105b00-0000-4000-8000-0000000000f1', 1, false);

create function pg_temp.as_player() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"91105b00-0000-4000-8000-000000000002","role":"authenticated"}', true);
$$;
create function pg_temp.as_dm() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"91105b00-0000-4000-8000-000000000001","role":"authenticated"}', true);
$$;
select pg_temp.as_player();
select is((select armor ->> 'base' from public.get_player_visible_items() where id = '91105b00-0000-4000-8000-0000000000f1'), '16',
  'the armour a player can see worn is theirs to read');
-- Bug caught: the magic of an unidentified item sent to the player who carries it.
select is((select mechanics from public.get_player_visible_items() where id = '91105b00-0000-4000-8000-0000000000f1'), '{}'::jsonb,
  'unidentified: none of its magic');
select is((select provenance ? 'imported' from public.get_player_visible_items() where id = '91105b00-0000-4000-8000-0000000000f1'), false,
  'nor the copy an import keeps of it');
select pg_temp.as_dm();
update public.party_inventory set is_identified = true where id = '91105b00-0000-4000-8000-0000000000e1';
select pg_temp.as_player();
select is((select mechanics #>> '{passive,0,kind}' from public.get_player_visible_items() where id = '91105b00-0000-4000-8000-0000000000f1'), 'ac_bonus',
  'control: identified, its magic is theirs to read');
-- Bug caught: a second, unidentified copy giving away the first one's magic.
insert into public.party_inventory (id, user_id, campaign_id, name, item_id, quantity, is_identified) values
  ('91105b00-0000-4000-8000-0000000000e2', '91105b00-0000-4000-8000-000000000001', '91105b00-0000-4000-8000-0000000000c1', 'Odd mail', '91105b00-0000-4000-8000-0000000000f1', 1, false);
select is((select mechanics from public.get_player_visible_items() where id = '91105b00-0000-4000-8000-0000000000f1'), '{}'::jsonb,
  'while one copy is unidentified, none of it, to a player who carries no identified one');
-- Bug caught: a second copy in the party's loot taking the bonus off the one a player carries and knows.
select pg_temp.as_dm();
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, is_dm_managed, ruleset) values
  ('91105b00-0000-4000-8000-0000000000a2', '91105b00-0000-4000-8000-000000000002', '91105b00-0000-4000-8000-000000000002', '91105b00-0000-4000-8000-0000000000c1', 'Pia''s knight', false, '2024');
update public.campaign_members set party_member_id = '91105b00-0000-4000-8000-0000000000a2'
 where campaign_id = '91105b00-0000-4000-8000-0000000000c1' and user_id = '91105b00-0000-4000-8000-000000000002';
update public.party_inventory set carried_by = '91105b00-0000-4000-8000-0000000000a2' where id = '91105b00-0000-4000-8000-0000000000e1';
select pg_temp.as_player();
select is((select mechanics #>> '{passive,0,kind}' from public.get_player_visible_items() where id = '91105b00-0000-4000-8000-0000000000f1'), 'ac_bonus',
  'the identified copy a player carries keeps its magic beside an unidentified one');

select throws_ok($$ insert into public.items (user_id, name, item_type, rarity, armor) values ('91105b00-0000-4000-8000-000000000001', 'x', 'armor', 'mundane', '"18"') $$,
  '23514', null, 'armour is an object, never text');
select throws_ok($$ insert into public.items (user_id, name, item_type, rarity, mechanics) values ('91105b00-0000-4000-8000-000000000001', 'x', 'armor', 'mundane', '[]') $$,
  '23514', null, 'mechanics is an object');
select lives_ok($$ insert into public.items (user_id, name, item_type, rarity) values ('91105b00-0000-4000-8000-000000000001', 'x', 'gear', 'mundane') $$,
  'control: an item with neither is fine');

select * from finish();
rollback;
