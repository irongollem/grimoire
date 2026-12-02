-- #911 wave 10: a spell on a species trait is had by whoever holds the trait, from the level that grants it, and goes with it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91110000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'trait-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('91110000-0000-4000-8000-000000000010', '91110000-0000-4000-8000-000000000001', 'Traits', 'dnd5e-2024');
insert into public.spells (id, user_id, campaign_id, name, level, casting_time, range, duration, description, classes) values
  ('91110000-0000-4000-8000-000000000021', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'Salt Light', 0, 'Action', '60 ft.', 'Instantaneous', 'x', array['Wizard']),
  ('91110000-0000-4000-8000-000000000022', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'Tide Step', 2, 'Action', 'Self', 'Instantaneous', 'x', array['Wizard']);
insert into public.class_features (id, user_id, campaign_id, name, kind, mechanics) values
  ('91110000-0000-4000-8000-000000000031', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'Born Salt', 'species_trait',
   '{"grants":{"spells":[{"spell_id":"91110000-0000-4000-8000-000000000021","casting_ability":"cha"},{"spell_id":"no_such_spell"}]}}'),
  ('91110000-0000-4000-8000-000000000032', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'Old Salt', 'species_trait',
   '{"grants":{"spells":[{"spell_id":"91110000-0000-4000-8000-000000000022","free_cast":{"uses":1,"resets_on":"long_rest"}}]}}'),
  ('91110000-0000-4000-8000-000000000033', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'A Gift', 'feature',
   '{"grants":{"spells":[{"spell_id":"91110000-0000-4000-8000-000000000022"}]}}');
insert into public.species (id, user_id, campaign_id, name, features, subraces) values
  ('91110000-0000-4000-8000-000000000041', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'Saltborn',
   '{"1":["91110000-0000-4000-8000-000000000031"],"3":["91110000-0000-4000-8000-000000000032"]}', null),
  ('91110000-0000-4000-8000-000000000042', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'Plainfolk', '{}', null);
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset, species_id) values
  ('91110000-0000-4000-8000-000000000051', '91110000-0000-4000-8000-000000000001', '91110000-0000-4000-8000-000000000010', 'Sal', 'x', '2024', '91110000-0000-4000-8000-000000000041');

create function pg_temp.rows() returns text language sql as $$
  select string_agg(s.name || ':' || cs.source_type || ':' || cs.source_label || ':' || coalesce(cs.uses_per_day::text, '-') || ':' || (cs.granted_by_feature is not null), ', ' order by s.name, cs.source_type)
    from public.character_spells cs join public.spells s on s.id::text = cs.spell_id
   where cs.party_member_id = '91110000-0000-4000-8000-000000000051';
$$;

select is(pg_temp.rows(), 'Salt Light:racial:Born Salt:-:true', 'the trait''s spell is had at once; one that exists nowhere is not');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91110000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'other-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.spells (id, user_id, name, level, casting_time, range, duration, description, classes) values
  ('91110000-0000-4000-8000-000000000023', '91110000-0000-4000-8000-000000000002', 'Private', 1, 'Action', 'Self', 'x', 'x', array['Wizard']);
update public.class_features set mechanics = jsonb_set(mechanics, '{grants,spells,1,spell_id}', '"91110000-0000-4000-8000-000000000023"') where id = '91110000-0000-4000-8000-000000000031';
select is(pg_temp.rows(), 'Salt Light:racial:Born Salt:-:true', 'a trait that names somebody else''s private spell does not give it');
select is((select casting_ability from public.character_spells where party_member_id = '91110000-0000-4000-8000-000000000051'), 'cha', 'with the trait''s ability');
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
select '91110000-0000-4000-8000-000000000061', '91110000-0000-4000-8000-000000000051', 'Fighter', 3, true, id, 'system' from public.system_classes where class_name = 'Fighter' and ruleset = '2024';
select is(pg_temp.rows(), 'Salt Light:racial:Born Salt:-:true, Tide Step:racial:Old Salt:1:true', 'a trait of a later level comes with that level');
select is((select uses_remaining from public.character_spells cs where cs.spell_id = '91110000-0000-4000-8000-000000000022'), 1, 'its free cast unspent');
update public.character_spells set uses_remaining = 0 where spell_id = '91110000-0000-4000-8000-000000000022';
update public.character_classes set levels = 4 where id = '91110000-0000-4000-8000-000000000061';
select is((select uses_remaining from public.character_spells cs where cs.spell_id = '91110000-0000-4000-8000-000000000022'), 0, 'a level does not give a spent cast back');
update public.character_classes set levels = 2 where id = '91110000-0000-4000-8000-000000000061';
select is(pg_temp.rows(), 'Salt Light:racial:Born Salt:-:true', 'a level taken back takes its spell along');

insert into public.character_spells (party_member_id, spell_id, source_type, source_label) values
  ('91110000-0000-4000-8000-000000000051', '91110000-0000-4000-8000-000000000022', 'racial', 'My own');
update public.character_classes set levels = 3 where id = '91110000-0000-4000-8000-000000000061';
select is(pg_temp.rows(), 'Salt Light:racial:Born Salt:-:true, Tide Step:racial:My own:-:false', 'a spell somebody added is not taken over');
update public.party_members set species_id = '91110000-0000-4000-8000-000000000042' where id = '91110000-0000-4000-8000-000000000051';
select is(pg_temp.rows(), 'Tide Step:racial:My own:-:false', 'another species takes the first one''s spells along and leaves what was added');
update public.party_members set class_choices = '{"granted_features":["91110000-0000-4000-8000-000000000033"]}' where id = '91110000-0000-4000-8000-000000000051';
select is(pg_temp.rows(), 'Tide Step:other:A Gift:-:true, Tide Step:racial:My own:-:false', 'a feature the DM gave brings its spell');
update public.party_members set class_choices = '{}', species_id = '91110000-0000-4000-8000-000000000041' where id = '91110000-0000-4000-8000-000000000051';
update public.class_features set mechanics = '{}' where id = '91110000-0000-4000-8000-000000000031';
select is(pg_temp.rows(), 'Tide Step:racial:My own:-:false', 'an author''s edit of the trait reaches who has it');
update public.class_features set mechanics = '{"grants":{"spells":[{"spell_id":"91110000-0000-4000-8000-000000000021"}]}}' where id = '91110000-0000-4000-8000-000000000031';
update public.species set features = '{}' where id = '91110000-0000-4000-8000-000000000041';
select is(pg_temp.rows(), 'Tide Step:racial:My own:-:false', 'and so does taking it off the species');

select set_config('request.jwt.claims', '{"sub":"91110000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into public.character_spells (party_member_id, spell_id, source_type, source_label, granted_by_feature)
                    values ('91110000-0000-4000-8000-000000000051', '91110000-0000-4000-8000-000000000021', 'racial', 'x', '91110000-0000-4000-8000-000000000031') $$,
  '42501', 'Granted spells are written by the server', 'nobody writes a granted spell themselves');
reset role;
-- Bug caught: the guard not fired by the one column it was widened for.
update public.party_members set class_choices = '{"granted_features":["91110000-0000-4000-8000-000000000033"]}' where id = '91110000-0000-4000-8000-000000000051';
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('91110000-0000-4000-8000-000000000010', '91110000-0000-4000-8000-000000000001', 'dm', 'Dana', '91110000-0000-4000-8000-000000000051')
on conflict (campaign_id, user_id) do update set party_member_id = excluded.party_member_id;
set local role authenticated;
select throws_ok($$ update public.character_spells set granted_by_feature = null where party_member_id = '91110000-0000-4000-8000-000000000051' and granted_by_feature is not null $$,
  '42501', 'Granted spells are written by the server', 'nor makes a granted one their own');
reset role;
update public.campaign_members set party_member_id = null where campaign_id = '91110000-0000-4000-8000-000000000010';

-- Bug caught: copying a character whose trait gives a spell refused, because its copy was given the spell before the original's was copied.
update public.species set features = '{"1":["91110000-0000-4000-8000-000000000031"]}' where id = '91110000-0000-4000-8000-000000000041';
update public.character_spells set uses_remaining = 0 where party_member_id = '91110000-0000-4000-8000-000000000051';
create function pg_temp.spells_of(p_member uuid) returns text language sql as $$
  select string_agg(s.name || ':' || cs.source_type || ':' || (cs.granted_by_feature is not null), ', ' order by s.name, cs.source_type)
    from public.character_spells cs join public.spells s on s.id::text = cs.spell_id where cs.party_member_id = p_member;
$$;
create temp table copied on commit drop as
  select private.copy_party_member('91110000-0000-4000-8000-000000000051', '{"name":"Sal (copy)"}'::jsonb) as id;
select is(pg_temp.spells_of((select id from copied)), 'Salt Light:racial:true, Tide Step:other:true, Tide Step:racial:false',
  'a copy of a character has its spells, the given ones still given');
delete from public.party_members where id = (select id from copied);

-- Bug caught: the demo refused for every new account once a character of its template had a trait spell.
update public.campaigns set demo_template = true where id = '91110000-0000-4000-8000-000000000010';
create temp table demo on commit drop as
  select private.copy_demo_template('91110000-0000-4000-8000-000000000010', '91110000-0000-4000-8000-000000000002', 'v-test') as id;
select is(pg_temp.spells_of((select pm.id from public.party_members pm, demo where pm.campaign_id = demo.id)),
  'Salt Light:racial:true, Tide Step:other:true, Tide Step:racial:false', 'the demo''s copy has them too');
select is((select count(*)::integer from public.character_spells cs join public.party_members pm on pm.id = cs.party_member_id, demo
            where pm.campaign_id = demo.id and cs.granted_by_feature in ('91110000-0000-4000-8000-000000000031', '91110000-0000-4000-8000-000000000033')), 0,
  'from its own copy of the traits');

-- Bug caught: a converted character's trait spell put back to the other edition by the next sync, with its uses refilled.
insert into public.library_spells (id, name, level, school, casting_time, range, duration, conceptual_key, ruleset, source, source_title, source_document_key, source_record_key) values
  ('zz_tide_2024', 'Zz Tide', 1, 'evocation', 'Action', 'Self', 'x', 'zz_tide', '2024', 'zz', 'Zz', 'zz-2024', 'zz_tide_2024'),
  ('zz_tide_2014', 'Zz Tide', 1, 'evocation', 'Action', 'Self', 'x', 'zz_tide', '2014', 'zz', 'Zz', 'zz-2014', 'zz_tide_2014');
select set_config('test.old', 'zz_tide_2024', true), set_config('test.new', 'zz_tide_2014', true);
update public.class_features set mechanics = jsonb_build_object('grants', jsonb_build_object('spells', jsonb_build_array(
    jsonb_build_object('spell_id', current_setting('test.old'), 'free_cast', jsonb_build_object('uses', 1, 'resets_on', 'long_rest')))))
 where id = '91110000-0000-4000-8000-000000000031';
update public.character_spells set uses_remaining = 0 where party_member_id = '91110000-0000-4000-8000-000000000051' and spell_id = current_setting('test.old');
select private.convert_party_member_ruleset('91110000-0000-4000-8000-000000000051', '2014');
create function pg_temp.converted() returns text language sql as $$
  select string_agg(cs.spell_id || ' ' || cs.uses_remaining, ', ') from public.character_spells cs
   where cs.party_member_id = '91110000-0000-4000-8000-000000000051' and cs.granted_by_feature = '91110000-0000-4000-8000-000000000031';
$$;
select is(pg_temp.converted(), current_setting('test.new') || ' 0', 'a conversion gives a trait''s spell as the new edition has it');
update public.character_classes set levels = 4 where id = '91110000-0000-4000-8000-000000000061';
select is(pg_temp.converted(), current_setting('test.new') || ' 0', 'and the next level leaves it there, its use still spent');
update public.party_members set class_choices = '{}' where id = '91110000-0000-4000-8000-000000000051';
select is(pg_temp.converted(), current_setting('test.new') || ' 0', 'as does any other change');
select is((select count(*)::integer from private.content_nested_refs('feat', '91110000-0000-4000-8000-000000000032') where kind = 'spell'), 1,
  'a trait''s spell is something it points at');
select hasnt_column('public', 'species', 'granted_spells', 'the species keeps no list of its own');
select hasnt_column('public', 'library_species', 'granted_spells', 'nor does a library one');

select * from finish();
rollback;
