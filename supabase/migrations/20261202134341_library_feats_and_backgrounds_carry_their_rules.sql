-- #1305 wave 5: library feats and backgrounds' features carry their rules as data.
--
-- 1. Where does this fact live today? Only in each row's prose.
-- 2. Why no new column or table: the same fields as waves 2 to 4, `class_features.mechanics.passive` and
--    `mechanics.grants.spells`.
-- 3. What does it replace? Nothing in the schema; the prose stays as the row's description.
--
-- From scripts/features/feature-rules.ts with --kinds feat,background_feature: two independent readings of the 32 library
-- feat and background rows whose text names a passive rule, a limited use or a spell (readings in
-- scripts/data/feature{Passives,Uses,Spells}/feats/). Most are actions, choices or advantage that hangs on a situation,
-- and stay prose. Written: Alert 2024 (proficiency bonus to initiative), Boon of Truesight (truesight 60), Diehard
-- (advantage on death saves and against Exhaustion), and two spell grants (Elemental Harmony's Prestidigitation, Friend of
-- the Forest's Tree Heal and Speak with Animals), and one limited use: Unreliable Intelligence, whose "once per day" is
-- once per long rest (the maintainer, 2 Dec 2026: an adventuring day ends with a long rest). A feat's spells are written
-- when it is taken; a background feature's reach its holders through the sync.
--
-- Rows are written only while they are library rows without the rule; `provenance.imported` is not moved, so a
-- re-import keeps them (src/lib/library/importBaseline.ts).

update public.class_features f
   set mechanics = jsonb_set(f.mechanics, '{passive}', v.passive)
  from (values
  ('01c10fe5-b962-4be5-9481-19de2b1f3e48'::uuid, '[{"kind":"sense","sense":"truesight","feet":60}]'::jsonb),
  ('16816fa9-6718-4ebc-bb84-7587eb6280c2'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Exhaustion"]},"mode":"advantage"},{"kind":"d20_mode","test":{"roll":"death_save"},"mode":"advantage"}]'::jsonb),
  ('76384d39-6832-4bca-b886-cd77de29929d'::uuid, '[{"kind":"d20_bonus","test":{"roll":"initiative"},"add":[{"kind":"proficiency"}]}]'::jsonb)
  ) as v(id, passive)
 where f.id = v.id
   and f.user_id is null
   and not f.mechanics ? 'passive';

update public.class_features f
   set mechanics = jsonb_set(f.mechanics, '{grants}', coalesce(f.mechanics -> 'grants', '{}'::jsonb) || jsonb_build_object('spells', v.spells))
  from (values
  ('30454146-8777-42ad-a609-fe577a199e7a'::uuid, '[{"spell_id":"srd_srd_prestidigitation"}]'::jsonb),
  ('da16f7b3-57e9-400c-8763-2001069aaa82'::uuid, '[{"spell_id":"srd_tree_heal","casting_ability":"wis"},{"spell_id":"srd_srd_speak_with_animals","casting_ability":"wis","free_cast":{"uses":1,"resets_on":"short_rest"}}]'::jsonb)
  ) as v(id, spells)
 where f.id = v.id
   and f.user_id is null
   and not coalesce(f.mechanics -> 'grants' ? 'spells', false);

update public.class_features f
   set mechanics = f.mechanics || jsonb_build_object('uses', v.uses)
         || case when v.activation is null or f.mechanics ? 'activation' then '{}'::jsonb else jsonb_build_object('activation', v.activation) end
  from (values
  ('eef52c69-a8ef-4f75-bf45-713be9ce579b'::uuid, '{"key":"unreliable_intelligence","label":"Unreliable Intelligence","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'special')
  ) as v(id, uses, activation)
 where f.id = v.id
   and f.user_id is null
   and not f.mechanics ? 'uses';
