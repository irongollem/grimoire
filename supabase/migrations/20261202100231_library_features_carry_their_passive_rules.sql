-- #1305 wave 2: library class features and species traits carry their passive rule as data.
--
-- 1. Where does this fact live today? Only in each row's prose (`class_features.description`): "You have advantage on
--    saving throws against being frightened" is read by a person, never by the rule engine, so the sheet and the fight
--    leave it out.
-- 2. Why can no existing column hold it? It goes in the column made for it, `class_features.mechanics.passive`, where
--    every other passive rule already lives (#911). No new column or table.
-- 3. What does it replace? Nothing in the schema; the prose stays as the row's description.
--
-- The data comes from scripts/features/feature-rules.ts (--rule passive): two independent readings of the 527 library rows whose text
-- names something a passive effect can say, held to the rows' text by scripts/features/curatedPassives.ts. Only entries
-- both readings agreed on (or a person settled, scripts/data/featurePassives/settled.json) are written; the readings are
-- in the same folder. 54 rows gain effects. The two Rage rows carry only the Strength advantage: the Raging condition
-- their toggle imposes already gives the resistance (src/systems/dnd5e/engine/conditionEffects.ts).
--
-- A row is written only while it is a library row with no passive effects of its own, so a row anyone has filled since
-- the readings is left as it is. `provenance.imported` is not moved: the row then differs from what its import last
-- wrote, which keeps a re-import from writing the old mechanics back over it (src/lib/library/importBaseline.ts).

update public.class_features f
   set mechanics = jsonb_set(f.mechanics, '{passive}', v.passive)
  from (values
  ('00de5deb-ccc1-4547-acd9-3f76d58b75d4'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed"]},"mode":"advantage"}]'::jsonb),
  ('02e0e224-588e-4127-a270-18b3317e52f2'::uuid, '[{"kind":"d20_mode","test":{"roll":"death_save"},"mode":"advantage"}]'::jsonb),
  ('038ecf47-677f-422c-80f9-04e84aef4cd6'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","abilities":["int","wis","cha"],"against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('071a6b47-90aa-41fd-aed5-a90c1a6485bd'::uuid, '[{"kind":"defense","level":"immunity","damage_types":["bludgeoning","piercing","slashing"],"when":{"toggle":"full_metal"}},{"kind":"defense","level":"resistance","damage_types":["all"],"except":["bludgeoning","piercing","slashing"],"when":{"toggle":"full_metal"}}]'::jsonb),
  ('080aa088-930c-47ea-8d82-f46544e601dd'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Frightened"]},"mode":"advantage"}]'::jsonb),
  ('0be23372-dab9-45ee-b3a8-ac560ef6be82'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed","Frightened"]},"mode":"advantage"}]'::jsonb),
  ('10726762-0728-4d6b-b3d4-0bde52ac5977'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('11f4f8f0-dae2-4a1b-b0d9-625d4207f692'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed","Frightened"]},"mode":"advantage"}]'::jsonb),
  ('15c72cc3-140d-4aa3-9529-8d8dfda008fc'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage","when":{"toggle":"rage"}}]'::jsonb),
  ('1f7a2f75-e7d2-4e13-9869-7d93aec5aea8'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","abilities":["int","wis","cha"],"against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('248d7f0b-c810-459c-aa30-d723e2e9653f'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('2cc3a124-3594-47fc-b14b-f464304cff92'::uuid, '[{"kind":"d20_mode","test":{"roll":"initiative"},"mode":"advantage"}]'::jsonb),
  ('3253247c-19a1-4ee6-ae3b-681862b59195'::uuid, '[{"kind":"d20_mode","test":{"roll":"check","abilities":["str"]},"mode":"advantage","when":{"toggle":"rage"}},{"kind":"d20_mode","test":{"roll":"save","abilities":["str"]},"mode":"advantage","when":{"toggle":"rage"}}]'::jsonb),
  ('338c33a8-95bb-4552-85ec-891423a62497'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('34a26b2d-ca92-4c5f-9505-b9075e0047e9'::uuid, '[{"kind":"defense","level":"resistance","damage_types":["bludgeoning","piercing","slashing"],"when":{"toggle":"thick_hide"}}]'::jsonb),
  ('3b9a97c2-cdc4-4064-b0bc-f0454034d48a'::uuid, '[{"kind":"speed","mode":"climb","op":"add","value":[{"kind":"flat","value":30}],"when":{"toggle":"spirit_symbiosis"}},{"kind":"d20_mode","test":{"roll":"save","abilities":["con"]},"mode":"advantage","when":{"toggle":"spirit_symbiosis"}}]'::jsonb),
  ('3e7f0bd4-8f39-458f-9e4d-674838923836'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Frightened"]},"mode":"advantage"}]'::jsonb),
  ('431fe461-44ff-4570-adcb-57f712d5a9db'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed"]},"mode":"advantage"}]'::jsonb),
  ('4be7a338-256b-4c82-901b-0d234da21d50'::uuid, '[{"kind":"d20_mode","test":{"roll":"initiative"},"mode":"advantage"},{"kind":"d20_mode","test":{"roll":"check","skills":["athletics"]},"mode":"advantage"}]'::jsonb),
  ('4e039d83-4ded-4ff6-a78e-26fce35c8116'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed","Frightened"]},"mode":"advantage"}]'::jsonb),
  ('4eca4bf8-66ea-4809-849e-a373cf010bc5'::uuid, '[{"kind":"size","purpose":"carry","steps":1}]'::jsonb),
  ('551fc54e-2f08-4144-aec5-724dfb7840bf'::uuid, '[{"kind":"defense","level":"resistance","damage_types":["cold","radiant"],"when":{"toggle":"crystalline_form"}},{"kind":"defense","level":"resistance","damage_types":["bludgeoning","piercing","slashing"],"unless":["magical"],"when":{"toggle":"crystalline_form"}},{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage","when":{"toggle":"crystalline_form"}}]'::jsonb),
  ('5892caa5-6873-41eb-a20c-94eab93a321c'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed","Frightened"]},"mode":"advantage"}]'::jsonb),
  ('599ba2f3-12ac-47f0-adc7-f62aca21f7b5'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["cold"]},"mode":"advantage"}]'::jsonb),
  ('5f5c9630-6cd0-4adf-aa58-9ceb79b4f5b6'::uuid, '[{"kind":"d20_mode","test":{"roll":"initiative"},"mode":"advantage"}]'::jsonb),
  ('606dcd84-4ff2-44ac-ab2b-6753f105a679'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed"]},"mode":"advantage"}]'::jsonb),
  ('678ac95d-f0d1-44e9-851c-8dbb6c0989bd'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","abilities":["int","wis","cha"]},"mode":"advantage"}]'::jsonb),
  ('6b92a88a-f9f1-490a-b86b-d14a05da4651'::uuid, '[{"kind":"d20_mode","test":{"roll":"check","abilities":["str"]},"mode":"advantage","when":{"toggle":"rage","armor":"not_heavy"}},{"kind":"d20_mode","test":{"roll":"save","abilities":["str"]},"mode":"advantage","when":{"toggle":"rage","armor":"not_heavy"}}]'::jsonb),
  ('714471a8-afdd-4942-ba89-f2551c26e9f5'::uuid, '[{"kind":"defense","level":"resistance","damage_types":["necrotic"]}]'::jsonb),
  ('7484e106-1178-42fd-8168-6b8619b46e41'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["poison","Poisoned"]},"mode":"advantage"}]'::jsonb),
  ('770e3b61-a693-4b66-b391-a4c1e7d9e567'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["cold"]},"mode":"advantage"}]'::jsonb),
  ('8124d97c-6682-4f40-8a26-dada5f89b1ad'::uuid, '[{"kind":"defense","level":"immunity","damage_types":["thunder"]}]'::jsonb),
  ('83ad9ed8-a04f-4c8f-9b9b-6d527334baaa'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('86b0457a-c6dc-458c-925d-5decbac2e3e8'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","abilities":["dex"]},"mode":"advantage"}]'::jsonb),
  ('874ec2b1-c12f-48b9-97b1-17134d6baca5'::uuid, '[{"kind":"speed","mode":"fly","op":"add","value":[{"kind":"flat","value":40}],"when":{"toggle":"arcane_exemplar_form"}}]'::jsonb),
  ('8cd12905-d7d0-43c8-b8b0-6e7ae8801bf2'::uuid, '[{"kind":"sense","sense":"blindsight","feet":30}]'::jsonb),
  ('9d4dc3e1-5ed8-4d34-a58e-4e974aec9f6d'::uuid, '[{"kind":"d20_mode","test":{"roll":"check","skills":["stealth"]},"mode":"advantage","when":{"toggle":"mantle_of_shadows"}}]'::jsonb),
  ('9e51c859-894f-46fb-bf83-171e31a5ffa8'::uuid, '[{"kind":"ac_base","label":"Avatar of the Wood","base":16,"add":[{"kind":"ability","ability":"dex"}],"allows_shield":true,"when":{"toggle":"avatar_of_the_wood"}},{"kind":"sense","sense":"tremorsense","feet":30,"when":{"toggle":"avatar_of_the_wood"}}]'::jsonb),
  ('a156f78b-7dcc-4c74-83e8-664289d9be3e'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('a168262a-b1d9-47f6-bf58-3fe61cee80f9'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["poison","Poisoned"]},"mode":"advantage"},{"kind":"defense","level":"resistance","damage_types":["poison"]}]'::jsonb),
  ('aafef6aa-764a-4f65-9920-e7d4d0ed08bc'::uuid, '[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}],"when":{"toggle":"mantle_of_bees"}},{"kind":"d20_mode","test":{"roll":"check","skills":["intimidation"]},"mode":"advantage","when":{"toggle":"mantle_of_bees"}}]'::jsonb),
  ('ad73eae5-0579-45bb-b39c-e5314213d69c'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed","Frightened"]},"mode":"advantage"}]'::jsonb),
  ('ae1b9afd-ce57-4f9f-a767-307c72304fa8'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed"]},"mode":"advantage"}]'::jsonb),
  ('b4e97460-233d-4e9a-a88a-3de9df2478d9'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Frightened"]},"mode":"advantage"}]'::jsonb),
  ('c10bb186-0887-4f5c-b4ca-f8b058b2658e'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","abilities":["con"],"against":["magic"]},"mode":"advantage"}]'::jsonb),
  ('c83ca41b-18aa-47fa-af41-12634b8ca792'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed"]},"mode":"advantage"}]'::jsonb),
  ('d0b56820-84b6-4e55-add3-cef717467ec7'::uuid, '[{"kind":"defense","level":"resistance","damage_types":["acid","cold","fire","lightning","thunder"],"when":{"toggle":"elemental_champion"}}]'::jsonb),
  ('d404498f-0ad6-4c7c-857c-096c554723b6'::uuid, '[{"kind":"d20_mode","test":{"roll":"initiative"},"mode":"advantage"}]'::jsonb),
  ('da858abb-e100-431c-ac7b-3d41c6e06d79'::uuid, '[{"kind":"speed","mode":"swim","op":"add","value":[{"kind":"flat","value":25}]}]'::jsonb),
  ('dfecda13-e6c6-40dc-9671-6e9eb20f2974'::uuid, '[{"kind":"d20_mode","test":{"roll":"initiative"},"mode":"advantage"}]'::jsonb),
  ('e56a99b4-2bd6-48bd-a071-57cab20f86a0'::uuid, '[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}],"when":{"toggle":"scales_of_the_wyrm"}},{"kind":"condition_immunity","conditions":["Frightened"],"when":{"toggle":"scales_of_the_wyrm"}}]'::jsonb),
  ('ed1bce86-0123-4369-8b77-8eef3fdf7d3a'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed"]},"mode":"advantage"}]'::jsonb),
  ('f2ecdc40-409c-4403-b9ed-bd5898e7a56d'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Frightened"]},"mode":"advantage"}]'::jsonb),
  ('f470dff4-ba70-461c-aa78-cc4f5c3629a6'::uuid, '[{"kind":"d20_mode","test":{"roll":"save","against":["Charmed","Frightened"]},"mode":"advantage"}]'::jsonb)
  ) as v(id, passive)
 where f.id = v.id
   and f.user_id is null
   and not f.mechanics ? 'passive';
