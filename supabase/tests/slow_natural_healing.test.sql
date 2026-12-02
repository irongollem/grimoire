-- #911 wave 10: at a table with Slow Natural Healing, hit dice are spent at the end of a long rest, before it gives any back;
-- at any other table a long rest takes none.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91130000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'slow-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('91130000-0000-4000-8000-000000000010', '91130000-0000-4000-8000-000000000001', 'Slow', 'dnd5e-2014');
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset) values
  ('91130000-0000-4000-8000-000000000051', '91130000-0000-4000-8000-000000000001', '91130000-0000-4000-8000-000000000010', 'Sal', 'x', '2014');
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
select '91130000-0000-4000-8000-000000000061', '91130000-0000-4000-8000-000000000051', 'Fighter', 4, true, id, 'system' from public.system_classes where class_name = 'Fighter' and ruleset = '2014';

create function pg_temp.used() returns smallint language sql security definer as $$
  select hit_dice_used from public.character_classes where id = '91130000-0000-4000-8000-000000000061' $$;
grant execute on function pg_temp.used() to authenticated;
select set_config('request.jwt.claims', '{"sub":"91130000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select lives_ok($$ select public.take_spellcasting_rest('91130000-0000-4000-8000-000000000051', 'long', '{"91130000-0000-4000-8000-000000000061":3}') $$, 'a long rest without the rule');
select is(pg_temp.used()::integer, 0, 'takes no hit dice, whatever it is sent');
insert into public.campaign_rules (campaign_id, rule_key, enabled) values ('91130000-0000-4000-8000-000000000010', 'slow_natural_healing', true);
select lives_ok($$ select public.take_spellcasting_rest('91130000-0000-4000-8000-000000000051', 'long', '{"91130000-0000-4000-8000-000000000061":3}') $$, 'with the rule');
select is(pg_temp.used()::integer, 1, 'three are spent and half of four come back');
select throws_ok($$ select public.take_spellcasting_rest('91130000-0000-4000-8000-000000000051', 'long', '{"91130000-0000-4000-8000-000000000061":4}') $$,
  '22023', 'Not that many hit dice left', 'and never more than are left');
update public.campaign_rules set enabled = false where campaign_id = '91130000-0000-4000-8000-000000000010';
select lives_ok($$ select public.take_spellcasting_rest('91130000-0000-4000-8000-000000000051', 'long', '{"91130000-0000-4000-8000-000000000061":4}') $$, 'the rule off again, the dice are ignored again');

select * from finish();
rollback;
