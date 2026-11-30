begin;

create extension if not exists pgtap with schema extensions;
select plan(39);

-- #1292 PR 2d: get_player_discoveries, get_player_deities, get_player_recipes and get_player_store_items.
-- Each answers for a character: a listed character sees the row, an unlisted one does not, a DM playing a character
-- reads exactly that character's rows (never all, never the DM's own), a non-DM naming a character is refused (42501),
-- a stranger is refused (42501), a character of another campaign is refused (22023), and a member with no character
-- reads nothing. Every refusal sits beside a positive control: the same call, made as someone allowed, returns rows.
--
-- One campaign, readers: DM (no seat) · A (Tansy) · B (Bram) · seatless member · stranger · another campaign's DM.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292d000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-a@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-b@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-seatless@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-stranger@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-dm2@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f001', 'Reads Country', 'dnd5e-2014'),
  ('1292d000-0000-4000-8000-000000000011', '1292d000-0000-4000-8000-00000000f006', 'Elsewhere', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292d000-0000-4000-8000-000000000012', '1292d000-0000-4000-8000-00000000f002', '1292d000-0000-4000-8000-00000000f002', '1292d000-0000-4000-8000-000000000010', 'Tansy', '2014'),
  ('1292d000-0000-4000-8000-000000000013', '1292d000-0000-4000-8000-00000000f003', '1292d000-0000-4000-8000-00000000f003', '1292d000-0000-4000-8000-000000000010', 'Bram', '2014'),
  ('1292d000-0000-4000-8000-000000000014', '1292d000-0000-4000-8000-00000000f006', null, '1292d000-0000-4000-8000-000000000011', 'Zed', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f002', 'player', 'A', '1292d000-0000-4000-8000-000000000012'),
  ('1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f003', 'player', 'B', '1292d000-0000-4000-8000-000000000013'),
  ('1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f004', 'player', 'seatless', null),
  ('1292d000-0000-4000-8000-000000000011', '1292d000-0000-4000-8000-00000000f006', 'dm', 'Other DM', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Discoveries: one for A, one for B, one for everyone (audience party).
insert into public.monsters (id, user_id, name) values ('1292d000-0000-4000-8000-000000000015', '1292d000-0000-4000-8000-00000000f001', 'monster-1'), ('1292d000-0000-4000-8000-000000000016', '1292d000-0000-4000-8000-00000000f001', 'monster-2'), ('1292d000-0000-4000-8000-000000000017', '1292d000-0000-4000-8000-00000000f001', 'monster-3');
insert into public.discovered_monsters (id, campaign_id, monster_id, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000020', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000015', 'members', array['1292d000-0000-4000-8000-000000000012']::uuid[]),
  ('1292d000-0000-4000-8000-000000000021', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000016', 'members', array['1292d000-0000-4000-8000-000000000013']::uuid[]),
  ('1292d000-0000-4000-8000-000000000022', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000017', 'party', '{}');
-- Deities: one for A under a pantheon A sees, one for A and B under a pantheon only B sees, one for nobody.
insert into public.pantheons (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000033', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'pantheon-A', 'members', array['1292d000-0000-4000-8000-000000000012']::uuid[]),
  ('1292d000-0000-4000-8000-000000000034', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'pantheon-B', 'members', array['1292d000-0000-4000-8000-000000000013']::uuid[]);
insert into public.deities (id, user_id, campaign_id, name, pantheon_id, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000030', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'deity-A', '1292d000-0000-4000-8000-000000000033', 'members', array['1292d000-0000-4000-8000-000000000012']::uuid[]),
  ('1292d000-0000-4000-8000-000000000031', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'deity-AB', '1292d000-0000-4000-8000-000000000034', 'members', array['1292d000-0000-4000-8000-000000000012','1292d000-0000-4000-8000-000000000013']::uuid[]),
  ('1292d000-0000-4000-8000-000000000032', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'deity-none', null, 'nobody', '{}'::uuid[]);
insert into public.crafting_recipes (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000040', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'recipe-A', 'members', array['1292d000-0000-4000-8000-000000000012']::uuid[]),
  ('1292d000-0000-4000-8000-000000000041', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'recipe-B', 'members', array['1292d000-0000-4000-8000-000000000013']::uuid[]),
  ('1292d000-0000-4000-8000-000000000042', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'recipe-none', 'nobody', '{}'::uuid[]);
-- Stores: A's shop (stock shared, one ware visible and one not), B's shop, and A's shop whose stock is not shared.
insert into public.locations (id, user_id, campaign_id, name, location_type, is_inventory_shared, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000050', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'shop-A', 'store', true, 'members', array['1292d000-0000-4000-8000-000000000012']::uuid[]),
  ('1292d000-0000-4000-8000-000000000051', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'shop-B', 'store', true, 'members', array['1292d000-0000-4000-8000-000000000013']::uuid[]),
  ('1292d000-0000-4000-8000-000000000052', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000010', 'shop-unshared', 'store', false, 'members', array['1292d000-0000-4000-8000-000000000012']::uuid[]);
insert into public.items (id, user_id, name) values
  ('1292d000-0000-4000-8000-000000000060', '1292d000-0000-4000-8000-00000000f001', 'ware-1'), ('1292d000-0000-4000-8000-000000000061', '1292d000-0000-4000-8000-00000000f001', 'ware-2'), ('1292d000-0000-4000-8000-000000000062', '1292d000-0000-4000-8000-00000000f001', 'ware-3'), ('1292d000-0000-4000-8000-000000000063', '1292d000-0000-4000-8000-00000000f001', 'ware-4');
insert into public.store_items (id, user_id, location_id, item_id, visible) values
  ('1292d000-0000-4000-8000-000000000070', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000050', '1292d000-0000-4000-8000-000000000060', true),
  ('1292d000-0000-4000-8000-000000000071', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000050', '1292d000-0000-4000-8000-000000000061', false),
  ('1292d000-0000-4000-8000-000000000072', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000051', '1292d000-0000-4000-8000-000000000062', true),
  ('1292d000-0000-4000-8000-000000000073', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000052', '1292d000-0000-4000-8000-000000000063', true);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_user), true);
$$;
create function pg_temp.raises(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
-- The sorted ids a read returns, or 'ERR <sqlstate>'.
create function pg_temp.seen(p_fn text, p_campaign uuid, p_pa uuid) returns text language plpgsql as $$
declare v text;
begin
  execute format(
    'select coalesce(string_agg(x, '','' order by x), '''') from (select %s as x from public.%s(%L, %L) t) q',
    case p_fn when 'get_player_deities' then 't ->> ''id''' else 't.id::text' end, p_fn, p_campaign, p_pa) into v;
  return v;
exception when others then
  return 'ERR ' || sqlstate;
end $$;
-- The pantheon name a deity reads with.
create function pg_temp.pantheon_of(p_deity uuid, p_pa uuid) returns text language sql as $$
  select t -> 'pantheon' ->> 'name' from public.get_player_deities('1292d000-0000-4000-8000-000000000010', p_pa) t where t ->> 'id' = p_deity::text;
$$;

-- fn -> (what A reads, what B reads, what a DM playing A reads)
create temp table cases (fn text primary key, a text not null, b text not null);
insert into cases values
  ('get_player_discoveries', '1292d000-0000-4000-8000-000000000020,1292d000-0000-4000-8000-000000000022', '1292d000-0000-4000-8000-000000000021,1292d000-0000-4000-8000-000000000022'),
  ('get_player_deities', '1292d000-0000-4000-8000-000000000030,1292d000-0000-4000-8000-000000000031', '1292d000-0000-4000-8000-000000000031'),
  ('get_player_recipes', '1292d000-0000-4000-8000-000000000040', '1292d000-0000-4000-8000-000000000041'),
  ('get_player_store_items', '1292d000-0000-4000-8000-000000000070', '1292d000-0000-4000-8000-000000000072');
grant select on cases to authenticated;

set local role authenticated;

-- ── get_player_discoveries ──
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select is(pg_temp.seen('get_player_discoveries', '1292d000-0000-4000-8000-000000000010', null), (select a from cases where fn = 'get_player_discoveries'), 'get_player_discoveries: a listed character reads exactly its rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f003');
select is(pg_temp.seen('get_player_discoveries', '1292d000-0000-4000-8000-000000000010', null), (select b from cases where fn = 'get_player_discoveries'), 'get_player_discoveries: an unlisted character reads none of the other one''s rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f001');
select is(pg_temp.seen('get_player_discoveries', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_discoveries: a DM playing no one reads as nobody');
select is(pg_temp.seen('get_player_discoveries', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000012'), (select a from cases where fn = 'get_player_discoveries'), 'get_player_discoveries: a DM playing A reads exactly what A reads, never all');
select is(pg_temp.seen('get_player_discoveries', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), (select b from cases where fn = 'get_player_discoveries'), 'get_player_discoveries: a DM playing B reads exactly what B reads');
select is(pg_temp.raises(format('select count(*) from public.get_player_discoveries(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000014')), '22023', 'get_player_discoveries: a character of another campaign is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select throws_ok(format('select count(*) from public.get_player_discoveries(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), '42501', null, 'get_player_discoveries: a non-DM naming a character is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f005');
select throws_ok(format('select count(*) from public.get_player_discoveries(%L, null)', '1292d000-0000-4000-8000-000000000010'), '42501', null, 'get_player_discoveries: a stranger is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f004');
select is(pg_temp.seen('get_player_discoveries', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_discoveries: a member with no character reads nothing');

-- ── get_player_deities ──
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select is(pg_temp.seen('get_player_deities', '1292d000-0000-4000-8000-000000000010', null), (select a from cases where fn = 'get_player_deities'), 'get_player_deities: a listed character reads exactly its rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f003');
select is(pg_temp.seen('get_player_deities', '1292d000-0000-4000-8000-000000000010', null), (select b from cases where fn = 'get_player_deities'), 'get_player_deities: an unlisted character reads none of the other one''s rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f001');
select is(pg_temp.seen('get_player_deities', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_deities: a DM playing no one reads as nobody');
select is(pg_temp.seen('get_player_deities', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000012'), (select a from cases where fn = 'get_player_deities'), 'get_player_deities: a DM playing A reads exactly what A reads, never all');
select is(pg_temp.seen('get_player_deities', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), (select b from cases where fn = 'get_player_deities'), 'get_player_deities: a DM playing B reads exactly what B reads');
select is(pg_temp.raises(format('select count(*) from public.get_player_deities(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000014')), '22023', 'get_player_deities: a character of another campaign is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select throws_ok(format('select count(*) from public.get_player_deities(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), '42501', null, 'get_player_deities: a non-DM naming a character is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f005');
select throws_ok(format('select count(*) from public.get_player_deities(%L, null)', '1292d000-0000-4000-8000-000000000010'), '42501', null, 'get_player_deities: a stranger is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f004');
select is(pg_temp.seen('get_player_deities', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_deities: a member with no character reads nothing');

-- ── get_player_recipes ──
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select is(pg_temp.seen('get_player_recipes', '1292d000-0000-4000-8000-000000000010', null), (select a from cases where fn = 'get_player_recipes'), 'get_player_recipes: a listed character reads exactly its rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f003');
select is(pg_temp.seen('get_player_recipes', '1292d000-0000-4000-8000-000000000010', null), (select b from cases where fn = 'get_player_recipes'), 'get_player_recipes: an unlisted character reads none of the other one''s rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f001');
select is(pg_temp.seen('get_player_recipes', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_recipes: a DM playing no one reads as nobody');
select is(pg_temp.seen('get_player_recipes', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000012'), (select a from cases where fn = 'get_player_recipes'), 'get_player_recipes: a DM playing A reads exactly what A reads, never all');
select is(pg_temp.seen('get_player_recipes', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), (select b from cases where fn = 'get_player_recipes'), 'get_player_recipes: a DM playing B reads exactly what B reads');
select is(pg_temp.raises(format('select count(*) from public.get_player_recipes(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000014')), '22023', 'get_player_recipes: a character of another campaign is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select throws_ok(format('select count(*) from public.get_player_recipes(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), '42501', null, 'get_player_recipes: a non-DM naming a character is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f005');
select throws_ok(format('select count(*) from public.get_player_recipes(%L, null)', '1292d000-0000-4000-8000-000000000010'), '42501', null, 'get_player_recipes: a stranger is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f004');
select is(pg_temp.seen('get_player_recipes', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_recipes: a member with no character reads nothing');

-- ── get_player_store_items ──
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select is(pg_temp.seen('get_player_store_items', '1292d000-0000-4000-8000-000000000010', null), (select a from cases where fn = 'get_player_store_items'), 'get_player_store_items: a listed character reads exactly its rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f003');
select is(pg_temp.seen('get_player_store_items', '1292d000-0000-4000-8000-000000000010', null), (select b from cases where fn = 'get_player_store_items'), 'get_player_store_items: an unlisted character reads none of the other one''s rows');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f001');
select is(pg_temp.seen('get_player_store_items', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_store_items: a DM playing no one reads as nobody');
select is(pg_temp.seen('get_player_store_items', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000012'), (select a from cases where fn = 'get_player_store_items'), 'get_player_store_items: a DM playing A reads exactly what A reads, never all');
select is(pg_temp.seen('get_player_store_items', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), (select b from cases where fn = 'get_player_store_items'), 'get_player_store_items: a DM playing B reads exactly what B reads');
select is(pg_temp.raises(format('select count(*) from public.get_player_store_items(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000014')), '22023', 'get_player_store_items: a character of another campaign is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select throws_ok(format('select count(*) from public.get_player_store_items(%L, %L)', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-000000000013'), '42501', null, 'get_player_store_items: a non-DM naming a character is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f005');
select throws_ok(format('select count(*) from public.get_player_store_items(%L, null)', '1292d000-0000-4000-8000-000000000010'), '42501', null, 'get_player_store_items: a stranger is refused');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f004');
select is(pg_temp.seen('get_player_store_items', '1292d000-0000-4000-8000-000000000010', null), '', 'get_player_store_items: a member with no character reads nothing');

-- The deity's pantheon rides along only when the pantheon is itself shown to the reader (the old embed's behaviour).
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select is(pg_temp.pantheon_of('1292d000-0000-4000-8000-000000000030', null), 'pantheon-A', 'a deity reads with its pantheon when the character may see it');
select is(pg_temp.pantheon_of('1292d000-0000-4000-8000-000000000031', null), null, 'a deity reads without a pantheon the character may not see');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f001');
select is(pg_temp.pantheon_of('1292d000-0000-4000-8000-000000000031', '1292d000-0000-4000-8000-000000000013'), 'pantheon-B', 'a DM playing B reads the pantheon B may see');

select * from finish();
rollback;
