-- #911 wave 2b: a class's special abilities are effects on its feature rows; `capabilities` is gone.
-- Replaces class_capabilities.test.sql, which held the old flag and its mirror trigger to account.
--
-- The migration's data step on a custom class (a ticked flag becomes a new feature row at level 2 in the class's
-- map, a class that already had the row keeps it and gains the effect) ran once, against whatever the database held;
-- it was exercised on fixtures in a rolled-back transaction before it was written here, and cannot be re-run after
-- the columns it read are dropped. What can be held to account for good is what it leaves behind.

begin;

create extension if not exists pgtap with schema extensions;
select plan(15);

select hasnt_column('public', 'system_classes', 'capabilities', 'system_classes no longer carries a capabilities flag');
select hasnt_column('public', 'custom_classes', 'capabilities', 'custom_classes no longer carries a capabilities flag');
select hasnt_column('public', 'character_classes', 'capabilities', 'character_classes no longer mirrors a capabilities flag');
select hasnt_trigger('public', 'character_classes', 'character_classes_capabilities', 'the mirror trigger is gone');
select hasnt_trigger('public', 'system_classes', 'system_classes_capabilities_changed', 'the system class propagation trigger is gone');
select hasnt_trigger('public', 'custom_classes', 'custom_classes_capabilities_changed', 'the custom class propagation trigger is gone');
select hasnt_function('private', 'character_class_capabilities', 'the mirror function is gone');
select hasnt_function('private', 'class_definition_capabilities_changed', 'the propagation function is gone');
select hasnt_function('private', 'class_definition_capabilities', 'the definition reader is gone');

-- The effect each official class's feature row carries, found through the class's own map.
create function pg_temp.map_has_effect(p_features jsonb, p_effect jsonb) returns boolean
language sql stable as $$
  select exists (
    select 1
      from jsonb_each(p_features) as lvl(level, ids)
      cross join lateral jsonb_array_elements_text(lvl.ids) as m(feature_id)
      join public.class_features cf on cf.id::text = m.feature_id
     where cf.mechanics -> 'passive' @> jsonb_build_array(p_effect)
  );
$$;

select ok(
  (select bool_and(pg_temp.map_has_effect(features,
     case ruleset
       when '2024' then '{"kind":"d20_bonus","test":{"roll":"check","unproficient_only":true,"skill_only":true},"add":[{"kind":"proficiency","multiplier":0.5}]}'::jsonb
       else '{"kind":"d20_bonus","test":{"roll":"check","unproficient_only":true},"add":[{"kind":"proficiency","multiplier":0.5}]}'::jsonb
     end))
     from public.system_classes where conceptual_key = 'bard'),
  'the library Bard has a feature carrying Jack of All Trades in each edition, and only the 2024 one is limited to a check made with a skill (bug: ignoring skill_only gives a 2024 Bard the bonus on a plain check)'
);
select ok(
  (select bool_and(pg_temp.map_has_effect(features, '{"kind":"unlocks","system":"wild_shape"}'::jsonb))
     from public.system_classes where conceptual_key = 'druid'),
  'the library Druid, in both editions, has a feature in its map that unlocks Wild Shape'
);
select is(
  (select count(*)::int from public.system_classes
    where conceptual_key not in ('bard', 'druid')
      and (pg_temp.map_has_effect(features, '{"kind":"unlocks","system":"wild_shape"}'::jsonb)
        or pg_temp.map_has_effect(features, '{"kind":"d20_bonus","test":{"roll":"check","unproficient_only":true},"add":[{"kind":"proficiency","multiplier":0.5}]}'::jsonb)
        or pg_temp.map_has_effect(features, '{"kind":"d20_bonus","test":{"roll":"check","unproficient_only":true,"skill_only":true},"add":[{"kind":"proficiency","multiplier":0.5}]}'::jsonb))),
  0, 'no other library class gains either ability (bug: matching by a name fragment)'
);

-- Wild Shape's row on an official Druid has the book's record identity, so the importer fills it in place.
select ok(
  (select bool_and(exists (
     select 1 from jsonb_each(sc.features) lvl(level, ids)
       cross join lateral jsonb_array_elements_text(lvl.ids) m(feature_id)
       join public.class_features cf on cf.id::text = m.feature_id
      where cf.mechanics -> 'passive' @> '[{"kind":"unlocks","system":"wild_shape"}]'::jsonb
        and cf.user_id is null and cf.source_record_key like '%druid_wild-shape'))
     from public.system_classes sc where sc.conceptual_key = 'druid'),
  'the official Druid''s Wild Shape row carries its book record key (bug: a synthetic row with none gets a duplicate when the importer fills the map)'
);

-- The Jack of All Trades row sits where the class table lists it: level 2.
select ok(
  (select bool_and(exists (
     select 1 from jsonb_array_elements_text(sc.features -> '2') m(feature_id)
       join public.class_features cf on cf.id::text = m.feature_id
      where cf.mechanics -> 'passive' @> '[{"kind":"d20_bonus"}]'::jsonb))
     from public.system_classes sc where sc.conceptual_key = 'bard'),
  'Jack of All Trades is listed at level 2 of the Bard'
);

-- A new character class row takes no flag from its definition: inserting one with the old column is refused.
select throws_ok(
  $$ insert into public.character_classes (party_member_id, class_name, levels, capabilities) values (gen_random_uuid(), 'X', 1, '{wild_shape}') $$,
  '42703', null, 'a class row cannot be written with a capabilities flag any more'
);

select * from finish();
rollback;
