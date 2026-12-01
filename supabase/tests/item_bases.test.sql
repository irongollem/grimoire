-- #1359 part b: an item entry on its bases (migration 20261201084744_items_on_bases).
--
--   1 Dana (DM, campaign owner)   2 Pat (plays e2)   3 Quinn (plays e3)
-- Every refusal is paired with the same statement succeeding on the same fixture (a positive control), so a pass proves the
-- guard and not a broken setup. Library rows are brought by the test: CI's fresh database holds none.
--
--   library: itb_longsword, itb_greatsword, itb_dagger (mundane weapons), itb_flame (an entry on the first two, named by
--   the default pattern), itb_wound (an entry on the first two with the pattern "{base} of Wounding"), itb_plain (no bases)
--   own: b1 an entry on the longsword and the greatsword

begin;

create extension if not exists pgtap with schema extensions;
select plan(48);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('13590000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'item-bases-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 3) as n;

insert into public.campaigns (id, user_id, name, game_system) values
  ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'Dana''s table', 'dnd5e-2014');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, is_dm_managed, ruleset) values
  ('13590000-0000-4000-8000-0000000000e2', '13590000-0000-4000-8000-000000000002', '13590000-0000-4000-8000-000000000002', '13590000-0000-4000-8000-0000000000c1', 'Pat''s knight', false, '2014'),
  ('13590000-0000-4000-8000-0000000000e3', '13590000-0000-4000-8000-000000000003', '13590000-0000-4000-8000-000000000003', '13590000-0000-4000-8000-0000000000c1', 'Quinn''s rogue', false, '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'dm', 'Dana', null),
  ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000002', 'player', 'Pat', '13590000-0000-4000-8000-0000000000e2'),
  ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000003', 'player', 'Quinn', '13590000-0000-4000-8000-0000000000e3')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.library_items (id, name, item_type, rarity, source, source_document_key, source_record_key) values
  ('itb_longsword', 'Longsword', 'weapon', 'mundane', 'itb', 'itb-test', 'longsword'),
  ('itb_greatsword', 'Greatsword', 'weapon', 'mundane', 'itb', 'itb-test', 'greatsword'),
  ('itb_dagger', 'Dagger', 'weapon', 'mundane', 'itb', 'itb-test', 'dagger'),
  ('itb_crossbow', 'Crossbow, hand', 'weapon', 'mundane', 'itb', 'itb-test', 'crossbow'),
  ('itb_chain', 'Chain mail', 'armor', 'mundane', 'itb', 'itb-test', 'chain'),
  ('itb_plain', 'Plain Ingot', 'crafting_material', 'mundane', 'itb', 'itb-test', 'plain');
insert into public.library_items (id, name, item_type, rarity, source, source_document_key, source_record_key, bases) values
  ('itb_flame', 'Flame Tongue', 'weapon', 'rare', 'itb', 'itb-test', 'flame', '{"items":[{"item":"itb_longsword"},{"item":"itb_greatsword"}]}'),
  ('itb_wound', 'Wounding', 'weapon', 'rare', 'itb', 'itb-test', 'wound', '{"name":"{base} of Wounding","items":[{"item":"itb_longsword"},{"item":"itb_greatsword"}]}');

insert into public.items (id, user_id, campaign_id, name, rarity, item_type, bases) values
  ('13590000-0000-4000-8000-0000000000b1', '13590000-0000-4000-8000-000000000001', '13590000-0000-4000-8000-0000000000c1', 'Frostbrand', 'very_rare', 'weapon',
   '{"items":[{"item":"itb_longsword"},{"item":"itb_greatsword"}]}');

insert into public.locations (id, user_id, campaign_id, name) values
  ('13590000-0000-4000-8000-0000000000d1', '13590000-0000-4000-8000-000000000001', '13590000-0000-4000-8000-0000000000c1', 'The Armoury');

-- ── The list on the entry ────────────────────────────────────────────────────
select lives_ok($$ update public.library_items set bases = '{"items":[{"item":"itb_longsword"},{"item":"itb_dagger"}]}' where id = 'itb_flame' $$,
  'positive control: a list of mundane library items is accepted');
select throws_ok($$ update public.library_items set bases = '{"items":[{"item":"itb_nonesuch"}]}' where id = 'itb_flame' $$,
  '23514', null, 'a base that is no library item is refused');
select throws_ok($$ update public.library_items set bases = '{"items":[{"item":"itb_longsword"},{"item":"itb_longsword"}]}' where id = 'itb_flame' $$,
  '23514', 'bases names the same item twice', 'the same base twice is refused');
select throws_ok($$ update public.library_items set bases = '{"items":[{"item":"itb_wound"}]}' where id = 'itb_flame' $$,
  '23514', null, 'a base that is itself an entry with bases (nested) is refused');
select throws_ok($$ update public.items set bases = '{"items":[{"item":"13590000-0000-4000-8000-0000000000b1"}]}' where id = '13590000-0000-4000-8000-0000000000b1' $$,
  '23514', null, 'an own item cannot be a base: a base is always a library item');
select throws_ok($$ update public.library_items set bases = '{"items":[]}' where id = 'itb_flame' $$,
  '23514', null, 'an empty list is refused by the shape check');
-- Put the entry back on the longsword and greatsword for what follows.
update public.library_items set bases = '{"items":[{"item":"itb_longsword"},{"item":"itb_greatsword"}]}' where id = 'itb_flame';

-- ── held_item_name ───────────────────────────────────────────────────────────
select is(private.held_item_name('Flame Tongue', '{"items":[{"item":"itb_longsword"}]}'::jsonb, 'itb_longsword'), 'Flame Tongue (Longsword)',
  'with no pattern an item is named "Entry (Base)"');
select is(private.held_item_name('Wounding', '{"name":"{base} of Wounding","items":[{"item":"itb_longsword"}]}'::jsonb, 'itb_greatsword'), 'Greatsword of Wounding',
  'the pattern places the base''s name');
-- As heldItem's baseInName (src/rules/items/heldItem.ts): a 2014 base's own spelling never reads inside another name.
select is(private.held_item_name('Weapon (+1)', '{"name":"{base} (+1)","items":[{"item":"itb_crossbow"}]}'::jsonb, 'itb_crossbow'), 'Hand Crossbow (+1)',
  '"Crossbow, hand" is turned round inside a name');
select is(private.held_item_name('Agile Armor', '{"name":"Agile {base}","items":[{"item":"itb_chain"}]}'::jsonb, 'itb_chain'), 'Agile Chain Mail',
  'and each of its words is capitalised');
select is(private.held_item_name('Flame Tongue', null, null), 'Flame Tongue', 'an item with no base keeps its own name');

-- ── A row that holds an entry names a base it lists ──────────────────────────
insert into public.party_inventory (id, campaign_id, user_id, library_item_id, base_library_item_id, name, quantity, carried_by) values
  ('13590000-0000-4000-8000-0000000000a1', '13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'itb_flame', 'itb_longsword', 'Flame Tongue (Longsword)', 3, '13590000-0000-4000-8000-0000000000e2');
select is((select base_library_item_id from public.party_inventory where id = '13590000-0000-4000-8000-0000000000a1'), 'itb_longsword',
  'positive control: a row holding an entry on a listed base is stored with it');

select throws_ok($$ insert into public.party_inventory (campaign_id, user_id, library_item_id, base_library_item_id, name, carried_by)
  values ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'itb_flame', 'itb_dagger', 'x', '13590000-0000-4000-8000-0000000000e2') $$,
  '23514', 'This item does not come on that base', 'a base the entry does not list is refused');
select throws_ok($$ insert into public.party_inventory (campaign_id, user_id, library_item_id, name, carried_by)
  values ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'itb_flame', 'x', '13590000-0000-4000-8000-0000000000e2') $$,
  '23514', 'This item comes on several bases, so one must be chosen', 'an entry with bases and none chosen is refused');
select throws_ok($$ insert into public.party_inventory (campaign_id, user_id, library_item_id, base_library_item_id, name, carried_by)
  values ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'itb_plain', 'itb_longsword', 'x', '13590000-0000-4000-8000-0000000000e2') $$,
  '23514', 'This item does not come on that base', 'an item with no bases cannot be held on one');
select lives_ok($$ insert into public.party_inventory (campaign_id, user_id, library_item_id, name, carried_by)
  values ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'itb_plain', 'Plain Ingot', '13590000-0000-4000-8000-0000000000e2') $$,
  'positive control: an item with no bases is held with none');
select lives_ok($$ insert into public.party_inventory (campaign_id, user_id, name, carried_by)
  values ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'A bloodied ledger', '13590000-0000-4000-8000-0000000000e2') $$,
  'free text with no catalogue entry needs no base');

-- A recipe ingredient with no base means any base will do; an output must name one.
insert into public.crafting_recipes (id, user_id, campaign_id, name) values
  ('13590000-0000-4000-8000-0000000000f1', '13590000-0000-4000-8000-000000000001', '13590000-0000-4000-8000-0000000000c1', 'Reforge');
select lives_ok($$ insert into public.crafting_recipe_ingredients (recipe_id, library_item_id, quantity) values ('13590000-0000-4000-8000-0000000000f1', 'itb_flame', 1) $$,
  'an ingredient that is an entry with bases may leave the base open: any base will do');
select throws_ok($$ insert into public.crafting_recipe_ingredients (recipe_id, library_item_id, base_library_item_id, quantity) values ('13590000-0000-4000-8000-0000000000f1', 'itb_flame', 'itb_dagger', 1) $$,
  '23514', 'This item does not come on that base', 'an ingredient that names a base must name one the entry lists');
select throws_ok($$ insert into public.crafting_recipe_outputs (recipe_id, library_item_id, quantity) values ('13590000-0000-4000-8000-0000000000f1', 'itb_flame', 1) $$,
  '23514', 'This item comes on several bases, so one must be chosen', 'an output must name its base');
select lives_ok($$ insert into public.crafting_recipe_outputs (recipe_id, library_item_id, base_library_item_id, quantity) values ('13590000-0000-4000-8000-0000000000f1', 'itb_flame', 'itb_greatsword', 1) $$,
  'positive control: an output on a listed base');

-- ── A shop: two bases of one item are two lines, the same base twice is not ──
insert into public.store_items (user_id, location_id, library_item_id, base_library_item_id) values
  ('13590000-0000-4000-8000-000000000001', '13590000-0000-4000-8000-0000000000d1', 'itb_flame', 'itb_longsword');
select lives_ok($$ insert into public.store_items (user_id, location_id, library_item_id, base_library_item_id) values ('13590000-0000-4000-8000-000000000001', '13590000-0000-4000-8000-0000000000d1', 'itb_flame', 'itb_greatsword') $$,
  'a shop may stock the same entry on a second base');
select throws_ok($$ insert into public.store_items (user_id, location_id, library_item_id, base_library_item_id) values ('13590000-0000-4000-8000-000000000001', '13590000-0000-4000-8000-0000000000d1', 'itb_flame', 'itb_longsword') $$,
  '23505', null, 'the same entry on the same base twice in one shop is refused');

-- ── Editing the entry never freezes or strips what is already held ───────────
update public.library_items set bases = '{"items":[{"item":"itb_longsword"}]}' where id = 'itb_flame';
select lives_ok($$ update public.party_inventory set base_library_item_id = base_library_item_id, notes = 'sharpened' where id = '13590000-0000-4000-8000-0000000000a1' $$,
  'a row on a base the entry still lists is untouched by an edit of the list');
select lives_ok($$ update public.store_items set base_library_item_id = base_library_item_id, sort_order = 4 where library_item_id = 'itb_flame' and base_library_item_id = 'itb_greatsword' $$,
  'a shop line on a base the entry no longer lists keeps saving: an unchanged reference is not judged again');
select throws_ok($$ insert into public.party_inventory (campaign_id, user_id, library_item_id, base_library_item_id, name, carried_by)
  values ('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'itb_flame', 'itb_greatsword', 'x', '13590000-0000-4000-8000-0000000000e2') $$,
  '23514', 'This item does not come on that base', 'but a new row can no longer be put on the base that was dropped');
update public.library_items set bases = '{"items":[{"item":"itb_longsword"},{"item":"itb_greatsword"}]}' where id = 'itb_flame';

-- ── Deleting the own entry takes the base with its reference ─────────────────
insert into public.party_inventory (id, campaign_id, user_id, item_id, base_library_item_id, name, quantity, carried_by) values
  ('13590000-0000-4000-8000-0000000000a2', '13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', '13590000-0000-4000-8000-0000000000b1', 'itb_greatsword', 'Frostbrand (Greatsword)', 1, '13590000-0000-4000-8000-0000000000e2');
select is((select base_library_item_id from public.party_inventory where id = '13590000-0000-4000-8000-0000000000a2'), 'itb_greatsword', 'positive control: the own entry is held on a base');
delete from public.items where id = '13590000-0000-4000-8000-0000000000b1';
select is((select item_id::text from public.party_inventory where id = '13590000-0000-4000-8000-0000000000a2'), null, 'deleting the entry sets the row''s reference to null');
select is((select base_library_item_id from public.party_inventory where id = '13590000-0000-4000-8000-0000000000a2'), null, 'and the base goes with it: a free-text row has none');

-- ── A drop delivered to a pack: two bases never merge, one base twice does ───
select private.deliver_item_drop('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001',
  '{"library_item_id":"itb_wound","base_library_item_id":"itb_longsword","item_name":"Longsword of Wounding","item_rarity":"rare"}'::jsonb, '13590000-0000-4000-8000-0000000000e3', 1);
select private.deliver_item_drop('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001',
  '{"library_item_id":"itb_wound","base_library_item_id":"itb_greatsword","item_name":"Greatsword of Wounding","item_rarity":"rare"}'::jsonb, '13590000-0000-4000-8000-0000000000e3', 1);
select is((select count(*)::int from public.party_inventory where library_item_id = 'itb_wound' and carried_by = '13590000-0000-4000-8000-0000000000e3'), 2,
  'the same entry on two bases is two rows');
select private.deliver_item_drop('13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001',
  '{"library_item_id":"itb_wound","base_library_item_id":"itb_longsword","item_name":"Longsword of Wounding","item_rarity":"rare"}'::jsonb, '13590000-0000-4000-8000-0000000000e3', 2);
select is((select quantity from public.party_inventory where library_item_id = 'itb_wound' and base_library_item_id = 'itb_longsword'), 3,
  'the same entry on the same base stacks');

-- ── Chat: a claimed drop, a given part-stack, a craft, a dispatch ────────────
insert into public.campaign_messages (id, campaign_id, user_id, sender_name, message, type, metadata) values
  ('13590000-0000-4000-8000-0000000000a9', '13590000-0000-4000-8000-0000000000c1', '13590000-0000-4000-8000-000000000001', 'Dana', 'dropped a Dagger of Wounding', 'item_drop',
   '{"library_item_id":"itb_wound","base_library_item_id":"itb_greatsword","item_name":"Greatsword of Wounding","item_rarity":"rare","quantity":1,"quantity_remaining":1,"claims":[]}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"13590000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select lives_ok($$ select public.claim_item_drop('13590000-0000-4000-8000-0000000000a9', 'Pat', '13590000-0000-4000-8000-0000000000e2') $$,
  'Pat claims the drop');
select is((select base_library_item_id from public.party_inventory where campaign_id = '13590000-0000-4000-8000-0000000000c1' and carried_by = '13590000-0000-4000-8000-0000000000e2' and library_item_id = 'itb_wound'), 'itb_greatsword',
  'the claimed row carries the base the drop named');

select lives_ok($$ select public.craft_apply('[]'::jsonb, 'success',
  '[{"campaign_id":"13590000-0000-4000-8000-0000000000c1","library_item_id":"itb_flame","base_library_item_id":"itb_greatsword","name":"Flame Tongue (Greatsword)","quantity":1,"carried_by":"13590000-0000-4000-8000-0000000000e2"}]'::jsonb) $$,
  'positive control: a craft that makes an entry on a listed base');
select is((select count(*)::int from public.party_inventory where library_item_id = 'itb_flame' and base_library_item_id = 'itb_greatsword' and carried_by = '13590000-0000-4000-8000-0000000000e2'), 1,
  'craft_apply wrote the crafted item with its base');
select throws_ok($$ select public.craft_apply('[]'::jsonb, 'success',
  '[{"campaign_id":"13590000-0000-4000-8000-0000000000c1","library_item_id":"itb_flame","name":"Flame Tongue","quantity":1,"carried_by":"13590000-0000-4000-8000-0000000000e2"}]'::jsonb) $$,
  '23514', 'This item comes on several bases, so one must be chosen', 'a craft that makes an entry with no base is refused');

select set_config('request.jwt.claims', '{"sub":"13590000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- Dana gives one of Pat's three Flame Tongues (longsword) to Quinn: the part-stack keeps its base.
select lives_ok($$ select public.give_inventory_item('13590000-0000-4000-8000-0000000000a1', '13590000-0000-4000-8000-0000000000e3', 1) $$,
  'the DM gives part of a stack');
select is((select count(*)::int from public.party_inventory where library_item_id = 'itb_flame' and base_library_item_id = 'itb_longsword' and carried_by = '13590000-0000-4000-8000-0000000000e3' and quantity = 1), 1,
  'the new row carries the base of the stack it was split from');
select is((select quantity from public.party_inventory where id = '13590000-0000-4000-8000-0000000000a1'), 2, 'and the rest stays with its holder');

-- dispatch_loot names the held item and carries the base on the drop.
reset role;
insert into public.loot_placements (id, campaign_id, kind, library_item_id, base_library_item_id, quantity, source_type, location_id) values
  ('13590000-0000-4000-8000-0000000000aa', '13590000-0000-4000-8000-0000000000c1', 'item', 'itb_wound', 'itb_greatsword', 1, 'prepared', '13590000-0000-4000-8000-0000000000d1');
select throws_ok($$ insert into public.loot_placements (campaign_id, kind, library_item_id, quantity, source_type, location_id)
  values ('13590000-0000-4000-8000-0000000000c1', 'item', 'itb_wound', 1, 'prepared', '13590000-0000-4000-8000-0000000000d1') $$,
  '23514', 'This item comes on several bases, so one must be chosen', 'prepared loot of an entry with bases must name its base');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"13590000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select * from public.dispatch_loot(array['13590000-0000-4000-8000-0000000000aa'::uuid], 'free') $$, 'the DM dispatches the loot');
reset role;
select is((select metadata->>'item_name' from public.campaign_messages where type = 'item_drop' and metadata->>'quest_loot_entry_id' = '13590000-0000-4000-8000-0000000000aa'), 'Greatsword of Wounding',
  'the drop is named by the entry''s pattern on the chosen base');
select is((select metadata->>'base_library_item_id' from public.campaign_messages where type = 'item_drop' and metadata->>'quest_loot_entry_id' = '13590000-0000-4000-8000-0000000000aa'), 'itb_greatsword',
  'and carries the base for whoever claims it');

-- Not yet identified, it looks like the base (an entry's own picture would give it away).
update public.library_items set image_url = 'https://x/greatsword.webp' where id = 'itb_greatsword';
update public.library_items set image_url = 'https://x/wounding.webp' where id = 'itb_wound';
insert into public.loot_placements (id, campaign_id, kind, library_item_id, base_library_item_id, quantity, source_type, location_id) values
  ('13590000-0000-4000-8000-0000000000ab', '13590000-0000-4000-8000-0000000000c1', 'item', 'itb_wound', 'itb_greatsword', 1, 'prepared', '13590000-0000-4000-8000-0000000000d1');
set local role authenticated;
select lives_ok($$ select * from public.dispatch_loot(array['13590000-0000-4000-8000-0000000000ab'::uuid], 'free') $$, 'the DM dispatches another');
reset role;
select is((select metadata->>'image_url' from public.campaign_messages where metadata->>'quest_loot_entry_id' = '13590000-0000-4000-8000-0000000000ab'), 'https://x/greatsword.webp',
  'an unidentified drop shows its base''s picture, never the entry''s');

-- The Vault finds an entry by what it comes on, and counts.
set local role authenticated;
select is((select r ->> 'base_count' from jsonb_array_elements(public.browse_items(array['itb-test'], '2014', null, 'greatsword') -> 'rows') r where r ->> 'id' = 'itb_flame'), '2',
  'searching a base finds the entry that comes on it, with how many it comes on');
select is((select count(*)::int from jsonb_array_elements(public.browse_items(array['itb-test'], '2014', null, 'dagger') -> 'rows') r where r ->> 'id' = 'itb_flame'), 0,
  'and a base it does not come on does not');
reset role;

-- A rolled chest holds references: the entry half is what the guard on shown items reads.
select is((select array_agg(i) from private.message_item_ids('{"rolled_atoms":[{"item_id":"13590000-0000-4000-8000-0000000000b1@itb_longsword"},{"item_id":"itb_flame@itb_longsword"}]}'::jsonb) i),
  array['13590000-0000-4000-8000-0000000000b1'::uuid], 'a chest''s own entry on a base is still an item to have been shown');

select * from finish();
rollback;
