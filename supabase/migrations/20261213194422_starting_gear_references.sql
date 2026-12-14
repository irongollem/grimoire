-- Migration: starting_gear_references
-- Equipment prose describes choices, keepsakes and flavour. It cannot identify a catalogue
-- row, distinguish an edition or say whether twenty arrows are one bundle. Store the
-- actionable choices on their owning background. Existing bundle_items and pending
-- class_choices already have the right lifetime and only need their element shape changed.
alter table public.library_backgrounds add column equipment_grants jsonb;
alter table public.backgrounds add column equipment_grants jsonb;

-- Snapshot of the curated seed for existing books. A fresh install also seeds the
-- Grimoire backgrounds in migrations, before the external catalogue is imported.
update public.library_backgrounds b set equipment_grants = g.grants
from (values
  ('grimoire_2024_arcane_apprentice', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_calligrapher_s_supplies","quantity":1},{"library_item_id":"srd_grimoire_bundled_arcane_focus_wand","quantity":1},{"library_item_id":"srd_grimoire_bundled_book","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["3 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_archaeologist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_cartographer_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_shovel","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_hooded","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_backpack","quantity":1}],"coins":["23 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_artisan', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_carpenter_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_crowbar","quantity":1},{"library_item_id":"srd_grimoire_bundled_backpack","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["36 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_bounty_hunter', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_manacles","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_bedroll","quantity":1}],"coins":["19 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_charlatan', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_forgery_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_costume","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_perfume_vial","quantity":1}],"coins":["10 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_courtier', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_calligrapher_s_supplies","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_perfume_vial","quantity":1}],"coins":["10 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_entertainer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_lute","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_costume","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["8 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_far_traveller', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_flute","quantity":1},{"library_item_id":"srd_grimoire_bundled_crystal","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_backpack","quantity":1},{"library_item_id":"srd_grimoire_bundled_bedroll","quantity":1}],"coins":["33 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_farmer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_carpenter_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_shovel","quantity":1},{"library_item_id":"srd_grimoire_bundled_druidic_focus","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pot_iron","quantity":1}],"coins":["35 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_gladiator', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_smith_s_tools","quantity":1},{"library_item_id":"srd_srd_2024_spear","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_healer_s_kit","quantity":1}],"coins":["22 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_guard', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_dragonchess_set","quantity":1},{"library_item_id":"srd_srd_2024_spear","quantity":1},{"library_item_id":"srd_grimoire_bundled_manacles","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_hooded","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["39 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_guide', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_cartographer_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_druidic_focus","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_bedroll","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_hunting_trap","quantity":1}],"coins":["25 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_herbalist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_herbalism_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_druidic_focus","quantity":1},{"library_item_id":"srd_grimoire_bundled_healer_s_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pot_iron","quantity":1}],"coins":["35 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_hermit', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_herbalism_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_holy_symbol","quantity":1},{"library_item_id":"srd_grimoire_bundled_book","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_bedroll","quantity":1}],"coins":["12 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_investigator', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_hooded","quantity":1},{"library_item_id":"srd_grimoire_bundled_crowbar","quantity":1},{"library_item_id":"srd_srd_2024_dagger","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["14 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_knight', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_dragonchess_set","quantity":1},{"library_item_id":"srd_srd_2024_lance","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_bedroll","quantity":1}],"coins":["36 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_merchant', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_navigator_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_merchant_s_scale","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_scroll_case","quantity":1}],"coins":["17 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_noble', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_dragonchess_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_perfume_vial","quantity":1},{"library_item_id":"srd_grimoire_bundled_scroll_case","quantity":1}],"coins":["28 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_sailor', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_navigator_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_srd_2024_dagger","quantity":1}],"coins":["20 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_scribe', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_calligrapher_s_supplies","quantity":1},{"library_item_id":"srd_grimoire_bundled_book","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_scroll_case","quantity":1}],"coins":["12 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_spy', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_costume","quantity":1},{"library_item_id":"srd_srd_2024_dagger","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["16 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_2024_wayfarer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_bedroll","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1}],"coins":["21 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('grimoire_arcane_apprentice', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_spellbook","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_pen","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_archaeologist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_shovel","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_hooded","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_journal","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_artisan', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_bounty_hunter', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_manacles","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_playing_card_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_charlatan', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_forgery_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_courtier', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_signet_ring","quantity":1},{"library_item_id":"srd_grimoire_bundled_letter_of_introduction","quantity":1},{"library_item_id":"srd_grimoire_bundled_calligrapher_s_supplies","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["20 GP"]},"b":null}'::jsonb),
  ('grimoire_entertainer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_costume","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_far_traveller', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_farmer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_carpenter_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_shovel","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_gladiator', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_smith_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_gaming_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_guard', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_gaming_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_guide', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_cartographer_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_hooded","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_herbalist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_herbalism_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_hooded","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_hermit', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_herbalism_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_scroll_case","quantity":1},{"library_item_id":"srd_grimoire_bundled_blanket","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["5 GP"]},"b":null}'::jsonb),
  ('grimoire_investigator', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_journal","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_knight', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_dragonchess_set","quantity":1},{"library_item_id":"srd_srd_lance","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_merchant', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_merchant_s_scale","quantity":1},{"library_item_id":"srd_grimoire_bundled_journal","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_pen","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_navigator_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["20 GP"]},"b":null}'::jsonb),
  ('grimoire_noble', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_signet_ring","quantity":1},{"library_item_id":"srd_grimoire_bundled_playing_card_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_coin_purse","quantity":1}],"coins":["25 GP"]},"b":null}'::jsonb),
  ('grimoire_sailor', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_rope_silk_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_scribe', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_calligrapher_s_supplies","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_pen","quantity":3},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('grimoire_spy', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_poisoner_s_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_mirror_steel","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('grimoire_wayfarer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_dice_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_bedroll","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_a5e_ag_acolyte', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_holy_symbol","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_robes","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_artisan', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_charlatan', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_forgery_kit","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_criminal', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_cultist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_holy_symbol","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_robes","quantity":1},{"library_item_id":"srd_grimoire_bundled_torch","quantity":5}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_entertainer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_costume","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_exile', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_rations_1_day","quantity":10}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_farmer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_shovel","quantity":1},{"library_item_id":"srd_grimoire_bundled_saddlebag","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_folk_hero', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_gambler', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_dice_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_playing_card_set","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_guard', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_srd_halberd","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_guildmember', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_hermit', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_herbalism_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_rations_1_day","quantity":7}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_marauder', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_signal_whistle","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_noble', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_signet_ring","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_outlander', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_waterskin","quantity":1},{"library_item_id":"srd_grimoire_bundled_healer_s_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_rations_1_day","quantity":7}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_sage', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_pen","quantity":1},{"library_item_id":"srd_grimoire_bundled_parchment_one_sheet","quantity":50},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_sailor', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_navigator_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_soldier', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_rations_1_day","quantity":7}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_trader', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_abacus","quantity":1},{"library_item_id":"srd_grimoire_bundled_merchant_s_scale","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ag_urchin', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ddg_deep_hunter', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_chalk_1_piece","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_hunting_trap","quantity":2}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ddg_dungeon_robber', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_cartographer_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_pick_miner_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_shovel","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ddg_escapee_from_below', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_ddg_imposter', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_gpg_cursed', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_rations_1_day","quantity":4},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_a5e_gpg_haunted', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_rations_1_day","quantity":2},{"library_item_id":"srd_grimoire_bundled_bell","quantity":1},{"library_item_id":"srd_grimoire_bundled_candle","quantity":5},{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_pen","quantity":1},{"library_item_id":"srd_grimoire_bundled_paper_one_sheet","quantity":10},{"library_item_id":"srd_grimoire_bundled_chalk_1_piece","quantity":5},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":[]},"b":null}'::jsonb),
  ('srd_open5e_con_artist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_disguise_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('srd_open5e_scoundrel', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_ball_bearings_bag_of_1_000","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_srd_2024_acolyte', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_calligrapher_s_supplies","quantity":1},{"library_item_id":"srd_grimoire_bundled_book","quantity":1},{"library_item_id":"srd_grimoire_bundled_holy_symbol","quantity":1},{"library_item_id":"srd_grimoire_bundled_parchment_one_sheet","quantity":10},{"library_item_id":"srd_grimoire_bundled_robes","quantity":1}],"coins":["8 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('srd_srd_2024_criminal', '{"a":{"items":[{"library_item_id":"srd_srd_2024_dagger","quantity":2},{"library_item_id":"srd_grimoire_bundled_thieves_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_crowbar","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":2},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["16 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('srd_srd_2024_sage', '{"a":{"items":[{"library_item_id":"srd_srd_2024_quarterstaff","quantity":1},{"library_item_id":"srd_grimoire_bundled_calligrapher_s_supplies","quantity":1},{"library_item_id":"srd_grimoire_bundled_book","quantity":1},{"library_item_id":"srd_grimoire_bundled_parchment_one_sheet","quantity":8},{"library_item_id":"srd_grimoire_bundled_robes","quantity":1}],"coins":["8 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('srd_srd_2024_soldier', '{"a":{"items":[{"library_item_id":"srd_srd_2024_spear","quantity":1},{"library_item_id":"srd_srd_2024_shortbow","quantity":1},{"library_item_id":"srd_grimoire_bundled_arrows_20","quantity":1},{"library_item_id":"srd_grimoire_bundled_gaming_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_healer_s_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_quiver","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1}],"coins":["14 GP"]},"b":{"items":[],"coins":["50 GP"]}}'::jsonb),
  ('srd_srd_acolyte', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_holy_symbol","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('srd_tdcs_crime_syndicate_member', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_tdcs_elemental_warden', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_tdcs_lyceum_student', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":2},{"library_item_id":"srd_grimoire_bundled_ink_pen","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_parchment_one_sheet","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_tdcs_recovered_cultist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_holy_symbol","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('srd_toh_court_servant', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["20 GP"]},"b":null}'::jsonb),
  ('srd_toh_desert_runner', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_herbalism_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_waterskin","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_destined', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('srd_toh_diplomat', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_fine","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["20 GP"]},"b":null}'::jsonb),
  ('srd_toh_forest_dweller', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_hunting_trap","quantity":1},{"library_item_id":"srd_grimoire_bundled_whetstone","quantity":1},{"library_item_id":"srd_grimoire_bundled_explorer_s_pack","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["5 GP"]},"b":null}'::jsonb),
  ('srd_toh_former_adventurer', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["15 GP"]},"b":null}'::jsonb),
  ('srd_toh_freebooter', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_rope_hempen_50_feet","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_gamekeeper', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_leatherworker_s_tools","quantity":1},{"library_item_id":"srd_grimoire_bundled_hunting_trap","quantity":1},{"library_item_id":"srd_grimoire_bundled_fishing_tackle","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_innkeeper', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["20 GP"]},"b":null}'::jsonb),
  ('srd_toh_mercenary_company_scion', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_backpack","quantity":1},{"library_item_id":"srd_grimoire_bundled_signet_ring","quantity":1},{"library_item_id":"srd_grimoire_bundled_mess_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["20 GP"]},"b":null}'::jsonb),
  ('srd_toh_mercenary_recruit', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_letter_of_introduction","quantity":1},{"library_item_id":"srd_grimoire_bundled_gaming_set","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_monstrous_adoptee', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_traveler_s","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["5 GP"]},"b":null}'::jsonb),
  ('srd_toh_mysterious_origins', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["5 GP"]},"b":null}'::jsonb),
  ('srd_toh_northern_minstrel', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_book","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_occultist', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_book","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_1_ounce_bottle","quantity":1},{"library_item_id":"srd_grimoire_bundled_ink_pen","quantity":1},{"library_item_id":"srd_grimoire_bundled_journal","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_bullseye","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["5 GP"]},"b":null}'::jsonb),
  ('srd_toh_parfumier', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_herbalism_kit","quantity":1},{"library_item_id":"srd_grimoire_bundled_coin_purse","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_scoundrel', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_ball_bearings_bag_of_1_000","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_sentry', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_shield","quantity":1},{"library_item_id":"srd_grimoire_bundled_clothes_common","quantity":1},{"library_item_id":"srd_grimoire_bundled_lantern_hooded","quantity":1},{"library_item_id":"srd_grimoire_bundled_signal_whistle","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["10 GP"]},"b":null}'::jsonb),
  ('srd_toh_trophy_hunter', '{"a":{"items":[{"library_item_id":"srd_grimoire_bundled_bridle_and_bit","quantity":1},{"library_item_id":"srd_grimoire_bundled_pouch","quantity":1}],"coins":["5 GP"]},"b":null}'::jsonb)
) as g(id, grants) where b.id = g.id;

-- Everything below is a one-time translation of user-entered names. The client
-- never interprets prose or reconstructs an item id from its spelling.
create function pg_temp.gear_entry(label text, edition text, amount int default 1)
returns jsonb language sql stable as $$
  with input as (
    select lower(regexp_replace(trim(translate(label, '‘’', '''''')), '^(a set of |an? )|[.]$', '', 'gi')) as key
  ), aliases(key, target, units) as (values
    ('traveler''s clothes', 'clothes, traveler''s', 1),
    ('traveller''s clothes', 'clothes, traveler''s', 1),
    ('common clothes', 'clothes, common', 1),
    ('fine clothes', 'clothes, fine', 1),
    ('costume', 'clothes, costume', 1),
    ('robe', 'robes', 1),
    ('hooded lantern', 'lantern, hooded', 1),
    ('bullseye lantern', 'lantern, bullseye', 1),
    ('iron pot', 'pot, iron', 1),
    ('ink', 'ink (1 ounce bottle)', 1),
    ('perfume', 'perfume (vial)', 1),
    ('book (history)', 'book', 1),
    ('book (prayers)', 'book', 1),
    ('parchment (8 sheets)', 'parchment (one sheet)', 8),
    ('parchment (10 sheets)', 'parchment (one sheet)', 10),
    ('druidic focus (sprig of mistletoe)', 'druidic focus', 1),
    ('case (map or scroll)', 'scroll case', 1),
    ('rope', 'rope, hempen (50 feet)', 1),
    ('gaming set (same as above)', 'gaming set', 1),
    ('2 daggers', 'dagger', 2),
    ('2 pouches', 'pouch', 2),
    ('20 arrows', 'arrows (20)', 1),
    ('leather armor', 'leather', 1),
    ('light crossbow', 'crossbow, light', 1)
  )
  select jsonb_build_object('library_item_id', li.id, 'quantity',
    greatest(1, amount) * case when lower(li.name) = input.key then 1 else aliases.units end)
  from input left join aliases using (key)
  join public.library_items li on lower(li.name) in (input.key, aliases.target)
  where (li.ruleset is null or li.ruleset = coalesce(edition,'2024'))
    and li.source_document_key in ('grimoire-bundled', 'srd-' || coalesce(edition,'2024'))
  order by (lower(li.name) = input.key) desc, li.ruleset nulls last, li.id limit 1
$$;

-- Repeats of one item (a pack listing Rope twice) become one entry with the summed quantity:
-- an id is a row's identity in the editor, and the total granted stays the same.
create function pg_temp.gear_entries(entries jsonb, edition text)
returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('library_item_id', id, 'quantity', quantity) order by first), '[]'::jsonb)
  from (
    select item->>'library_item_id' as id, sum(coalesce((item->>'quantity')::int, 1)) as quantity, min(ord) as first
    from (
      select ord, case when e ? 'library_item_id' then e
        else pg_temp.gear_entry(coalesce(e->>'name', e #>> '{}'), edition, coalesce((e->>'quantity')::int,1)) end item
      from jsonb_array_elements(entries) with ordinality as x(e,ord)
    ) resolved
    where item is not null
    group by item->>'library_item_id'
  ) merged
$$;

update public.library_items set bundle_items = pg_temp.gear_entries(bundle_items, ruleset)
where jsonb_typeof(bundle_items) = 'array';

-- Keep unmappable custom pack contents as author notes so no authored text is lost.
create function pg_temp.gear_note(notes text, unresolved text) returns text language plpgsql as $$
declare
  doc jsonb;
  line text := 'Unlinked pack contents: ' || unresolved;
begin
  if unresolved is null then return notes; end if;
  if left(ltrim(notes),1) = '{' then
    doc := notes::jsonb;
    if doc->>'type' = 'doc' and jsonb_typeof(doc->'content') = 'array' then
      return jsonb_set(doc, '{content}', (doc->'content') || jsonb_build_array(
        jsonb_build_object('type','paragraph','content',jsonb_build_array(
          jsonb_build_object('type','text','text',line)))))::text;
    end if;
  end if;
  return concat_ws(E'\n', notes, line);
exception when invalid_text_representation then return concat_ws(E'\n', notes, line);
end $$;

with converted as (
  select i.id, pg_temp.gear_entries(i.bundle_items, i.ruleset) as entries,
    (select string_agg(coalesce(e->>'quantity','1') || ' × ' || (e->>'name'), ', ' order by ord)
     from jsonb_array_elements(i.bundle_items) with ordinality as t(e,ord)
     where e ? 'name' and pg_temp.gear_entry(e->>'name', i.ruleset) is null) as unresolved
  from public.items i where jsonb_typeof(i.bundle_items) = 'array'
)
update public.items i set bundle_items = c.entries,
  dm_notes = pg_temp.gear_note(i.dm_notes, c.unresolved)
from converted c where c.id = i.id;

-- Pending grants already contain the chosen list. Never credit coins again.
-- A plan with any name that does not resolve is left as it was: the client refuses to grant it
-- (and reports it) rather than seat the character with part of the gear the player chose.
update public.party_members p set class_choices = jsonb_set(p.class_choices,
  '{starting_grants,background_items}',
  pg_temp.gear_entries(p.class_choices #> '{starting_grants,background_items}', p.ruleset))
where jsonb_typeof(p.class_choices #> '{starting_grants,background_items}') = 'array'
  and not exists (
    select 1 from jsonb_array_elements(p.class_choices #> '{starting_grants,background_items}') e
    where not e ? 'library_item_id'
      and pg_temp.gear_entry(coalesce(e->>'name', e #>> '{}'), p.ruleset) is null);

-- Flatten an editor document the way src/lib/tiptap/tiptapText.ts does: inline text runs on
-- (a bold "15" and a plain " GP" stay "15 GP"), a block or a hard break ends a line.
create function pg_temp.gear_walk(node jsonb) returns text language plpgsql as $$
declare
  out text := coalesce(node->>'text', '');
  child jsonb;
begin
  if node->>'type' = 'hardBreak' then return E'\n'; end if;
  if jsonb_typeof(node->'content') = 'array' then
    for child in select c from jsonb_array_elements(node->'content') c loop
      out := out || pg_temp.gear_walk(child);
    end loop;
  end if;
  if node->>'type' in ('paragraph','heading','listItem') or node->>'type' like '%List' then
    out := out || E'\n';
  end if;
  return out;
end $$;

-- Keeps the original document unchanged.
create function pg_temp.gear_text(raw text) returns text language plpgsql as $$
begin
  if left(ltrim(raw),1) <> '{' then return raw; end if;
  return pg_temp.gear_walk(raw::jsonb);
exception when invalid_text_representation then return raw;
end $$;

create function pg_temp.gear_loadout(prose text, edition text)
returns jsonb language sql stable as $$
  with tokens as (
    select trim(regexp_replace(part, '[.;]\s*$', '')) as label, ord
    from regexp_split_to_table(prose, ',| and |\n','i') with ordinality as x(part,ord)
  )
  select jsonb_build_object(
    'items', pg_temp.gear_entries(coalesce(jsonb_agg(label order by ord), '[]'), edition),
    'coins', coalesce(jsonb_agg(label order by ord) filter (where label ~* '^\d+\s*(cp|sp|ep|gp|pp)$'), '[]'))
  from tokens
$$;

with old as (
  select id, ruleset, pg_temp.gear_text(equipment) as prose from public.backgrounds where equipment is not null
), choices as (
  select *, regexp_match(prose, '(?:\(A\)|Option A:)(.*?)(?:;?\s*or\s*)?(?:\(B\)|Option B:)(.*)$','i') as parts
  from old
)
update public.backgrounds b set equipment_grants = jsonb_build_object(
  'a', pg_temp.gear_loadout(coalesce(c.parts[1], c.prose), c.ruleset),
  'b', case when c.parts is not null then pg_temp.gear_loadout(c.parts[2], c.ruleset) end)
from choices c where c.id = b.id;

drop function pg_temp.gear_note(text,text), pg_temp.gear_loadout(text,text), pg_temp.gear_text(text), pg_temp.gear_walk(jsonb),
  pg_temp.gear_entries(jsonb,text), pg_temp.gear_entry(text,text,int);
