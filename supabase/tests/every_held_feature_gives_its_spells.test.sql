-- #1305 wave 4: a class feature's granted spells reach whoever holds it, and a grant "from level N" waits for that level.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91305000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w4-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('91305000-0000-4000-8000-000000000010', '91305000-0000-4000-8000-000000000001', 'Wave four', 'dnd5e-2024');
insert into public.spells (id, user_id, campaign_id, name, level, casting_time, range, duration, description, classes) values
  ('91305000-0000-4000-8000-000000000021', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Early Gift', 1, 'Action', 'Self', 'x', 'x', array['Wizard']),
  ('91305000-0000-4000-8000-000000000022', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Late Gift', 2, 'Action', 'Self', 'x', 'x', array['Wizard']),
  ('91305000-0000-4000-8000-000000000023', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Path Gift', 1, 'Action', 'Self', 'x', 'x', array['Wizard']),
  ('91305000-0000-4000-8000-000000000024', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Added Gift', 1, 'Action', 'Self', 'x', 'x', array['Wizard']);
insert into public.class_features (id, user_id, campaign_id, name, kind, mechanics) values
  ('91305000-0000-4000-8000-000000000031', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Gifted', 'feat',
   '{"grants":{"spells":[{"spell_id":"91305000-0000-4000-8000-000000000022"}]}}'),
  ('91305000-0000-4000-8000-000000000032', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Warden''s Gift', 'feature', '{}'),
  ('91305000-0000-4000-8000-000000000033', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Path Gift', 'feature',
   '{"grants":{"spells":[{"spell_id":"91305000-0000-4000-8000-000000000023"}]}}'),
  ('91305000-0000-4000-8000-000000000034', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Added Gift', 'feature',
   '{"grants":{"spells":[{"spell_id":"91305000-0000-4000-8000-000000000024"}]}}');
-- A class of this test's own, so the fixture needs no library: its level-1 feature carries the grant.
insert into public.custom_classes (id, user_id, campaign_id, class_name, features) values
  ('91305000-0000-4000-8000-000000000071', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Warden',
   '{"1":["91305000-0000-4000-8000-000000000032"]}'),
  ('91305000-0000-4000-8000-000000000072', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Rover', '{}');
insert into public.custom_subclasses (id, user_id, campaign_id, class_name, subclass_name, features) values
  ('91305000-0000-4000-8000-000000000073', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Warden', 'Pathfinder',
   '{"3":["91305000-0000-4000-8000-000000000033"]}');
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset) values
  ('91305000-0000-4000-8000-000000000051', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Wren', 'x', '2024');
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91305000-0000-4000-8000-000000000061', '91305000-0000-4000-8000-000000000051', 'Warden', 3, true, '91305000-0000-4000-8000-000000000071', 'custom');

create temp table held_feature as
select f.id, f.name from public.class_features f where f.id = '91305000-0000-4000-8000-000000000032';

create function pg_temp.rows() returns text language sql as $$
  select string_agg(s.name || ':' || cs.source_type || ':' || (cs.source_label = (select name from held_feature)) || ':' || (cs.granted_by_feature is not null), ', ' order by s.name)
    from public.character_spells cs join public.spells s on s.id::text = cs.spell_id
   where cs.party_member_id = '91305000-0000-4000-8000-000000000051';
$$;

select ok(exists (select 1 from private.character_features('91305000-0000-4000-8000-000000000051') h where h.feature_id = '91305000-0000-4000-8000-000000000032'), 'the Warden holds the feature that will carry the grant');

update public.class_features set mechanics = jsonb_set(coalesce(mechanics, '{}'::jsonb), '{grants}', jsonb_build_object('spells', jsonb_build_array(
    jsonb_build_object('spell_id', '91305000-0000-4000-8000-000000000021'),
    jsonb_build_object('spell_id', '91305000-0000-4000-8000-000000000022', 'level', 5))))
 where id = (select id from held_feature);
-- Bug caught: a class feature's grant reached nobody already past its level, because only the level-up wizard wrote it.
select is(pg_temp.rows(), 'Early Gift:other:true:true', 'a grant added to a class feature reaches who holds it, at once');
-- Bug caught: a grant "from level 5" given at level 3.
update public.character_classes set levels = 5 where id = '91305000-0000-4000-8000-000000000061';
select is(pg_temp.rows(), 'Early Gift:other:true:true, Late Gift:other:true:true', 'a grant from level 5 comes at class level 5');
update public.character_classes set levels = 4 where id = '91305000-0000-4000-8000-000000000061';
select is(pg_temp.rows(), 'Early Gift:other:true:true', 'and goes when the level is taken back');
-- A grant's level reads the class's level, not the character's: a level in another class does not bring it.
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91305000-0000-4000-8000-000000000062', '91305000-0000-4000-8000-000000000051', 'Rover', 3, false, '91305000-0000-4000-8000-000000000072', 'custom');
select is(pg_temp.rows() like '%Late Gift%', false, 'levels in another class do not count toward a class feature''s grant');
-- A feat's spells stay the level-up wizard's: its casting ability is the player's pick there.
update public.party_members set class_choices = '{"feats":["91305000-0000-4000-8000-000000000031"]}' where id = '91305000-0000-4000-8000-000000000051';
select is(pg_temp.rows() like '%Late Gift%', false, 'a feat''s grant is not synced');
-- Bug caught: a subclass set without a level change (a DM's correction) brought none of its features' spells.
update public.character_classes set subclass_name = 'Pathfinder', subclass_definition_id = '91305000-0000-4000-8000-000000000073'
 where id = '91305000-0000-4000-8000-000000000061';
select is(pg_temp.rows() like '%Path Gift%', true, 'a subclass set without a level change gives its features'' spells');
-- Bug caught: a feature added to the class's own list reached nobody until their next level change.
update public.custom_classes set features = '{"1":["91305000-0000-4000-8000-000000000032","91305000-0000-4000-8000-000000000034"]}'
 where id = '91305000-0000-4000-8000-000000000071';
select is(pg_temp.rows() like '%Added Gift%', true, 'a feature added to a class''s list gives its spells to who holds the class');
-- One spell, one row: a grant with no limited use takes a class pick's place, and is not picked again; a limited free
-- cast leaves the pick, which casts with slots.
insert into public.spells (id, user_id, campaign_id, name, level, casting_time, range, duration, description, classes) values
  ('91305000-0000-4000-8000-000000000025', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Hum', 0, 'Action', 'Self', 'x', 'x', array['Chanter']),
  ('91305000-0000-4000-8000-000000000026', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Drone', 0, 'Action', 'Self', 'x', 'x', array['Chanter']);
insert into public.class_features (id, user_id, campaign_id, name, kind, mechanics) values
  ('91305000-0000-4000-8000-000000000035', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Chanter''s Voice', 'feature', '{}');
insert into public.custom_classes (id, user_id, campaign_id, class_name, features, caster_type, spell_slots, cantrips_known) values
  ('91305000-0000-4000-8000-000000000074', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Chanter',
   '{"1":["91305000-0000-4000-8000-000000000035"]}', 'known',
   (select jsonb_agg('[2]'::jsonb) from generate_series(1, 20)), array_fill(2, array[20]));
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset) values
  ('91305000-0000-4000-8000-000000000052', '91305000-0000-4000-8000-000000000001', '91305000-0000-4000-8000-000000000010', 'Lark', 'x', '2024');
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91305000-0000-4000-8000-000000000063', '91305000-0000-4000-8000-000000000052', 'Chanter', 3, true, '91305000-0000-4000-8000-000000000074', 'custom');
insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id) values
  ('91305000-0000-4000-8000-000000000052', '91305000-0000-4000-8000-000000000025', 'class', '91305000-0000-4000-8000-000000000063');
update public.class_features set mechanics = '{"grants":{"spells":[{"spell_id":"91305000-0000-4000-8000-000000000025"},{"spell_id":"91305000-0000-4000-8000-000000000026","free_cast":{"uses":1,"resets_on":"long_rest"}}]}}'
 where id = '91305000-0000-4000-8000-000000000035';
create function pg_temp.lark(p_spell text) returns text language sql as $$
  select string_agg(cs.source_type, ', ' order by cs.source_type) from public.character_spells cs
   where cs.party_member_id = '91305000-0000-4000-8000-000000000052' and cs.spell_id = p_spell;
$$;
-- Bug caught: a grant arriving after the player had picked the same cantrip left both on the sheet, the pick still spending a slot.
select is(pg_temp.lark('91305000-0000-4000-8000-000000000025'), 'other', 'a grant takes the place of the class pick of the same spell');
-- Bug caught: the sheet's Learn put a class pick beside a spell a feature already gives.
select throws_ok($$insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id) values
  ('91305000-0000-4000-8000-000000000052', '91305000-0000-4000-8000-000000000025', 'class', '91305000-0000-4000-8000-000000000063')$$,
  '23505', 'Chanter''s Voice already gives this spell', 'a spell a feature gives outright is not picked again');
-- A limited free cast is not what a pick gives: the pick casts with slots, so it may stand beside it.
select lives_ok($$insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id) values
  ('91305000-0000-4000-8000-000000000052', '91305000-0000-4000-8000-000000000026', 'class', '91305000-0000-4000-8000-000000000063')$$,
  'a spell a feature gives only as a free cast can still be picked');
select is(pg_temp.lark('91305000-0000-4000-8000-000000000026'), 'class, other', 'and the free cast and the pick both stay');

delete from public.character_classes where party_member_id = '91305000-0000-4000-8000-000000000051';
select is(pg_temp.rows(), null, 'losing the class takes its feature''s spells along');

select * from finish();
rollback;
