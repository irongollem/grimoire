-- A class row answers with its definition's and subclass's feature maps (20261130154037, #911 wave 2b).
--
-- class_feature_map routes by class_definition_kind: a system row reads system_classes, a custom row custom_classes.
-- subclass_feature_map reads the row's custom subclass, and is null for a row with none. The grants path reads only
-- these two fields instead of every definition of the edition, so a wrong route is a character without its features.
--
--   1 Ann  owns e1 (system 2024 Cleric with a custom domain) and e2 (a custom class) at c1     2 Dan  DM of c1

begin;

create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('99500000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'class-maps-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 2) as n;

insert into public.campaigns (id, user_id, name, game_system) values
  ('99500000-0000-4000-8000-0000000000c1', '99500000-0000-4000-8000-000000000002', 'Dan''s table', 'dnd5e-2024');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('99500000-0000-4000-8000-0000000000c1', '99500000-0000-4000-8000-000000000002', 'dm', 'Dan'),
  ('99500000-0000-4000-8000-0000000000c1', '99500000-0000-4000-8000-000000000001', 'player', 'Ann')
on conflict (campaign_id, user_id) do update set role = excluded.role;

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp) values
  ('99500000-0000-4000-8000-0000000000e1', '99500000-0000-4000-8000-000000000001', '99500000-0000-4000-8000-000000000001',
   '99500000-0000-4000-8000-0000000000c1', 'Ann''s Cleric', '2024', 20, 20),
  ('99500000-0000-4000-8000-0000000000e2', '99500000-0000-4000-8000-000000000001', '99500000-0000-4000-8000-000000000001',
   '99500000-0000-4000-8000-0000000000c1', 'Ann''s Tinker', '2024', 20, 20);

insert into public.custom_subclasses (id, user_id, campaign_id, class_name, subclass_name, ruleset, features) values
  ('99500000-0000-4000-8000-0000000000d1', null, null, 'Cleric', 'Zzm Domain', '2024',
   '{"3": ["99500000-0000-4000-8000-0000000000f1"]}'::jsonb);
insert into public.custom_classes (id, user_id, campaign_id, class_name, ruleset, features) values
  ('99500000-0000-4000-8000-0000000000b1', '99500000-0000-4000-8000-000000000002', '99500000-0000-4000-8000-0000000000c1',
   'Zzm Tinker', '2024', '{"1": ["99500000-0000-4000-8000-0000000000f2"]}'::jsonb);

-- e1: the system 2024 Cleric with the custom domain; e2: the custom Tinker, no subclass.
insert into public.character_classes
  (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind,
   subclass_name, subclass_definition_id)
select '99500000-0000-4000-8000-0000000000a1', '99500000-0000-4000-8000-0000000000e1', 'Cleric', 3, true, sc.id, 'system',
       'Zzm Domain', '99500000-0000-4000-8000-0000000000d1'
  from public.system_classes sc where sc.ruleset = '2024' and sc.class_name = 'Cleric';
insert into public.character_classes
  (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
values ('99500000-0000-4000-8000-0000000000a2', '99500000-0000-4000-8000-0000000000e2', 'Zzm Tinker', 1, true,
        '99500000-0000-4000-8000-0000000000b1', 'custom');

select is(
  (select public.class_feature_map(cc) from public.character_classes cc where cc.id = '99500000-0000-4000-8000-0000000000a1'),
  (select sc.features from public.system_classes sc where sc.ruleset = '2024' and sc.class_name = 'Cleric'),
  'a system row answers with its system class''s feature map');
select is(
  (select public.class_feature_map(cc) from public.character_classes cc where cc.id = '99500000-0000-4000-8000-0000000000a2'),
  '{"1": ["99500000-0000-4000-8000-0000000000f2"]}'::jsonb,
  'a custom row answers with its custom class''s map, not a system class''s');
select is(
  (select public.subclass_feature_map(cc) from public.character_classes cc where cc.id = '99500000-0000-4000-8000-0000000000a1'),
  '{"3": ["99500000-0000-4000-8000-0000000000f1"]}'::jsonb,
  'a row with a subclass answers with that subclass''s map');
select is(
  (select public.subclass_feature_map(cc) from public.character_classes cc where cc.id = '99500000-0000-4000-8000-0000000000a2'),
  null,
  'a row with no subclass answers null');

-- The player who owns the character reads both fields through PostgREST's computed-field path, as the client does.
select set_config('request.jwt.claims', '{"sub":"99500000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(
  (select public.class_feature_map(cc) from public.character_classes cc where cc.id = '99500000-0000-4000-8000-0000000000a2'),
  '{"1": ["99500000-0000-4000-8000-0000000000f2"]}'::jsonb,
  'the character''s player reads the map of a custom class the DM made for the table');

select * from finish();
rollback;
