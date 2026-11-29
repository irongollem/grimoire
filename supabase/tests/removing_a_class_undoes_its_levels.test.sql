-- #1306: removing a class undoes its levels from the top, down to that class's first level, each from its record.
--
--   e1  Wizard, Fighter, Wizard, Fighter, Wizard (levels 1..5 recorded). Removing the Fighter undoes 5, 4, 3 and 2:
--       Wizard 1 with four levels unspent, and everything levels 2..5 gave taken back.
--   e2  an old character: Fighter 3 with no level records. Removing the Fighter refunds its three levels, touches
--       nothing else.
--   e3  Cleric 3 whose subclass was chosen at level 1, plus a level-3 pick. Removing the subclass undoes levels 3..1.
--   e4-e6  apply_de_level: a character's last class level and a top level with no record are refused; otherwise the
--          top level is taken away from its record (no refund) and only the two caches the browser sends are written.

begin;

create extension if not exists pgtap with schema extensions;
select plan(33);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91306000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'undo-1@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

create function pg_temp.def(p_class text) returns uuid language sql as $$
  select id from public.system_classes where ruleset = '2024' and class_name = p_class;
$$;
create function pg_temp.entry(p_class text, p_new boolean, p_hp integer, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('class_name', p_class, 'class_definition_id', pg_temp.def(p_class)::text, 'is_new_class', p_new,
    'hp_gained', p_hp, 'record', jsonb_build_object('choices', '{}'::jsonb, 'abilityIncreases', '{}'::jsonb, 'feats', '[]'::jsonb,
    'swaps', '{}'::jsonb), 'skills', '{}'::jsonb, 'masteries', jsonb_build_object('added', '[]'::jsonb, 'removed', '[]'::jsonb)) || p_extra;
$$;

-- e1. Level 1 Wizard (saves int, wis; arcana); 2 Fighter (new: athletics, a mastery); 3 Wizard; 4 Fighter (+2 STR, a
-- feat, a pick); 5 Wizard (a learned spell).
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp, str, "int",
  saving_throw_proficiencies, skill_proficiencies, weapon_masteries, class_choices, level_choices) values
  ('91306000-0000-4000-8000-0000000000e1', '91306000-0000-4000-8000-000000000001', '91306000-0000-4000-8000-000000000001', null,
   'Mixed', '2024', 30, 30, 16, 14, array['int', 'wis'],
   '{"arcana": "proficient", "athletics": "proficient"}'::jsonb, array['longsword'],
   '{"feats": ["origin-feat", "tough"], "fighting_style": ["defense"]}'::jsonb,
   jsonb_build_object(
     '1', pg_temp.entry('Wizard', true, -2, '{"saves": ["int", "wis"], "skills": {"arcana": {"from": null, "to": "proficient"}}}'),
     '2', pg_temp.entry('Fighter', true, 8, '{"skills": {"athletics": {"from": null, "to": "proficient"}}, "masteries": {"added": ["longsword"], "removed": []}}'),
     '3', pg_temp.entry('Wizard', false, 5),
     '4', pg_temp.entry('Fighter', false, 7, '{"record": {"choices": {"fighting_style": {"added": ["defense"], "removed": []}}, "abilityIncreases": {"str": 2}, "feats": ["tough"], "swaps": {}}}'),
     '5', pg_temp.entry('Wizard', false, 4, '{"spells_learned": ["91306000-0000-4000-8000-0000000000f1"]}')));
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, sort_order, class_definition_id, class_definition_kind) values
  ('91306000-0000-4000-8000-0000000000a1', '91306000-0000-4000-8000-0000000000e1', 'Wizard', 3, true, 0, pg_temp.def('Wizard'), 'system'),
  ('91306000-0000-4000-8000-0000000000a2', '91306000-0000-4000-8000-0000000000e1', 'Fighter', 2, false, 1, pg_temp.def('Fighter'), 'system');
-- A Wizard spell twice: the copy level 5 learned through the Wizard, and the species' own copy of the same spell.
insert into public.spells (id, user_id, name, level, classes) values
  ('91306000-0000-4000-8000-0000000000f1', '91306000-0000-4000-8000-000000000001', 'Kindle', 1, array['Wizard']);
insert into public.character_spells (party_member_id, spell_id, source_type, source_class_id, source_label) values
  ('91306000-0000-4000-8000-0000000000e1', '91306000-0000-4000-8000-0000000000f1', 'class', '91306000-0000-4000-8000-0000000000a1', null),
  ('91306000-0000-4000-8000-0000000000e1', '91306000-0000-4000-8000-0000000000f1', 'racial', null, 'Fire-touched');

-- The walk the class removal runs, from the Fighter's first level (2).
select is(private.undo_levels_down_to('91306000-0000-4000-8000-0000000000e1', 2), 1, 'the walk stops above the floor');
-- Bug caught: only the removed class's levels coming off, leaving the later Wizard levels built on top of it.
select is((select array_agg(class_name || ' ' || levels) from public.character_classes
            where party_member_id = '91306000-0000-4000-8000-0000000000e1'), array['Wizard 1'], 'the character is Wizard 1');
select is((select unspent_levels from public.party_members where id = '91306000-0000-4000-8000-0000000000e1'), 4,
  'its four undone levels are unspent, so it keeps its level');
select is((select public.level(pm) from public.party_members pm where pm.id = '91306000-0000-4000-8000-0000000000e1'), 5,
  'and is still level 5');
-- Bug caught (#1306): everything the levels gave stayed on the character.
select is((select max_hp from public.party_members where id = '91306000-0000-4000-8000-0000000000e1'), 6,
  'the HP the four levels added comes off (30 - 7 - 5 - 8 - 4)');
select is((select str from public.party_members where id = '91306000-0000-4000-8000-0000000000e1'), 14,
  'the level-4 ability increase comes off');
select is((select class_choices from public.party_members where id = '91306000-0000-4000-8000-0000000000e1'),
  '{"feats": ["origin-feat"]}'::jsonb, 'the level-4 feat and pick come off; the origin feat, which no level owns, stays');
select is((select skill_proficiencies from public.party_members where id = '91306000-0000-4000-8000-0000000000e1'),
  '{"arcana": "proficient"}'::jsonb, 'the Fighter''s skill pick comes off; the Wizard''s stays');
select is((select weapon_masteries from public.party_members where id = '91306000-0000-4000-8000-0000000000e1'),
  '{}'::text[], 'the Fighter''s weapon mastery comes off');
select is((select saving_throw_proficiencies from public.party_members where id = '91306000-0000-4000-8000-0000000000e1'),
  array['int', 'wis'], 'the first class''s saving throws stay with level 1');
select is((select array_agg(k order by k) from public.party_members pm, jsonb_object_keys(pm.level_choices) k
            where pm.id = '91306000-0000-4000-8000-0000000000e1'), array['1'], 'only level 1''s record is left');
select ok(not exists (select 1 from public.character_spells where party_member_id = '91306000-0000-4000-8000-0000000000e1'
                       and spell_id = '91306000-0000-4000-8000-0000000000f1' and source_type = 'class'), 'the spell level 5 learned comes off');
-- Bug caught: the undo deleting by spell alone, so the species' copy of the same spell went with the class's.
select is((select count(*)::int from public.character_spells where party_member_id = '91306000-0000-4000-8000-0000000000e1'
             and spell_id = '91306000-0000-4000-8000-0000000000f1' and source_type = 'racial'), 1, 'the species'' copy of the same spell stays');

-- e2. An old character: Fighter 3, no level records. The walk takes nothing back.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp) values
  ('91306000-0000-4000-8000-0000000000e2', '91306000-0000-4000-8000-000000000001', '91306000-0000-4000-8000-000000000001', null,
   'Old', '2024', 28, 28);
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91306000-0000-4000-8000-0000000000a3', '91306000-0000-4000-8000-0000000000e2', 'Fighter', 3, true, pg_temp.def('Fighter'), 'system');
-- Bug caught: a level with no record guessed at, or the walk refunding levels it could not undo.
select is(private.undo_levels_down_to('91306000-0000-4000-8000-0000000000e2', 1), 3, 'with no records, the walk stops at once');
select is((select max_hp from public.party_members where id = '91306000-0000-4000-8000-0000000000e2'), 28,
  'and touches nothing it has no record of');

-- e3. Cleric 3 with a subclass chosen at level 1.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp, level_choices) values
  ('91306000-0000-4000-8000-0000000000e3', '91306000-0000-4000-8000-000000000001', '91306000-0000-4000-8000-000000000001', null,
   'Priest', '2024', 20, 20,
   jsonb_build_object('1', pg_temp.entry('Cleric', true, 0, '{"subclass": "Zzs Domain"}'),
                      '2', pg_temp.entry('Cleric', false, 5), '3', pg_temp.entry('Cleric', false, 5)));
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91306000-0000-4000-8000-0000000000a4', '91306000-0000-4000-8000-0000000000e3', 'Cleric', 3, true, pg_temp.def('Cleric'), 'system');
select is(private.undo_levels_down_to('91306000-0000-4000-8000-0000000000e3', 1), 0, 'a walk to level 1 undoes every level');
select ok(not exists (select 1 from public.character_classes where party_member_id = '91306000-0000-4000-8000-0000000000e3'),
  'and the class row goes with its last level');

-- ── apply_de_level: the same undo, without the refund ────────────────────────
-- e4 Fighter 1 (its record is there)        e5 Fighter 2, level 2 has no record
-- e6 Fighter 3 with a record on 3 (+5 HP), 1 unspent level, stale slot and resource caches
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp, unspent_levels,
  spell_slots, class_resources, level_choices) values
  ('91306000-0000-4000-8000-0000000000e4', '91306000-0000-4000-8000-000000000001', '91306000-0000-4000-8000-000000000001', null,
   'One', '2024', 10, 10, 0, '[]'::jsonb, '{}'::jsonb, jsonb_build_object('1', pg_temp.entry('Fighter', true, 10))),
  ('91306000-0000-4000-8000-0000000000e5', '91306000-0000-4000-8000-000000000001', '91306000-0000-4000-8000-000000000001', null,
   'Unrecorded', '2024', 20, 20, 0, '[]'::jsonb, '{}'::jsonb, jsonb_build_object('1', pg_temp.entry('Fighter', true, 10))),
  ('91306000-0000-4000-8000-0000000000e6', '91306000-0000-4000-8000-000000000001', '91306000-0000-4000-8000-000000000001', null,
   'Three', '2024', 30, 30, 1,
   '[{"level": 1, "max": 4, "used": 0, "pool": "spellcasting", "recovery": "long"}]'::jsonb,
   '{"second_wind": {"current": 1, "max": 3, "rest": "short"}}'::jsonb,
   jsonb_build_object('1', pg_temp.entry('Fighter', true, 10), '2', pg_temp.entry('Fighter', false, 5), '3', pg_temp.entry('Fighter', false, 5)));
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind) values
  ('91306000-0000-4000-8000-0000000000a5', '91306000-0000-4000-8000-0000000000e4', 'Fighter', 1, true, pg_temp.def('Fighter'), 'system'),
  ('91306000-0000-4000-8000-0000000000a6', '91306000-0000-4000-8000-0000000000e5', 'Fighter', 2, true, pg_temp.def('Fighter'), 'system'),
  ('91306000-0000-4000-8000-0000000000a7', '91306000-0000-4000-8000-0000000000e6', 'Fighter', 3, true, pg_temp.def('Fighter'), 'system');
-- e5's level 2 has no record.
update public.party_members set level_choices = level_choices - '2' where id = '91306000-0000-4000-8000-0000000000e5';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91306000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- Bug caught: de-levelling a character's last class level, leaving it classless with its level 1 record gone.
select throws_ok($$ select public.apply_de_level('91306000-0000-4000-8000-0000000000e4', (select sum(levels)::int from public.character_classes where party_member_id = '91306000-0000-4000-8000-0000000000e4')) $$,
  '22023', 'apply_de_level: a character''s last class level is not taken back here', 'a last class level is refused');
-- Bug caught: a top level with no record guessed at (or silently skipped), so a client could lower the level by a number.
select throws_ok($$ select public.apply_de_level('91306000-0000-4000-8000-0000000000e5', (select sum(levels)::int from public.character_classes where party_member_id = '91306000-0000-4000-8000-0000000000e5')) $$,
  '22023', 'apply_de_level: level 2 has no record to take back', 'a top level with no record is refused');
select is((select levels from public.character_classes where id = '91306000-0000-4000-8000-0000000000a6'), 2,
  'and the refusal changed nothing');

-- Bug caught (the #1287 lesson): caches worked out for a top level the character no longer has (another tab levelled
-- it, or took a level back) written over the real ones.
select throws_ok($$ select public.apply_de_level('91306000-0000-4000-8000-0000000000e6', 4, '{"spell_slots": []}'::jsonb) $$,
  '40001', 'This character changed since the page was opened. Reload it and try again.',
  'a de-level for a top level the character no longer has is refused');
-- Bug caught: a malformed cache stored, breaking every sheet that reads the slots as a list or the pools as a map.
select throws_ok($$ select public.apply_de_level('91306000-0000-4000-8000-0000000000e6', 3, '{"spell_slots": {"level": 1}}'::jsonb) $$,
  '22023', 'apply_de_level: spell_slots must be an array and class_resources an object', 'slots that are not a list are refused');
select throws_ok($$ select public.apply_de_level('91306000-0000-4000-8000-0000000000e6', 3, '{"class_resources": []}'::jsonb) $$,
  '22023', 'apply_de_level: spell_slots must be an array and class_resources an object', 'pools that are not a map are refused');
select is((select levels from public.character_classes where id = '91306000-0000-4000-8000-0000000000a7'), 3,
  'and those refusals changed nothing');

select lives_ok($$
  select public.apply_de_level('91306000-0000-4000-8000-0000000000e6', (select sum(levels)::int from public.character_classes where party_member_id = '91306000-0000-4000-8000-0000000000e6'),
    '{"spell_slots": [{"level": 1, "max": 3, "used": 0, "pool": "spellcasting", "recovery": "long"}],
      "class_resources": {"second_wind": {"current": 1, "max": 2, "rest": "short"}}}'::jsonb)
$$, 'a de-level of a recorded level runs');
-- Bug caught: the de-level refunding the level as unspent, as a class removal does; a de-level is a correction.
select is((select unspent_levels from public.party_members where id = '91306000-0000-4000-8000-0000000000e6'), 1,
  'the level is taken away, not refunded');
select is((select public.level(pm) from public.party_members pm where pm.id = '91306000-0000-4000-8000-0000000000e6'), 3,
  'so the character is one level lower (Fighter 2 and the unspent level it already held)');
select is((select max_hp from public.party_members where id = '91306000-0000-4000-8000-0000000000e6'), 25,
  'the HP the level recorded comes off, not a number the client picked');
select is((select jsonb_array_length(spell_slots) || ':' || (spell_slots -> 0 ->> 'max') from public.party_members
            where id = '91306000-0000-4000-8000-0000000000e6'), '1:3', 'the spell slots the browser derived are written');
select is((select class_resources -> 'second_wind' ->> 'max' from public.party_members where id = '91306000-0000-4000-8000-0000000000e6'), '2',
  'and so are the class resources');
-- Bug caught: a call without caches overwriting the stored ones with null or empty.
select lives_ok($$ select public.apply_de_level('91306000-0000-4000-8000-0000000000e6', (select sum(levels)::int from public.character_classes where party_member_id = '91306000-0000-4000-8000-0000000000e6')) $$, 'a de-level with no caches runs');
select is((select spell_slots -> 0 ->> 'max' from public.party_members where id = '91306000-0000-4000-8000-0000000000e6'), '3',
  'and leaves the stored caches as they were');
reset role;

-- The list twin of revertLevelChoices: a replaced pick returns to its slot.
select is(private.revert_level_choices('{"metamagic": ["twinned", "subtle"]}'::jsonb,
  '{"choices": {"metamagic": {"added": ["subtle"], "removed": ["quickened"]}}, "feats": [], "swaps": {}}'::jsonb),
  '{"metamagic": ["twinned", "quickened"]}'::jsonb, 'a pick swapped at a level is swapped back in place');

select * from finish();
rollback;
