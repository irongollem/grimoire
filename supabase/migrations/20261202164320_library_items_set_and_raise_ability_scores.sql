-- #1305 wave 6b: library magic items that set or raise an ability score while worn carry it as data.
--
-- 1. Where does this fact live today? Only in each item's prose ("Your Constitution score is 19 while you wear this
--    amulet"), so the score on the sheet, and every check, save, attack and DC that reads it, ignored the item.
-- 2. Why no new column or table: `library_items.mechanics.passive` with the new effect kind `ability_score` ("at_least" N,
--    or "add" N up to a maximum), applied by effectiveAbilityScores from the character's worn gear.
-- 3. What does it replace? Nothing in the schema; the prose stays as the item's description.
--
-- From scripts/features/feature-rules.ts --rule scores --kinds item: two independent readings of the 97 library items
-- whose text names an ability score (brief scripts/features/READING-scores.md, readings in scripts/data/itemScores/).
-- 36 items gain a score effect, among them the Amulet of Health, the Belts of Giant Strength (21 to 29), the Gauntlets of
-- Ogre Power, the Headband of Intellect and the Ioun stones (+2, to 20; they orbit rather than being worn, so they hold
-- unequipped, as scripts/data/itemScores/settled.json records), in both editions. Manuals, tomes and potions are
-- left out on purpose: they change a score once, or for an hour after drinking, not while worn.
--
-- The score effects are appended to whatever an item already carries (wave 6a gave some of them other effects), and an
-- item that already has a score effect is left as it is.

update public.library_items f
   set mechanics = jsonb_set(coalesce(f.mechanics, '{}'::jsonb), '{passive}',
         (case when jsonb_typeof(f.mechanics -> 'passive') = 'array' then f.mechanics -> 'passive' else '[]'::jsonb end) || v.passive)
  from (values
  ('srd_a5e_bloodiron_band', '[{"kind":"ability_score","ability":"str","op":"at_least","value":20,"when":{"attuned":true}}]'::jsonb),
  ('srd_a5e_celestial_aegis', '[{"kind":"ability_score","ability":"str","op":"at_least","value":20,"when":{"attuned":true}}]'::jsonb),
  ('srd_a5e_eye_of_elsewhere', '[{"kind":"ability_score","ability":"int","op":"add","value":2,"max":22,"when":{"attuned":true}}]'::jsonb),
  ('srd_a5e_golden_chain_shirt', '[{"kind":"ability_score","ability":"str","op":"at_least","value":17,"when":{"attuned":true}}]'::jsonb),
  ('srd_a5e_infernal_carapace', '[{"kind":"ability_score","ability":"str","op":"at_least","value":20,"when":{"attuned":true}}]'::jsonb),
  ('srd_a5e_j_rngreipr', '[{"kind":"ability_score","ability":"str","op":"at_least","value":19,"when":{"equipped":true}}]'::jsonb),
  ('srd_srd_2024_amulet_of_health', '[{"kind":"ability_score","ability":"con","op":"at_least","value":19,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_2024_belt_of_dwarvenkind', '[{"kind":"ability_score","ability":"con","op":"add","value":2,"when":{"attuned":true},"max":20}]'::jsonb),
  ('srd_srd_2024_belt_of_giant_strength_cloud', '[{"kind":"ability_score","ability":"str","op":"at_least","value":27,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_2024_belt_of_giant_strength_fire', '[{"kind":"ability_score","ability":"str","op":"at_least","value":25,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_2024_belt_of_giant_strength_frost_or_stone', '[{"kind":"ability_score","ability":"str","op":"at_least","value":23,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_2024_belt_of_giant_strength_hill', '[{"kind":"ability_score","ability":"str","op":"at_least","value":21,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_2024_belt_of_giant_strength_storm', '[{"kind":"ability_score","ability":"str","op":"at_least","value":29,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_2024_gauntlets_of_ogre_power', '[{"kind":"ability_score","ability":"str","op":"at_least","value":19,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_2024_headband_of_intellect', '[{"kind":"ability_score","ability":"int","op":"at_least","value":19,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_amulet_of_health', '[{"kind":"ability_score","ability":"con","op":"at_least","value":19,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_belt_of_cloud_giant_strength', '[{"kind":"ability_score","ability":"str","op":"at_least","value":27,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_belt_of_dwarvenkind', '[{"kind":"ability_score","ability":"con","op":"add","value":2,"max":20,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_belt_of_fire_giant_strength', '[{"kind":"ability_score","ability":"str","op":"at_least","value":25,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_belt_of_frost_giant_strength', '[{"kind":"ability_score","ability":"str","op":"at_least","value":23,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_belt_of_hill_giant_strength', '[{"kind":"ability_score","ability":"str","op":"at_least","value":21,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_belt_of_stone_giant_strength', '[{"kind":"ability_score","ability":"str","op":"at_least","value":23,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_belt_of_storm_giant_strength', '[{"kind":"ability_score","ability":"str","op":"at_least","value":29,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_gauntlets_of_ogre_power', '[{"kind":"ability_score","ability":"str","op":"at_least","value":19,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_headband_of_intellect', '[{"kind":"ability_score","ability":"int","op":"at_least","value":19,"when":{"attuned":true}}]'::jsonb),
  ('srd_srd_ioun_stone_absorption', '[{"kind":"ability_score","ability":"con","op":"add","value":2,"max":20,"when":{"attuned":true,"equipped":false}}]'::jsonb),
  ('srd_srd_ioun_stone_agility', '[{"kind":"ability_score","ability":"dex","op":"add","value":2,"max":20,"when":{"attuned":true,"equipped":false}}]'::jsonb),
  ('srd_srd_ioun_stone_insight', '[{"kind":"ability_score","ability":"wis","op":"add","value":2,"max":20,"when":{"attuned":true,"equipped":false}}]'::jsonb),
  ('srd_srd_ioun_stone_intellect', '[{"kind":"ability_score","ability":"int","op":"add","value":2,"max":20,"when":{"attuned":true,"equipped":false}}]'::jsonb),
  ('srd_srd_ioun_stone_leadership', '[{"kind":"ability_score","ability":"cha","op":"add","value":2,"max":20,"when":{"attuned":true,"equipped":false}}]'::jsonb),
  ('srd_srd_ioun_stone_strength', '[{"kind":"ability_score","ability":"str","op":"add","value":2,"max":20,"when":{"attuned":true,"equipped":false}}]'::jsonb),
  ('srd_vom_aurochs_bracers', '[{"kind":"ability_score","ability":"str","op":"at_least","value":19,"when":{"attuned":true}}]'::jsonb),
  ('srd_vom_crown_of_the_pharaoh', '[{"kind":"ability_score","ability":"int","op":"at_least","value":25,"when":{"attuned":true}}]'::jsonb),
  ('srd_vom_fellforged_armor', '[{"kind":"ability_score","ability":"str","op":"add","value":2,"when":{"equipped":true}}]'::jsonb),
  ('srd_vom_ring_of_ursa', '[{"kind":"ability_score","ability":"str","op":"add","value":2,"max":20,"when":{"attuned":true}}]'::jsonb),
  ('srd_vom_staff_of_giantkin', '[{"kind":"ability_score","ability":"str","op":"at_least","value":20,"when":{"equipped":true}}]'::jsonb)
  ) as v(id, passive)
 where f.id = v.id
   and not coalesce(f.mechanics -> 'passive' @> '[{"kind":"ability_score"}]'::jsonb, false);
