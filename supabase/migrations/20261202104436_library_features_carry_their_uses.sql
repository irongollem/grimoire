-- #1305 wave 3: library class features and species traits carry their limited uses as data.
--
-- 1. Where does this fact live today? Only in each row's prose ("You can't use this feature again until you finish a
--    long rest"), so the sheet shows no uses to spend and a rest restores nothing.
-- 2. Why can no existing column hold it? It goes in the field made for it, `class_features.mechanics.uses` (#976), with
--    `mechanics.activation` where the row has none. No new column or table.
-- 3. What does it replace? Nothing in the schema; the prose stays as the row's description.
--
-- The data comes from scripts/features/feature-rules.ts (--rule uses): two independent readings of the 106 library rows
-- whose text states a limit, held to the rows' text by scripts/features/curatedUses.ts; only what both agree on, or
-- scripts/data/featureUses/settled.json rules, is written. 43 rows gain uses (Relentless Endurance, Breath Weapon,
-- Adrenaline Rush, Large Form, Stonecunning, Holy Nimbus 2024 and the Grimoire species' traits). A pool's key comes
-- from the row's name, so the same feature in both editions shares one (2024 Holy Nimbus joins 2014's `holy_nimbus`).
--
-- A row is written only while it is a library row with no uses of its own, and its activation is never replaced.
-- `provenance.imported` is not moved, so a re-import keeps them (src/lib/library/importBaseline.ts).

update public.class_features f
   set mechanics = f.mechanics || jsonb_build_object('uses', v.uses)
         || case when v.activation is null or f.mechanics ? 'activation' then '{}'::jsonb else jsonb_build_object('activation', v.activation) end
  from (values
  ('03e51113-83d0-458c-b914-74a9a80bcd6b'::uuid, '{"key":"acid_spores","label":"Acid Spores","amount":{"kind":"ability_mod","ability":"con","min":1},"recharge":"long","pool":false}'::jsonb, 'reaction'),
  ('0b4e3f81-84f2-47a2-8524-e5db2d7f81f4'::uuid, '{"key":"heroic_boon","label":"Heroic Boon","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'action'),
  ('0c50545a-a554-4fdd-9a63-7ed2397d6171'::uuid, '{"key":"mending_palm","label":"Mending Palm","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'action'),
  ('12b4a326-3b20-4a8a-a1af-9c0f4beda240'::uuid, '{"key":"punch_above_your_weight","label":"Punch Above Your Weight","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, null),
  ('18a112c8-8fcc-463d-ae72-791f6c8c3c20'::uuid, '{"key":"carrier_of_rot","label":"Carrier of Rot","amount":{"kind":"fixed","value":1},"recharge":"short","pool":false}'::jsonb, 'action'),
  ('1f51fce8-a1b4-4532-ba19-92354c6b94af'::uuid, '{"key":"adrenaline_rush","label":"Adrenaline Rush","amount":{"kind":"proficiency"},"recharge":"short","pool":false}'::jsonb, 'bonus_action'),
  ('266af8cd-dba9-4619-9e6c-17c38639e2ec'::uuid, '{"key":"life_drain","label":"Life Drain","amount":{"kind":"fixed","value":1},"recharge":"short","pool":false}'::jsonb, 'special'),
  ('27dc9fb9-4f4c-4829-a409-42256bc5aa19'::uuid, '{"key":"feeding_bite","label":"Feeding Bite","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('321d41ca-a898-4b92-a005-1c6d33ffe49f'::uuid, '{"key":"relentless_endurance","label":"Relentless Endurance","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'special'),
  ('36b7fced-a719-4d38-9021-a03fd5b0ffbd'::uuid, '{"key":"coiled_will","label":"Coiled Will","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, null),
  ('3a914c20-a30a-4782-b4ad-13ee9129c3d5'::uuid, '{"key":"relentless_endurance","label":"Relentless Endurance","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'special'),
  ('3b1a9f41-66c2-47d2-9659-4c7948633e4e'::uuid, '{"key":"feeding_bite","label":"Feeding Bite","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('3e33f060-97de-44e0-884f-ee66e0dd5b07'::uuid, '{"key":"hunter_s_charge","label":"Hunter''s Charge","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('3fff3243-bf41-4493-a79a-f7c30524115a'::uuid, '{"key":"inner_citadel","label":"Inner Citadel","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'reaction'),
  ('52b424c5-da97-4831-b039-7fc934b3ffc4'::uuid, '{"key":"rapid_augment","label":"Rapid Augment","amount":{"kind":"ability_mod","ability":"int","min":0},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('53c493b9-8acd-4c72-959d-dd2952d2fd4f'::uuid, '{"key":"coiled_will","label":"Coiled Will","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, null),
  ('6ff126b3-0e17-4902-bee4-2276ebbda26a'::uuid, '{"key":"wild_surge","label":"Wild Surge","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('84698857-27d1-45cc-b6f9-da4ecc83815f'::uuid, '{"key":"punch_above_your_weight","label":"Punch Above Your Weight","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, null),
  ('86241030-fede-4b2c-948b-92ee5a30221f'::uuid, '{"key":"rallying_shriek","label":"Rallying Shriek","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('86ceb5c1-639d-463c-99b0-920f114e2db3'::uuid, '{"key":"ghostly_flesh","label":"Ghostly Flesh","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'action'),
  ('9dad69c8-ff64-4f2b-b746-244eae7ac80a'::uuid, '{"key":"charge","label":"Charge","amount":{"kind":"ability_mod","ability":"con","min":1},"recharge":"long","pool":false}'::jsonb, 'special'),
  ('9f55cbae-1e6b-43ae-b51c-5276131af677'::uuid, '{"key":"corrupted_bite","label":"Corrupted Bite","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('a11d4e0a-b4bb-4f88-8ebb-4a0d5110708e'::uuid, '{"key":"vanishing_footstep","label":"Vanishing Footstep","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('a5e683f8-509b-42f3-b54c-925cd29dec4b'::uuid, '{"key":"wild_surge","label":"Wild Surge","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('aa56f96c-b975-42a1-80a5-45a826a8b5ab'::uuid, '{"key":"regenerative_bite","label":"Regenerative Bite","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'action'),
  ('aa800942-25d2-4000-b039-6c7257e9cd1f'::uuid, '{"key":"stonecunning","label":"Stonecunning","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('b2b1e088-51b6-4a96-90f6-7428f46831d5'::uuid, '{"key":"rallying_luck","label":"Rallying Luck","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'reaction'),
  ('b5b99cf4-3c82-40c6-bfd8-c1a2a8e35b55'::uuid, '{"key":"breath_weapon","label":"Breath Weapon","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'special'),
  ('c19c0129-1eee-4480-a2ef-51914894b92b'::uuid, '{"key":"draconic_flight","label":"Draconic Flight","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('c2c6b141-b669-483e-a35a-6e17bf9a6c63'::uuid, '{"key":"drilled_assistance","label":"Drilled Assistance","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('d39288e0-6bb1-45bf-b673-8b98dd7bfb19'::uuid, '{"key":"radiant_awakening","label":"Radiant Awakening","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('d3aaa850-e09e-4b85-9b32-d515bcb16198'::uuid, '{"key":"lock_of_hair","label":"Lock of Hair","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'action'),
  ('d5805d1b-1beb-44e5-a41f-4426f41baabe'::uuid, '{"key":"lock_of_hair","label":"Lock of Hair","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'action'),
  ('d90b34fd-71ec-40b5-8daf-cef4ed20988f'::uuid, '{"key":"giant_ancestry","label":"Giant Ancestry","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, null),
  ('de4b4507-7bbe-433d-816f-9b80c73014e9'::uuid, '{"key":"mending_palm","label":"Mending Palm","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'action'),
  ('dfbdefa7-8dc9-43b6-ae8c-e345ebd7ea85'::uuid, '{"key":"drilled_assistance","label":"Drilled Assistance","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('e3e9a5c8-00b8-4220-85b7-9239f344459e'::uuid, '{"key":"vanishing_footstep","label":"Vanishing Footstep","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('e80415d7-64a8-4f95-8a08-22cbdf19da91'::uuid, '{"key":"inner_citadel","label":"Inner Citadel","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'reaction'),
  ('e8523372-3609-466e-aff9-842746e50a33'::uuid, '{"key":"rallying_shriek","label":"Rallying Shriek","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('eba054c9-33e9-4621-a647-aaee1510caf9'::uuid, '{"key":"holy_nimbus","label":"Holy Nimbus","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('eddeff9d-08c8-4362-bfce-c04293a45c13'::uuid, '{"key":"rallying_luck","label":"Rallying Luck","amount":{"kind":"proficiency"},"recharge":"long","pool":false}'::jsonb, 'reaction'),
  ('f5672f71-6cff-45bf-a686-d34e16c60595'::uuid, '{"key":"large_form","label":"Large Form","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'bonus_action'),
  ('fc8073ba-4a3a-4fb6-ad35-bf0de3d461a5'::uuid, '{"key":"radiant_awakening","label":"Radiant Awakening","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, 'bonus_action')
  ) as v(id, uses, activation)
 where f.id = v.id
   and f.user_id is null
   and not f.mechanics ? 'uses';
