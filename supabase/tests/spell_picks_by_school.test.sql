-- #1296: a class feature's spell pick with no lists takes any class's list, and its schools limit what it takes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91296000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'schools-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('91296000-0000-4000-8000-000000000010', '91296000-0000-4000-8000-000000000001', 'Schools', 'dnd5e-2024');
insert into public.spells (id, user_id, campaign_id, name, level, school, casting_time, range, duration, description, classes) values
  ('91296000-0000-4000-8000-000000000021', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Far Glimpse', 1, 'divination', 'Action', 'Self', 'x', 'x', array['Bard']),
  ('91296000-0000-4000-8000-000000000022', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Spark Burst', 1, 'evocation', 'Action', '60 ft', 'x', 'x', array['Bard']),
  ('91296000-0000-4000-8000-000000000023', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Deep Glimpse', 2, 'divination', 'Action', 'Self', 'x', 'x', array['Bard']),
  ('91296000-0000-4000-8000-000000000024', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Soft Word', 1, 'enchantment', 'Action', '30 ft', 'x', 'x', array['Bard']);
insert into public.class_features (id, user_id, campaign_id, name, kind, mechanics) values
  ('91296000-0000-4000-8000-000000000031', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Seer''s Gift', 'feature',
   '{"choices":[{"key":"seers_gift","label":"Seer''s Gift","pick":{"kind":"spell","lists":[],"level":1,"free_cast":false,"schools":["divination"]},"count":{"kind":"per_grant","amount":2},"replace_on_level_up":false}]}'),
  ('91296000-0000-4000-8000-000000000032', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Charmer''s Gift', 'feature',
   '{"choices":[{"key":"charmers_gift","label":"Charmer''s Gift","pick":{"kind":"spell","lists":["Wizard"],"level":1,"free_cast":false,"schools":["enchantment"]},"count":{"kind":"per_grant","amount":1},"replace_on_level_up":false}]}');
insert into public.custom_classes (id, user_id, campaign_id, class_name, features, caster_type, spells_known, cantrips_known) values
  ('91296000-0000-4000-8000-000000000071', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Seer',
   '{"1":["91296000-0000-4000-8000-000000000031","91296000-0000-4000-8000-000000000032"]}', 'known', '[1]'::jsonb, array[1]);
update public.custom_classes set spell_slots = '[[2]]'::jsonb where id = '91296000-0000-4000-8000-000000000071';
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset) values
  ('91296000-0000-4000-8000-000000000051', '91296000-0000-4000-8000-000000000001', '91296000-0000-4000-8000-000000000010', 'Iri', 'x', '2024');
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91296000-0000-4000-8000-000000000061', '91296000-0000-4000-8000-000000000051', 'Seer', 1, true, '91296000-0000-4000-8000-000000000071', 'custom');

-- Bug caught: a pick with no lists refused every spell, because the check matched the spell's classes against an empty list.
select lives_ok($$ insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id, is_prepared, always_prepared)
                   values ('91296000-0000-4000-8000-000000000051', '91296000-0000-4000-8000-000000000021', 'class', '91296000-0000-4000-8000-000000000061', true, true) $$,
  'a pick with no lists takes a spell of its school from any class''s list');
-- Bug caught: the schools were never checked on the server, so any 1st-level spell passed.
select throws_ok($$ insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id, is_prepared, always_prepared)
                    values ('91296000-0000-4000-8000-000000000051', '91296000-0000-4000-8000-000000000022', 'class', '91296000-0000-4000-8000-000000000061', true, true) $$,
  '42501', null, 'a spell of another school is refused');
select throws_ok($$ insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id, is_prepared, always_prepared)
                    values ('91296000-0000-4000-8000-000000000051', '91296000-0000-4000-8000-000000000023', 'class', '91296000-0000-4000-8000-000000000061', true, true) $$,
  '42501', null, 'and so is one of the right school at another level');
-- Bug caught: the picks of a level were pooled, so "any list, divination" beside "wizard list, enchantment" read as "any list,
-- divination or enchantment" and a bard enchantment spell passed, though neither pick takes it.
select throws_ok($$ insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id, is_prepared, always_prepared)
                    values ('91296000-0000-4000-8000-000000000051', '91296000-0000-4000-8000-000000000024', 'class', '91296000-0000-4000-8000-000000000061', true, true) $$,
  '42501', null, 'a spell must fit one pick, not a mix of two');
select is(array(select any_list from private.feature_spell_picks('91296000-0000-4000-8000-000000000061') order by any_list), array[false, true],
  'each pick says for itself whether it takes any list');

select * from finish();
rollback;
