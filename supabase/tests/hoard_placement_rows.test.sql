-- #1449: the rows "Put in <place>" writes for a hoard. A typed-over item row has no item behind it and
-- quest_beat_loot_item_shape must refuse it (the Familiar refuses it up front); the rows it does build go in as one
-- insert, so a refused row saves nothing.
begin;

create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('14490000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hoard-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system)
values ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000001', 'Hoard campaign', 'dnd5e-2014');
insert into public.locations (id, user_id, campaign_id, name)
values ('14490000-0000-4000-8000-000000000020', '14490000-0000-4000-8000-000000000001', '14490000-0000-4000-8000-000000000010', 'Saltmere');
insert into public.library_items (id, name, rarity, source_document_key, source_record_key)
values ('hoard_test_ring', 'Test ring', 'rare', 'hoard-test', 'hoard-test-ring');

select throws_ok($$
  insert into public.loot_placements (campaign_id, location_id, kind, item_id, library_item_id, quantity, label, payload, source_type, sort_order)
  values ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000020', 'item', null, null, 1, 'A cracked mirror', '{}', 'prepared', 0)
$$, '23514', null, 'an item row with no item behind it is refused');

select throws_ok($$
  insert into public.loot_placements (campaign_id, location_id, kind, item_id, library_item_id, quantity, label, payload, source_type, sort_order)
  values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000020', 'currency', null, null, 1, 'Hoard', '{"coins":{"gp":5}}', 'prepared', 0),
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000020', 'item', null, null, 1, 'A cracked mirror', '{}', 'prepared', 1)
$$, '23514', null, 'a hoard with a typed-over item in one insert is refused whole');
select is((select count(*)::int from public.loot_placements where location_id = '14490000-0000-4000-8000-000000000020'), 0, 'and the coins before it were not saved');

select lives_ok($$
  insert into public.loot_placements (campaign_id, location_id, kind, item_id, library_item_id, quantity, label, payload, source_type, sort_order)
  values
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000020', 'currency', null, null, 1, 'Hoard', '{"coins":{"gp":5}}', 'prepared', 0),
    ('14490000-0000-4000-8000-000000000010', '14490000-0000-4000-8000-000000000020', 'item', null, 'hoard_test_ring', 1, '', '{}', 'prepared', 1)
$$, 'the rows the builder produces (coins, then items by reference) are accepted in one insert');

select * from finish();
rollback;
