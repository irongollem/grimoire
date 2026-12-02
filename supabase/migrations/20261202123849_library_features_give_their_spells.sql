-- #1305 wave 4: library class features and species traits give the spells they name.
--
-- 1. Where does this fact live today? Only in each row's prose ("You know the thaumaturgy cantrip"), so nobody who holds
--    the row has the spell.
-- 2. Why no new column or table: `class_features.mechanics.grants.spells`, the field made for it; every held feature's
--    grants reach the character through private.sync_feature_spells since 20261202123330.
-- 3. What does it replace? Nothing in the schema; the prose stays as the row's description.
--
-- The data comes from scripts/features/feature-rules.ts (--rule spells): two independent readings of the 163 library rows
-- whose text names a spell, each name resolved to the library spell of the row's edition (scripts/features/curatedSpells.ts);
-- only what both agree on, or scripts/data/featureSpells/settled.json rules, is written. 53 rows gain spells: Infernal
-- Legacy, Druidic, Words of Creation, Faithful Steed, Contact Patron, Anti-Magician and most of the Grimoire species'
-- spell traits. Paladin's Smite is left out on purpose: its free Divine Smite is already the feature's own uses.
--
-- The row trigger that resyncs a feature's holders scans every character once per row; for this many rows it is held
-- off, and the holders of the rows written are resynced once each below.

alter table public.class_features disable trigger class_features_resync_feature_spells;

update public.class_features f
   set mechanics = jsonb_set(f.mechanics, '{grants}', coalesce(f.mechanics -> 'grants', '{}'::jsonb) || jsonb_build_object('spells', v.spells))
  from (values
  ('01952f36-39d2-4286-bb81-14260948716e'::uuid, '[{"spell_id":"srd_srd_2024_acid_splash"},{"spell_id":"srd_srd_2024_create_or_destroy_water","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('02126745-a829-433a-aadd-99116b035a11'::uuid, '[{"spell_id":"srd_srd_mage_hand","casting_ability":"wis"}]'::jsonb),
  ('169cca57-1075-4b38-b513-2f0fe808f883'::uuid, '[{"spell_id":"srd_srd_thaumaturgy","casting_ability":"cha"},{"spell_id":"srd_srd_hellish_rebuke","level":3,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_darkness","level":5,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('1dbbe5d8-e597-4111-b03d-b4e4df1a07d3'::uuid, '[{"spell_id":"srd_srd_poison_spray","casting_ability":"wis"}]'::jsonb),
  ('1e17aa59-3804-42f3-90cb-4f014e747342'::uuid, '[{"spell_id":"srd_srd_dispel_magic","casting_ability":"int"},{"spell_id":"srd_srd_counterspell","casting_ability":"int"}]'::jsonb),
  ('2e296fe0-c841-424d-9b56-0152dde2e1bc'::uuid, '[{"spell_id":"srd_srd_2024_fog_cloud","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_gust_of_wind","level":3,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_create_or_destroy_water","level":5,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('2edc22df-9cfb-419b-a154-4fa0281544be'::uuid, '[{"spell_id":"srd_srd_2024_shocking_grasp"}]'::jsonb),
  ('339549ab-4f91-4487-8b6e-9f3c2916f3b3'::uuid, '[{"spell_id":"srd_srd_message","level":2,"casting_ability":"wis"}]'::jsonb),
  ('371dbe9e-ef34-4de2-9065-bad446ea43a3'::uuid, '[{"spell_id":"srd_srd_2024_mage_hand","casting_ability":"int"}]'::jsonb),
  ('3c26d88a-77bc-4243-903c-97b92ea6fd98'::uuid, '[{"spell_id":"srd_srd_2024_gust_of_wind","level":3,"casting_ability":"wis","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('56450e28-0ec3-44a9-b705-6fa03470b3aa'::uuid, '[{"spell_id":"srd_srd_2024_summon_dragon","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('576eb3d5-7385-4391-a618-7bf22767d682'::uuid, '[{"spell_id":"srd_srd_produce_flame"},{"spell_id":"srd_srd_burning_hands","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('5cb4a8d4-9680-41b3-a01a-06bd1847483d'::uuid, '[{"spell_id":"srd_srd_mage_hand","casting_ability":"int"}]'::jsonb),
  ('5ccb6e37-8558-49f9-8973-90598de97f88'::uuid, '[{"spell_id":"srd_srd_fog_cloud","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_gust_of_wind","level":3,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_create_or_destroy_water","level":5,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('5d864b19-adcf-4fce-b9cf-d67518e4a893'::uuid, '[{"spell_id":"srd_srd_druidcraft","casting_ability":"cha"}]'::jsonb),
  ('60d805ab-19c4-47c0-8405-3a2854093cc9'::uuid, '[{"spell_id":"srd_srd_shield","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_detect_magic","level":5,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('6c2bbece-0b48-4738-8ce1-9c91990e4410'::uuid, '[{"spell_id":"srd_srd_2024_thaumaturgy"}]'::jsonb),
  ('728452ed-b2bf-48d4-a0b2-34db72ad13c8'::uuid, '[{"spell_id":"srd_srd_2024_druidcraft"},{"spell_id":"srd_srd_2024_faerie_fire","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_enlargereduce","level":5,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('7814b738-7f2d-4657-837f-6923d8149d10'::uuid, '[{"spell_id":"srd_srd_2024_produce_flame"},{"spell_id":"srd_srd_2024_burning_hands","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('798c6d78-56a9-4b92-b01a-30728bec7364'::uuid, '[{"spell_id":"srd_srd_true_strike","casting_ability":"cha"}]'::jsonb),
  ('81d00edf-9ef2-4188-b952-44c7322ec522'::uuid, '[{"spell_id":"srd_srd_2024_mage_hand","casting_ability":"wis"}]'::jsonb),
  ('8984139b-805b-41b8-96ca-c246a7aacaa4'::uuid, '[{"spell_id":"srd_srd_mage_hand","casting_ability":"int"}]'::jsonb),
  ('8b8c9d15-e7cc-4b22-9271-63025e84f97f'::uuid, '[{"spell_id":"srd_srd_2024_shield","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_detect_magic","level":5,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('91556f16-27c1-4712-a3c9-468bb85b029d'::uuid, '[{"spell_id":"srd_srd_mage_hand","casting_ability":"wis"}]'::jsonb),
  ('91aa82a4-707a-4b4c-a8af-39439a9e3b9a'::uuid, '[{"spell_id":"srd_srd_poison_spray","casting_ability":"cha"},{"spell_id":"srd_srd_animal_friendship","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_suggestion","level":3,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('93de2438-4ce2-4b84-8e83-fcff2c8bc7c6'::uuid, '[{"spell_id":"srd_srd_gust_of_wind","level":3,"casting_ability":"wis","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('93faffc9-9a4b-4ba9-88df-214f5794af75'::uuid, '[{"spell_id":"srd_srd_shocking_grasp"}]'::jsonb),
  ('99af9c80-791d-473e-8b92-6bc5b1e43e29'::uuid, '[{"spell_id":"srd_srd_2024_poison_spray","casting_ability":"cha"},{"spell_id":"srd_srd_2024_animal_friendship","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_suggestion","level":3,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('a3099cfb-2c5f-47ff-93fa-38f77a9472f5'::uuid, '[{"spell_id":"srd_srd_light","casting_ability":"cha"}]'::jsonb),
  ('a445136b-ec86-4eb0-9b78-17e48e54bd18'::uuid, '[{"spell_id":"srd_srd_2024_jump","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_misty_step","level":5,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('a67fc680-1ec4-4b83-92b8-345e9fa353e9'::uuid, '[{"spell_id":"srd_srd_2024_detect_magic","casting_ability":"wis","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_disguise_self","casting_ability":"wis","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('b8f3623d-a4d7-474d-b42c-e04c8381222a'::uuid, '[{"spell_id":"srd_srd_disguise_self","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('bdab6a8d-0986-4c72-8659-9274afa25fcf'::uuid, '[{"spell_id":"srd_srd_acid_splash"},{"spell_id":"srd_srd_create_or_destroy_water","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('c060784a-6339-43b2-9618-f506f18fdcaf'::uuid, '[{"spell_id":"srd_srd_druidcraft"},{"spell_id":"srd_srd_faerie_fire","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_enlargereduce","level":5,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('c43499d9-f350-444f-a02b-af577d3fca8a'::uuid, '[{"spell_id":"srd_srd_levitate","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('c785d0a2-ae8a-4ddf-8122-ab584b921c95'::uuid, '[{"spell_id":"srd_srd_acid_splash","level":2,"casting_ability":"wis"}]'::jsonb),
  ('ca32c1a3-9202-4522-b8ca-88667da8729c'::uuid, '[{"spell_id":"srd_srd_commune","casting_ability":"wis","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('ca6112e6-0f92-4395-86d0-1466ec2ccfbe'::uuid, '[{"spell_id":"srd_srd_pass_without_trace","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('cb83054d-fad8-46a3-ac1a-3539925d83ad'::uuid, '[{"spell_id":"srd_srd_2024_find_steed","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('ce9e2e55-7894-449f-a8b5-3d66eaef5b02'::uuid, '[{"spell_id":"srd_srd_2024_power_word_heal","casting_ability":"cha"},{"spell_id":"srd_srd_2024_power_word_kill","casting_ability":"cha"}]'::jsonb),
  ('cf9c891b-58bd-47f5-80ee-47d0526cb9b4'::uuid, '[{"spell_id":"srd_srd_jump","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_misty_step","level":5,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('cfdf285d-88e1-48bf-b08c-8e00a79ec1d8'::uuid, '[{"spell_id":"srd_srd_spare_the_dying","casting_ability":"cha"},{"spell_id":"srd_srd_bless","level":3,"casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('d6ab5b70-c927-42a8-8227-56d67f3295ab'::uuid, '[{"spell_id":"srd_srd_2024_speak_with_animals","casting_ability":"wis"}]'::jsonb),
  ('d82e6cb7-3cae-4639-92e4-50a8cfa24fe7'::uuid, '[{"spell_id":"srd_srd_2024_light","casting_ability":"cha"}]'::jsonb),
  ('dae3cda9-e6e2-4c42-9104-bb177a648242'::uuid, '[{"spell_id":"srd_srd_detect_magic","casting_ability":"wis","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_disguise_self","casting_ability":"wis","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('e8a98084-2b84-405d-8c71-745c09cd154e'::uuid, '[{"spell_id":"srd_srd_2024_pass_without_trace","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('ebb93f24-f4ae-4c83-b9e8-8fd07137f360'::uuid, '[{"spell_id":"srd_srd_poison_spray","casting_ability":"int"},{"spell_id":"srd_srd_suggestion","level":3,"casting_ability":"int","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_tongues","level":5,"casting_ability":"int","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('ee8134a0-d0f6-4cba-b8aa-245412a04814'::uuid, '[{"spell_id":"srd_srd_shillelagh","casting_ability":"cha"}]'::jsonb),
  ('eed98b2f-44c9-426a-ba7e-bad9c22662e5'::uuid, '[{"spell_id":"srd_srd_true_strike","level":2,"casting_ability":"wis"}]'::jsonb),
  ('f7ced815-4181-411c-8761-fb36e07960db'::uuid, '[{"spell_id":"srd_srd_2024_levitate","level":3,"free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('f94d9a64-21c8-44e4-b969-53454ca30f11'::uuid, '[{"spell_id":"srd_srd_2024_disguise_self","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}},{"spell_id":"srd_srd_2024_hex","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('fb72e5e5-8e30-4b00-a597-5647899e9f21'::uuid, '[{"spell_id":"srd_srd_2024_contact_other_plane","casting_ability":"cha","free_cast":{"uses":1,"resets_on":"long_rest"}}]'::jsonb),
  ('fd9d2dda-5f25-40e8-a018-86425ca2d874'::uuid, '[{"spell_id":"srd_srd_shillelagh","casting_ability":"wis"}]'::jsonb)
  ) as v(id, spells)
 where f.id = v.id
   and f.user_id is null
   and not coalesce(f.mechanics -> 'grants' ? 'spells', false);

alter table public.class_features enable trigger class_features_resync_feature_spells;

do $$
declare
  v_member uuid;
begin
  for v_member in
    select distinct pm.id from public.party_members pm
     where exists (select 1 from private.character_features(pm.id) held
                    where held.feature_id = any (array['01952f36-39d2-4286-bb81-14260948716e','02126745-a829-433a-aadd-99116b035a11','169cca57-1075-4b38-b513-2f0fe808f883','1dbbe5d8-e597-4111-b03d-b4e4df1a07d3','1e17aa59-3804-42f3-90cb-4f014e747342','2e296fe0-c841-424d-9b56-0152dde2e1bc','2edc22df-9cfb-419b-a154-4fa0281544be','339549ab-4f91-4487-8b6e-9f3c2916f3b3','371dbe9e-ef34-4de2-9065-bad446ea43a3','3c26d88a-77bc-4243-903c-97b92ea6fd98','56450e28-0ec3-44a9-b705-6fa03470b3aa','576eb3d5-7385-4391-a618-7bf22767d682','5cb4a8d4-9680-41b3-a01a-06bd1847483d','5ccb6e37-8558-49f9-8973-90598de97f88','5d864b19-adcf-4fce-b9cf-d67518e4a893','60d805ab-19c4-47c0-8405-3a2854093cc9','6c2bbece-0b48-4738-8ce1-9c91990e4410','728452ed-b2bf-48d4-a0b2-34db72ad13c8','7814b738-7f2d-4657-837f-6923d8149d10','798c6d78-56a9-4b92-b01a-30728bec7364','81d00edf-9ef2-4188-b952-44c7322ec522','8984139b-805b-41b8-96ca-c246a7aacaa4','8b8c9d15-e7cc-4b22-9271-63025e84f97f','91556f16-27c1-4712-a3c9-468bb85b029d','91aa82a4-707a-4b4c-a8af-39439a9e3b9a','93de2438-4ce2-4b84-8e83-fcff2c8bc7c6','93faffc9-9a4b-4ba9-88df-214f5794af75','99af9c80-791d-473e-8b92-6bc5b1e43e29','a3099cfb-2c5f-47ff-93fa-38f77a9472f5','a445136b-ec86-4eb0-9b78-17e48e54bd18','a67fc680-1ec4-4b83-92b8-345e9fa353e9','b8f3623d-a4d7-474d-b42c-e04c8381222a','bdab6a8d-0986-4c72-8659-9274afa25fcf','c060784a-6339-43b2-9618-f506f18fdcaf','c43499d9-f350-444f-a02b-af577d3fca8a','c785d0a2-ae8a-4ddf-8122-ab584b921c95','ca32c1a3-9202-4522-b8ca-88667da8729c','ca6112e6-0f92-4395-86d0-1466ec2ccfbe','cb83054d-fad8-46a3-ac1a-3539925d83ad','ce9e2e55-7894-449f-a8b5-3d66eaef5b02','cf9c891b-58bd-47f5-80ee-47d0526cb9b4','cfdf285d-88e1-48bf-b08c-8e00a79ec1d8','d6ab5b70-c927-42a8-8227-56d67f3295ab','d82e6cb7-3cae-4639-92e4-50a8cfa24fe7','dae3cda9-e6e2-4c42-9104-bb177a648242','e8a98084-2b84-405d-8c71-745c09cd154e','ebb93f24-f4ae-4c83-b9e8-8fd07137f360','ee8134a0-d0f6-4cba-b8aa-245412a04814','eed98b2f-44c9-426a-ba7e-bad9c22662e5','f7ced815-4181-411c-8761-fb36e07960db','f94d9a64-21c8-44e4-b969-53454ca30f11','fb72e5e5-8e30-4b00-a597-5647899e9f21','fd9d2dda-5f25-40e8-a018-86425ca2d874']::uuid[]))
  loop
    perform private.try_sync_feature_spells(v_member);
  end loop;
end $$;
