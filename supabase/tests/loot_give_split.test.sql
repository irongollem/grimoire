-- #1437: give_item, split_coins, give_coins_drop, ack_coin_split.
--
-- Each function has a positive control from the rightful DM in the same fixture, and its
-- refusals come from a player and from the DM of ANOTHER campaign (a legitimate user of a
-- campaign of their own), so a refusal proves authorization and not a broken fixture.
-- Every assertion names the bug it fails on.
--
--   u1 DM of c1   u2 player (owns e1)   u3 player (owns e2)   u4 player, no character
--   u5 DM of c2
--   e1 e2 e3 living heroes of c1 (e3 has no owner)   e4 fallen hero of c1   e5 hero of c2

begin;

create extension if not exists pgtap with schema extensions;
select plan(89);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('94370000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'loot-give-split-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 5) as n;

insert into public.campaigns (id, user_id, name, game_system) values
  ('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Give c1', 'dnd5e-2014'),
  ('94370000-0000-4000-8000-0000000000c2', '94370000-0000-4000-8000-000000000005', 'Give c2', 'dnd5e-2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'dm', 'DM one'),
  ('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000002', 'player', 'Player two'),
  ('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000003', 'player', 'Player three'),
  ('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000004', 'player', 'Player four'),
  ('94370000-0000-4000-8000-0000000000c2', '94370000-0000-4000-8000-000000000005', 'dm', 'DM two')
on conflict (campaign_id, user_id) do update set role = excluded.role;

-- Need or Greed is ON at c1 and absent (off) at c2.
insert into public.campaign_rules (campaign_id, rule_key, enabled, config)
values ('94370000-0000-4000-8000-0000000000c1', 'need_or_greed', true, '{"seconds": 30}');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, coins, ruleset) values
  ('94370000-0000-4000-8000-0000000000e1', '94370000-0000-4000-8000-000000000002', '94370000-0000-4000-8000-000000000002', '94370000-0000-4000-8000-0000000000c1', 'Hero one', '{}', '2014'),
  ('94370000-0000-4000-8000-0000000000e2', '94370000-0000-4000-8000-000000000003', '94370000-0000-4000-8000-000000000003', '94370000-0000-4000-8000-0000000000c1', 'Hero two', '{}', '2014'),
  ('94370000-0000-4000-8000-0000000000e3', '94370000-0000-4000-8000-000000000001', null,   '94370000-0000-4000-8000-0000000000c1', 'Hero three', '{}', '2014'),
  ('94370000-0000-4000-8000-0000000000e4', '94370000-0000-4000-8000-000000000001', null,   '94370000-0000-4000-8000-0000000000c1', 'Hero fallen', '{}', '2014'),
  ('94370000-0000-4000-8000-0000000000e5', '94370000-0000-4000-8000-000000000005', '94370000-0000-4000-8000-000000000005', '94370000-0000-4000-8000-0000000000c2', 'Hero elsewhere', '{}', '2014');
insert into public.character_memorials (party_member_id, campaign_id, kind, character_name, campaign_name)
values ('94370000-0000-4000-8000-0000000000e4', '94370000-0000-4000-8000-0000000000c1', 'fallen', 'Hero fallen', 'Give c1');

insert into public.party_inventory (id, campaign_id, user_id, name, quantity, carried_by, is_container) values
  ('94370000-0000-4000-8000-0000000000f1', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Rope',     5, null,   false),
  ('94370000-0000-4000-8000-0000000000f2', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Lantern',  1, '94370000-0000-4000-8000-0000000000e1', false),
  ('94370000-0000-4000-8000-0000000000f3', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Arrow',    4, null,   false),
  ('94370000-0000-4000-8000-0000000000f4', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Potion',   3, null,   false),
  ('94370000-0000-4000-8000-0000000000f6', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Chest',    2, '94370000-0000-4000-8000-0000000000e1', true),
  ('94370000-0000-4000-8000-0000000000f7', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Cup',      1, '94370000-0000-4000-8000-0000000000e3', false),
  ('94370000-0000-4000-8000-0000000000f9', '94370000-0000-4000-8000-0000000000c2', '94370000-0000-4000-8000-000000000005', 'Spy glass', 2, null,  false);

insert into public.npcs (id, user_id, campaign_id, name) values ('94370000-0000-4000-8000-0000000000a1', '94370000-0000-4000-8000-000000000001', '94370000-0000-4000-8000-0000000000c1', 'The fence');
insert into public.npc_inventory (id, campaign_id, user_id, npc_id, name, quantity) values
  ('94370000-0000-4000-8000-0000000000b1', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', '94370000-0000-4000-8000-0000000000a1', 'Dagger', 3),
  ('94370000-0000-4000-8000-0000000000b2', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', '94370000-0000-4000-8000-0000000000a1', 'Coin purse', 1);

-- A player's private item (never shown to c1) and the DM's own.
insert into public.items (id, user_id, name) values
  ('94370000-0000-4000-8000-0000000000d1', '94370000-0000-4000-8000-000000000002', 'Player keepsake'),
  ('94370000-0000-4000-8000-0000000000d2', '94370000-0000-4000-8000-000000000001', 'DM relic');
insert into public.npc_inventory (id, campaign_id, user_id, npc_id, item_id, name, quantity) values
  ('94370000-0000-4000-8000-0000000000b3', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', '94370000-0000-4000-8000-0000000000a1', '94370000-0000-4000-8000-0000000000d1', 'Keepsake', 1);

-- A wand the pack knows things about, a plain one of the same entry, and a satchel with things in it
-- (one of them a pouch holding a pearl).
insert into public.party_inventory (id, campaign_id, user_id, item_id, name, quantity, carried_by, current_charges, curse_revealed, notes, is_attuned) values
  ('94370000-0000-4000-8000-000000000101', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', '94370000-0000-4000-8000-0000000000d2', 'Old wand', 1, '94370000-0000-4000-8000-0000000000e2', 3, true, 'hums', true),
  ('94370000-0000-4000-8000-000000000102', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', '94370000-0000-4000-8000-0000000000d2', 'Old wand', 1, '94370000-0000-4000-8000-0000000000e2', null, false, null, false);
insert into public.party_inventory (id, campaign_id, user_id, name, quantity, carried_by, is_container, container_id, location) values
  ('94370000-0000-4000-8000-000000000110', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Satchel', 1, '94370000-0000-4000-8000-0000000000e1', true,  null, 'backpack'),
  ('94370000-0000-4000-8000-000000000111', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Map',     1, '94370000-0000-4000-8000-0000000000e1', false, '94370000-0000-4000-8000-000000000110', 'container'),
  ('94370000-0000-4000-8000-000000000112', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Pouch',   1, '94370000-0000-4000-8000-0000000000e1', true,  '94370000-0000-4000-8000-000000000110', 'container'),
  ('94370000-0000-4000-8000-000000000113', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Pearl',   1, '94370000-0000-4000-8000-0000000000e1', false, '94370000-0000-4000-8000-000000000112', 'container'),
  ('94370000-0000-4000-8000-000000000114', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Flint',   1, '94370000-0000-4000-8000-0000000000e1', false, '94370000-0000-4000-8000-000000000110', 'container'),
  ('94370000-0000-4000-8000-000000000115', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'Amulet',  1, '94370000-0000-4000-8000-0000000000e1', false, '94370000-0000-4000-8000-000000000110', 'container');
update public.npc_inventory set notes = 'stolen from the duke' where id = '94370000-0000-4000-8000-0000000000b2';

-- A campaign with nobody in the party.
insert into public.campaigns (id, user_id, name, game_system) values
  ('94370000-0000-4000-8000-0000000000c3', '94370000-0000-4000-8000-000000000001', 'Give c3', 'dnd5e-2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('94370000-0000-4000-8000-0000000000c3', '94370000-0000-4000-8000-000000000001', 'dm', 'DM one')
on conflict (campaign_id, user_id) do update set role = excluded.role;

create temporary table res (tag text primary key, id uuid not null) on commit drop;
grant select, insert, delete on res to authenticated;
create temporary table snap (n int) on commit drop;
grant select, insert, delete on snap to authenticated;

create function pg_temp.as_user(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"94370000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n), true);
$$;
create function pg_temp.meta(p_tag text) returns jsonb language sql as $$
  select m.metadata from public.campaign_messages m where m.id = (select r.id from res r where r.tag = p_tag);
$$;
create function pg_temp.n_drops() returns int language sql as $$
  select count(*)::int from public.campaign_messages where campaign_id = '94370000-0000-4000-8000-0000000000c1' and type = 'item_drop';
$$;

select hasnt_function('public', 'give_item_drop', 'the old give_item_drop is gone: no surpassed path stays callable');

set local role authenticated;

-- ── give_item: who ──────────────────────────────────────────────────────────
select pg_temp.as_user(2);
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'P', '{"item_name":"Gem"}') $$,
  '42501', 'Only the DM can give a drop', 'give_item: a player cannot give (fails if the DM guard is removed)');
select pg_temp.as_user(5);
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM two', '{"item_name":"Gem"}') $$,
  '42501', 'Only the DM can give a drop', 'give_item: the DM of another campaign cannot give here (fails if the guard checks any DM, not this campaign''s)');
select lives_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c2', 'free', null, 1, 'DM two', '{"item_name":"Gem"}') $$,
  'give_item: that other DM can give at their own table (so the refusal above was authorization)');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c2', 'roll', null, 1, 'DM two', '{"item_name":"Gem"}') $$,
  '22023', 'Need or Greed is off', 'give_item roll: refused where the rule is off (fails if the rule check is dropped: the drop would sit unrollable)');

-- ── give_item: modes, from nothing ──────────────────────────────────────────
select pg_temp.as_user(1);
insert into res select 'free', (public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', jsonb_build_object('item_name', 'Gem',
  'roll', jsonb_build_object('seconds', 1, 'closes_at', '2000-01-01T00:00:00Z', 'entries', '[]'::jsonb, 'resolved_at', null, 'outcome', null)))).id;
select is(pg_temp.meta('free') ->> 'roll_mode', 'free',
  'give_item free: posted as a free grab (fails if roll_mode is not set, so the trigger would roll it)');
select ok(not (pg_temp.meta('free') ? 'roll'),
  'give_item free: never rolls though the rule is on and the client sent a roll (fails if roll_mode is not forced or the client roll is not stripped)');

insert into res select 'roll', (public.give_item('94370000-0000-4000-8000-0000000000c1', 'roll', null, 1, 'DM', '{"item_name":"Ruby","roll_mode":"free"}')).id;
select ok(pg_temp.meta('roll') ? 'roll',
  'give_item roll: the Need or Greed roll is stamped (fails if the client-sent roll_mode is kept or the stamp is skipped)');

delete from snap;
insert into snap select pg_temp.n_drops();
select ok((public.give_item('94370000-0000-4000-8000-0000000000c1', 'stash', null, 2, 'DM', '{"item_name":"Fresh stash"}')).id is null,
  'give_item stash: returns no chat line');
select is((select count(*)::int from public.party_inventory
           where campaign_id = '94370000-0000-4000-8000-0000000000c1' and name = 'Fresh stash' and carried_by is null and quantity = 2), 1,
  'give_item stash: the item is in the stash, once');
select ok((public.give_item('94370000-0000-4000-8000-0000000000c1', 'hero', '94370000-0000-4000-8000-0000000000e1', 1, 'DM', '{"item_name":"Fresh hero"}')).id is null,
  'give_item hero: returns no chat line');
select is((select count(*)::int from public.party_inventory
           where campaign_id = '94370000-0000-4000-8000-0000000000c1' and name = 'Fresh hero' and carried_by = '94370000-0000-4000-8000-0000000000e1'), 1,
  'give_item hero: lands in that hero''s pack, once');
select is(pg_temp.n_drops(), (select n from snap),
  'a give to the stash or one hero posts nothing to the table (fails if the quiet give writes a line, unidentified names and all)');

select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'hero', '94370000-0000-4000-8000-0000000000e4', 1, 'DM', '{"item_name":"Gem"}') $$,
  '22023', 'That character is no longer in the party', 'give_item hero: a fallen hero cannot receive (fails if the memorial check is dropped)');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'hero', '94370000-0000-4000-8000-0000000000e5', 1, 'DM', '{"item_name":"Gem"}') $$,
  '22023', 'That character is not in this campaign', 'give_item hero: a hero of another campaign cannot receive');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'stash', '94370000-0000-4000-8000-0000000000e1', 1, 'DM', '{"item_name":"Gem"}') $$,
  '22023', 'Only a hero can be named for this', 'give_item stash: naming a hero is refused rather than ignored');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Gem"}', 'chest', '94370000-0000-4000-8000-0000000000f1') $$,
  '22023', 'Unknown place to give from', 'give_item: an unknown source kind is refused');

-- ── give_item: only an item the DM may put in this campaign ─────────────────
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Peek","item_id":"94370000-0000-4000-8000-0000000000d1"}') $$,
  '42501', 'That item has not been shown to this campaign', 'give_item free: a player''s private item is refused (fails if the shown check is dropped, and the drop would expose it)');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'stash', null, 1, 'DM', '{"item_name":"Peek","item_id":"94370000-0000-4000-8000-0000000000d1"}') $$,
  '42501', 'That item has not been shown to this campaign', 'give_item stash: a player''s private item cannot be delivered into a pack');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Peek"}', 'npc', '94370000-0000-4000-8000-0000000000b3') $$,
  '42501', 'That item has not been shown to this campaign', 'give_item from an NPC pack: the row''s item is checked too (the pack has no shown guard of its own)');
select is((select quantity from public.npc_inventory where id = '94370000-0000-4000-8000-0000000000b3'), 1,
  'give_item: a refused give leaves the NPC pack row');
select lives_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"DM relic","item_id":"94370000-0000-4000-8000-0000000000d2"}') $$,
  'give_item: the DM''s own vault item is given (positive control)');

select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Peek","rolled_atoms":[{"item_id":"94370000-0000-4000-8000-0000000000d1"}]}') $$,
  '42501', 'That item has not been shown to this campaign', 'a player''s private item smuggled in rolled_atoms is refused (fails if only item_id is checked: the message would count it as shown)');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Peek","rolled_atoms":[{"item_id":"94370000-0000-4000-8000-0000000000d1"}]}', 'party', '94370000-0000-4000-8000-0000000000f3') $$,
  '42501', 'That item has not been shown to this campaign', 'rolled_atoms is checked on a give out of a pack too');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 0, 'DM', '{"item_name":"Gem"}') $$,
  '22023', 'Give at least one', 'give_item: a quantity below one is refused');
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'lend', null, 1, 'DM', '{"item_name":"Gem"}') $$,
  '22023', 'Unknown way to give a drop', 'give_item: an unknown mode is refused');

-- ── give_item: from a party row ─────────────────────────────────────────────
delete from snap;
insert into snap select pg_temp.n_drops();
select lives_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'hero', '94370000-0000-4000-8000-0000000000e2', 1, 'DM', '{"item_name":"LIES"}', 'party', '94370000-0000-4000-8000-0000000000f2') $$, 'the move goes through');
select is((select carried_by from public.party_inventory where id = '94370000-0000-4000-8000-0000000000f2'), '94370000-0000-4000-8000-0000000000e2'::uuid,
  'party row to a hero: the SAME row moves (fails if the row is re-created instead of moved)');
select is((select count(*)::int from public.party_inventory where campaign_id = '94370000-0000-4000-8000-0000000000c1' and name = 'Lantern'), 1,
  'party row to a hero: no duplicate (fails if the move is also delivered as a drop)');
select lives_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'hero', '94370000-0000-4000-8000-0000000000e2', 2, 'DM', '{"item_name":"Rope"}', 'party', '94370000-0000-4000-8000-0000000000f1') $$, 'the part goes through');
select is((select quantity from public.party_inventory where id = '94370000-0000-4000-8000-0000000000f1'), 3,
  'party row partial: the source keeps the rest (fails if the source is not decremented)');
select is((select count(*)::int from public.party_inventory
           where campaign_id = '94370000-0000-4000-8000-0000000000c1' and name = 'Rope' and carried_by = '94370000-0000-4000-8000-0000000000e2' and quantity = 2), 1,
  'party row partial: the hero carries the given part');
select is(pg_temp.n_drops(), (select n from snap), 'moves out of a pack post nothing');

select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'hero', '94370000-0000-4000-8000-0000000000e3', 1, 'DM', '{"item_name":"Cup"}', 'party', '94370000-0000-4000-8000-0000000000f7') $$,
  '22023', 'They already carry that', 'party row: giving to the carrier is refused (fails if a no-op move still posts a line)');

delete from snap;
insert into snap select pg_temp.n_drops();
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 9, 'DM', '{"item_name":"Arrow"}', 'party', '94370000-0000-4000-8000-0000000000f3') $$,
  '22023', 'Give between 1 and 4 of these', 'party row: more than the row holds is refused (fails if the quantity bound is dropped)');
select is(pg_temp.n_drops(), (select n from snap),
  'party row: a refused give posts NOTHING (fails if the line is posted before the checks)');
select is((select quantity from public.party_inventory where id = '94370000-0000-4000-8000-0000000000f3'), 4,
  'party row: a refused give leaves the row alone');

delete from snap;
insert into snap select pg_temp.n_drops();
select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Spy glass"}', 'party', '94370000-0000-4000-8000-0000000000f9') $$,
  '22023', 'That item is not in this campaign', 'party row: a row of another campaign is refused (fails if the campaign is not part of the lookup)');
select is(pg_temp.n_drops(), (select n from snap), 'party row of another campaign: nothing posted');

insert into res select 'pfree', (public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Arrow"}', 'party', '94370000-0000-4000-8000-0000000000f3')).id;
select is((select quantity from public.party_inventory where id = '94370000-0000-4000-8000-0000000000f3'), 3,
  'party row free: consumed at post time (fails if the row stays on the sheet while on the table)');
select is(pg_temp.meta('pfree') ->> 'roll_mode', 'free', 'party row free: a free line');

insert into res select 'proll', (public.give_item('94370000-0000-4000-8000-0000000000c1', 'roll', null, 3, 'DM', '{"item_name":"Potion"}', 'party', '94370000-0000-4000-8000-0000000000f4')).id;
select is((select count(*)::int from public.party_inventory where id = '94370000-0000-4000-8000-0000000000f4'), 0,
  'party row roll, whole stack: the row is deleted, not left at zero');
select ok(pg_temp.meta('proll') ? 'roll', 'party row roll: the roll is stamped');

select throws_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"Chest"}', 'party', '94370000-0000-4000-8000-0000000000f6') $$,
  '22023', 'A container is given whole', 'party row: part of a container is refused (fails if the container guard is dropped)');
select lives_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'stash', null, 2, 'DM', '{"item_name":"Chest"}', 'party', '94370000-0000-4000-8000-0000000000f6') $$, 'the give goes through');
select ok((select carried_by from public.party_inventory where id = '94370000-0000-4000-8000-0000000000f6') is null,
  'party row: a whole container moves to the stash');

-- ── give_item: from an NPC row ──────────────────────────────────────────────
select lives_ok($$ select public.give_item('94370000-0000-4000-8000-0000000000c1', 'stash', null, 2, 'DM', '{"item_name":"LIES"}', 'npc', '94370000-0000-4000-8000-0000000000b1') $$, 'the give goes through');
select is((select quantity from public.npc_inventory where id = '94370000-0000-4000-8000-0000000000b1'), 1, 'npc row: decremented');
select is((select count(*)::int from public.party_inventory
           where campaign_id = '94370000-0000-4000-8000-0000000000c1' and name = 'Dagger' and carried_by is null and quantity = 2), 1,
  'npc row to the stash: delivered once under the row''s name');
select is((select count(*)::int from public.party_inventory where name = 'LIES'), 0, 'npc row: the client''s name never reaches the pack');
insert into res select 'npc', (public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"LIES","notes":"LIES"}', 'npc', '94370000-0000-4000-8000-0000000000b2')).id;
select is(pg_temp.meta('npc') ->> 'item_name', 'Coin purse', 'npc row: item identity comes from the row');
select ok(not (pg_temp.meta('npc') ? 'notes'),
  'npc row: the DM''s private notes never reach the drop (fails if the pack''s notes are copied for an NPC too)');
select is((select count(*)::int from public.npc_inventory where id = '94370000-0000-4000-8000-0000000000b2'), 0, 'npc row, whole: deleted');

-- ── a drop out of a pack keeps what the row knew ────────────────────────────
insert into res select 'wand', (public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"x"}', 'party', '94370000-0000-4000-8000-000000000101')).id;
select pg_temp.as_user(3);
select lives_ok($$ select public.claim_item_drop((select id from res where tag = 'wand'), 'Hero two', '94370000-0000-4000-8000-0000000000e2') $$, 'the wand is claimed back');
select results_eq(
  $$ select quantity, current_charges, curse_revealed, notes, is_attuned from public.party_inventory
     where campaign_id = '94370000-0000-4000-8000-0000000000c1' and name = 'Old wand' and carried_by = '94370000-0000-4000-8000-0000000000e2' order by current_charges nulls last $$,
  $$ values (1, 3, true, 'hums', true), (1, null::integer, false, null::text, false) $$,
  'charges, curse, notes and attunement arrive, on a row of their own (fails if any is dropped, or the wand is stacked onto the plain one)');

select pg_temp.as_user(1);
insert into res select 'satchel', (public.give_item('94370000-0000-4000-8000-0000000000c1', 'free', null, 1, 'DM', '{"item_name":"x"}', 'party', '94370000-0000-4000-8000-000000000110')).id;
select results_eq(
  $$ select name, carried_by, container_id, location from public.party_inventory
     where id in ('94370000-0000-4000-8000-000000000111', '94370000-0000-4000-8000-000000000112') order by name $$,
  $$ values ('Map', '94370000-0000-4000-8000-0000000000e1'::uuid, null::uuid, 'backpack'), ('Pouch', '94370000-0000-4000-8000-0000000000e1'::uuid, null::uuid, 'backpack') $$,
  'while the satchel is on the table its contents sit loose with the carrier (fails if they are left pointing at a container that is gone)');
-- Two things are taken in hand before anyone takes the satchel.
update public.party_inventory set carried_by = null where id = '94370000-0000-4000-8000-000000000114';
update public.party_inventory set is_attuned = true where id = '94370000-0000-4000-8000-000000000115';
select pg_temp.as_user(3);
select throws_ok($$ select public.grab_item_drop((select id from res where tag = 'satchel'), 0, null, 'Hero two', '94370000-0000-4000-8000-0000000000e2') $$,
  'P0001', 'Grab at least one', 'a grab of nothing is refused (fails if it delivers an empty row that takes the contents)');
select lives_ok($$ select public.claim_item_drop((select id from res where tag = 'satchel'), 'Hero two', '94370000-0000-4000-8000-0000000000e2') $$, 'the satchel is claimed');
select is((select count(*)::int from public.party_inventory inside join public.party_inventory bag on bag.id = inside.container_id
           where bag.name = 'Satchel' and bag.carried_by = '94370000-0000-4000-8000-0000000000e2' and inside.carried_by = '94370000-0000-4000-8000-0000000000e2' and inside.location = 'container'
             and inside.name in ('Map', 'Pouch')), 2,
  'the contents arrive inside the satchel, with its taker (fails if they stay with the old carrier)');
select is((select carried_by from public.party_inventory where id = '94370000-0000-4000-8000-000000000113'), '94370000-0000-4000-8000-0000000000e2'::uuid,
  'what is in the pouch inside the satchel comes too');
select ok((select carried_by is null and container_id is null from public.party_inventory where id = '94370000-0000-4000-8000-000000000114'),
  'a thing moved since is not pulled back into the satchel');
select is((select carried_by from public.party_inventory where id = '94370000-0000-4000-8000-000000000115'), '94370000-0000-4000-8000-0000000000e1'::uuid,
  'a thing attuned since stays with whoever attuned to it (fails if only the carrier is checked)');

-- A client writes none of those keys.
select pg_temp.as_user(2);
insert into public.campaign_messages (id, campaign_id, user_id, message, type, metadata)
values ('94370000-0000-4000-8000-000000000120', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000002', 'forged', 'item_drop',
  '{"item_name":"Pebble","quantity":1,"quantity_remaining":1,"claims":[],"claimed_by_user_id":null,"current_charges":9,"curse_revealed":true,"notes":"x","contents":["94370000-0000-4000-8000-000000000102"],"contents_from":"94370000-0000-4000-8000-0000000000e2"}');
select ok(not (select metadata ?| array['current_charges', 'curse_revealed', 'notes', 'contents', 'contents_from'] from public.campaign_messages where id = '94370000-0000-4000-8000-000000000120'),
  'a client-written drop loses the pack keys (fails if they are kept: a claim would pull another hero''s row into a player''s bag)');
select pg_temp.as_user(1);

-- ── split_coins ─────────────────────────────────────────────────────────────
select pg_temp.as_user(2);
select throws_ok($$ select public.split_coins('94370000-0000-4000-8000-0000000000c1', '{"gp":10}', 'Spoils', 'P') $$,
  '42501', 'Only the DM can split coins', 'split_coins: a player cannot split (fails if the guard is dropped)');
select pg_temp.as_user(5);
select throws_ok($$ select public.split_coins('94370000-0000-4000-8000-0000000000c1', '{"gp":10}', 'Spoils', 'DM two') $$,
  '42501', 'Only the DM can split coins', 'split_coins: the DM of another campaign cannot split here');
select pg_temp.as_user(1);
insert into res select 'split', (public.split_coins('94370000-0000-4000-8000-0000000000c1', '{"gp":10}', 'Spoils', 'DM')).id;
select is(pg_temp.meta('split') -> 'split' -> 'share', '{"gp":3}'::jsonb, 'split 10 gp between 3: each gets 3 (fails on an off-by-one in the share)');
select is(pg_temp.meta('split') -> 'split' -> 'remainder', '{"gp":1}'::jsonb, 'split: the 1 gp that does not divide is recorded as the remainder');
select is(pg_temp.meta('split') -> 'coins', '{"gp":9}'::jsonb, 'split: coins is what was given out (9), not the 10 offered');
select is((select count(*)::int from public.party_members where id in ('94370000-0000-4000-8000-0000000000e1', '94370000-0000-4000-8000-0000000000e2', '94370000-0000-4000-8000-0000000000e3') and coins = '{"gp":3}'), 3,
  'split: every living hero''s purse got 3 gp');
select is((select coins from public.party_members where id = '94370000-0000-4000-8000-0000000000e4'), '{}'::jsonb,
  'split: the fallen hero is skipped (fails if the memorial filter is dropped)');
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.meta('split') -> 'split' -> 'members') m where m ->> 'party_member_id' = '94370000-0000-4000-8000-0000000000e4')
          and jsonb_array_length(pg_temp.meta('split') -> 'split' -> 'members') = 3,
  'split: the card lists the three recipients and not the fallen hero');
select throws_ok($$ select public.split_coins('94370000-0000-4000-8000-0000000000c1', '{"gp":2}', 'Crumbs', 'DM') $$,
  '22023', 'Nothing to give each of them', 'split: coins that cannot reach everyone are refused, not posted as an empty card');
select is((select coins from public.party_members where id = '94370000-0000-4000-8000-0000000000e1'), '{"gp":3}'::jsonb, 'split: a refused split changes no purse');
select throws_ok($$ select public.split_coins('94370000-0000-4000-8000-0000000000c1', '{"zz":9}', 'Odd', 'DM') $$,
  '22023', 'Invalid coins', 'split: a coin the campaign does not have is refused');
select pg_temp.as_user(2);
select throws_ok($$ select public.claim_currency_drop((select id from res where tag = 'split'), 'Player two', '94370000-0000-4000-8000-0000000000e1') $$,
  'P0001', 'Already claimed', 'a split card cannot be claimed again (fails if split_coins leaves it unclaimed: a hero could take a second share)');

select pg_temp.as_user(1);
select throws_ok($$ select public.split_coins('94370000-0000-4000-8000-0000000000c3', '{"gp":10}', 'Spoils', 'DM') $$,
  '22023', 'There is no one in the party to split with', 'split: a campaign with no living hero is refused, not posted as an empty card');

-- A client can never write a split card.
select pg_temp.as_user(1);
insert into public.campaign_messages (id, campaign_id, user_id, message, type, metadata)
values ('94370000-0000-4000-8000-0000000000d1', '94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-000000000001', 'forged', 'currency_drop',
  '{"coins":{"gp":1},"split":{"share":{"gp":1},"remainder":{},"members":[],"acks":[]}}');
select ok(not (select metadata ? 'split' from public.campaign_messages where id = '94370000-0000-4000-8000-0000000000d1'),
  'a client-written currency_drop loses its split (fails if the strip trigger is removed)');

-- ── give_coins_drop ─────────────────────────────────────────────────────────
select pg_temp.as_user(2);
select throws_ok($$ select public.give_coins_drop('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-0000000000e1', '{"gp":5}', 'Reward', 'P') $$,
  '42501', 'Only the DM can give coins', 'give_coins_drop: a player cannot mint coins for themselves');
select pg_temp.as_user(5);
select throws_ok($$ select public.give_coins_drop('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-0000000000e1', '{"gp":5}', 'Reward', 'DM two') $$,
  '42501', 'Only the DM can give coins', 'give_coins_drop: the DM of another campaign cannot give here');
select pg_temp.as_user(1);
insert into res select 'coins', (public.give_coins_drop('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-0000000000e1', '{"gp":5}', 'Reward', 'DM')).id;
select is((select coins from public.party_members where id = '94370000-0000-4000-8000-0000000000e1'), '{"gp":8}'::jsonb,
  'give_coins_drop: the hero''s purse is credited (3 from the split + 5)');
select is(pg_temp.meta('coins') ->> 'claimed_party_member_id', '94370000-0000-4000-8000-0000000000e1',
  'give_coins_drop: the line is claimed for that hero in the same call');
select throws_ok($$ select public.give_coins_drop('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-0000000000e4', '{"gp":5}', 'Reward', 'DM') $$,
  '22023', 'That character is no longer in the party', 'give_coins_drop: a fallen hero cannot be paid');

select throws_ok($$ select public.give_coins_drop('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-0000000000e1', '{}', 'Reward', 'DM') $$,
  '22023', 'Give at least one coin', 'give_coins_drop: no coins is refused');
select throws_ok($$ select public.give_coins_drop('94370000-0000-4000-8000-0000000000c1', '94370000-0000-4000-8000-0000000000e1', '{"zz":5}', 'Reward', 'DM') $$,
  '22023', 'Give at least one coin', 'give_coins_drop: a coin the campaign does not have is refused');

-- ── ack_coin_split ──────────────────────────────────────────────────────────
select pg_temp.as_user(4);
select throws_ok($$ select public.ack_coin_split((select id from res where tag = 'split')) $$,
  '42501', 'You are not part of this split', 'ack_coin_split: a member with no listed character cannot acknowledge (fails if any member may)');
select pg_temp.as_user(5);
select throws_ok($$ select public.ack_coin_split((select id from res where tag = 'split')) $$,
  '42501', 'Not a campaign member', 'ack_coin_split: the DM of another campaign cannot acknowledge');
select pg_temp.as_user(3);
select ok(public.ack_coin_split((select id from res where tag = 'split')) -> 'split' -> 'acks' ? '94370000-0000-4000-8000-0000000000e2',
  'ack_coin_split: the owner of a listed hero acknowledges for that hero');
select is(jsonb_array_length(public.ack_coin_split((select id from res where tag = 'split')) -> 'split' -> 'acks'), 1,
  'ack_coin_split: acknowledging twice does not duplicate (fails if the append is not idempotent)');
select pg_temp.as_user(2);
select is(jsonb_array_length(public.ack_coin_split((select id from res where tag = 'split')) -> 'split' -> 'acks'), 2,
  'ack_coin_split: a second recipient adds theirs and keeps the first');

select * from finish();
rollback;
