-- #1306: removing a class undoes its levels from the top, down to that class's first level, each from its record.
--
--   e1  Wizard, Fighter, Wizard, Fighter, Wizard (levels 1..5 recorded). Removing the Fighter undoes 5, 4, 3 and 2:
--       Wizard 1 with four levels unspent, and everything levels 2..5 gave taken back.
--   e2  an old character: Fighter 3 with no level records. Removing the Fighter refunds its three levels, touches
--       nothing else.
--   e3  Cleric 3 whose subclass was chosen at level 1, plus a level-3 pick. Removing the subclass undoes levels 3..1.

begin;

create extension if not exists pgtap with schema extensions;
select plan(16);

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
     '5', pg_temp.entry('Wizard', false, 4, '{"spells_learned": ["srd_fireball"]}')));
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, sort_order, class_definition_id, class_definition_kind) values
  ('91306000-0000-4000-8000-0000000000a1', '91306000-0000-4000-8000-0000000000e1', 'Wizard', 3, true, 0, pg_temp.def('Wizard'), 'system'),
  ('91306000-0000-4000-8000-0000000000a2', '91306000-0000-4000-8000-0000000000e1', 'Fighter', 2, false, 1, pg_temp.def('Fighter'), 'system');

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

-- The list twin of revertLevelChoices: a replaced pick returns to its slot.
select is(private.revert_level_choices('{"metamagic": ["twinned", "subtle"]}'::jsonb,
  '{"choices": {"metamagic": {"added": ["subtle"], "removed": ["quickened"]}}, "feats": [], "swaps": {}}'::jsonb),
  '{"metamagic": ["twinned", "quickened"]}'::jsonb, 'a pick swapped at a level is swapped back in place');

select * from finish();
rollback;
