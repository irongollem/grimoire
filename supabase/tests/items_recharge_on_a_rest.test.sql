-- #1403: a magic item's spent charges come back on the rest its recharge names, and only those of what the character carries.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91403000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'charges-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('91403000-0000-4000-8000-000000000010', '91403000-0000-4000-8000-000000000001', 'Charges', 'dnd5e-2024');
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset) values
  ('91403000-0000-4000-8000-000000000051', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000010', 'Wand-bearer', 'x', '2024'),
  ('91403000-0000-4000-8000-000000000052', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000010', 'Someone else', 'x', '2024');
insert into public.items (id, user_id, campaign_id, name, item_type, charges, recharge) values
  ('91403000-0000-4000-8000-000000000021', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000010', 'Dawn Wand', 'wand', 7, '{"when":"dawn","regain":"1d6+1"}'),
  ('91403000-0000-4000-8000-000000000022', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000010', 'Breath Flask', 'wondrous_item', 3, '{"when":"short_rest","regain":"all"}'),
  ('91403000-0000-4000-8000-000000000023', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000010', 'Spent Rod', 'rod', 5, null);
insert into public.party_inventory (id, campaign_id, user_id, carried_by, item_id, name, current_charges) values
  ('91403000-0000-4000-8000-000000000031', '91403000-0000-4000-8000-000000000010', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000051', '91403000-0000-4000-8000-000000000021', 'Dawn Wand', 2),
  ('91403000-0000-4000-8000-000000000032', '91403000-0000-4000-8000-000000000010', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000051', '91403000-0000-4000-8000-000000000022', 'Breath Flask', 0),
  ('91403000-0000-4000-8000-000000000033', '91403000-0000-4000-8000-000000000010', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000051', '91403000-0000-4000-8000-000000000023', 'Spent Rod', 1),
  ('91403000-0000-4000-8000-000000000034', '91403000-0000-4000-8000-000000000010', '91403000-0000-4000-8000-000000000001', '91403000-0000-4000-8000-000000000052', '91403000-0000-4000-8000-000000000021', 'Dawn Wand', 2);

create function pg_temp.left_of(p uuid) returns integer language sql as $$ select current_charges from public.party_inventory where id = p $$;

-- Bug caught: a wand recharging "at dawn" on a short rest.
select private.recharge_carried_items('91403000-0000-4000-8000-000000000051', 'short');
select is(pg_temp.left_of('91403000-0000-4000-8000-000000000031'), 2, 'a dawn recharge waits for the long rest');
select is(pg_temp.left_of('91403000-0000-4000-8000-000000000032'), null, 'a short-rest recharge of "all" fills the item (null is full)');

select private.recharge_carried_items('91403000-0000-4000-8000-000000000051', 'long');
-- 2 + 1d6+1 is 4 to 9, capped at 7: either 4 to 6 left, or full.
select ok(coalesce(pg_temp.left_of('91403000-0000-4000-8000-000000000031'), 7) between 4 and 7, 'a dawn recharge rolls its dice on the long rest');
select ok(pg_temp.left_of('91403000-0000-4000-8000-000000000031') is null or pg_temp.left_of('91403000-0000-4000-8000-000000000031') < 7, 'never above the maximum: reaching it stores full');
select is(pg_temp.left_of('91403000-0000-4000-8000-000000000033'), 1, 'an item with no recharge gets nothing back');
-- Bug caught: another character's copy of the same wand refilled by this character's rest.
select is(pg_temp.left_of('91403000-0000-4000-8000-000000000034'), 2, 'only what the resting character carries');

-- Through the rest itself, as the DM: the rest reports what came back.
update public.party_inventory set current_charges = 0 where id = '91403000-0000-4000-8000-000000000032';
select set_config('request.jwt.claims', '{"sub":"91403000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(jsonb_array_length(public.take_spellcasting_rest('91403000-0000-4000-8000-000000000051', 'short') -> 'items_recharged'), 1,
  'a short rest recharges the flask and says so');
reset role;
select is(pg_temp.left_of('91403000-0000-4000-8000-000000000032'), null, 'and the flask is full');

select * from finish();
rollback;
