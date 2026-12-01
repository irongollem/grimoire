-- One library entry per magic item (#1359 part c): 88 families of repeated rows ("Flame Tongue (Longsword)", "Flame Tongue
-- (Greatsword)" ...) become entries that come on bases (library_items.bases, 20261201084744), about nine hundred rows fewer.
-- No table and no column. A member's picture moves to its base in the entry's list; whatever names a member is moved to the entry on
-- that base. The families' own rules the plain-bonus pass left (20261201082056) are written here, read from their text.

-- ── The name a base takes inside another name ────────────────────────────────
-- As heldItem's baseInName: the 2014 book's "Crossbow, hand" and "Chain mail" make a "Hand Crossbow (+1)" and an "Agile Chain Mail".
create or replace function private.held_item_name(p_name text, p_bases jsonb, p_base text) returns text
    language sql stable security definer set search_path to ''
    as $$
  select case when made.name is null then p_name
              when p_bases ->> 'name' is not null then replace(p_bases ->> 'name', '{base}', made.name)
              else p_name || ' (' || made.name || ')' end
    from (select 1) one
    left join lateral (
      select string_agg(upper(left(word, 1)) || substr(word, 2), ' ' order by n) as name
        from public.library_items l
       cross join lateral regexp_split_to_table(regexp_replace(l.name, '^([^,]+), (.+)$', '\2 \1'), ' ') with ordinality as w(word, n)
       where l.id = p_base
    ) made on true;
$$;
revoke all on function private.held_item_name(text, jsonb, text) from public;

-- ── Prices and weights of what the entries are made from ─────────────────────
-- Open5e carries no price for a mundane weapon or armour, and "0.00" for a magic item it has none for (src/lib/library/baseGear.ts).
update public.library_items li set cost = c.cost
  from (values
  ('srd_srd_2024_battleaxe', '10 gp'), ('srd_srd_2024_blowgun', '10 gp'), ('srd_srd_2024_breastplate', '400 gp'), ('srd_srd_2024_chain_mail', '75 gp'),
  ('srd_srd_2024_chain_shirt', '50 gp'), ('srd_srd_2024_club', '1 sp'), ('srd_srd_2024_dagger', '2 gp'), ('srd_srd_2024_dart', '5 cp'),
  ('srd_srd_2024_flail', '10 gp'), ('srd_srd_2024_glaive', '20 gp'), ('srd_srd_2024_greataxe', '30 gp'), ('srd_srd_2024_greatclub', '2 sp'),
  ('srd_srd_2024_greatsword', '50 gp'), ('srd_srd_2024_halberd', '20 gp'), ('srd_srd_2024_half_plate_armor', '750 gp'), ('srd_srd_2024_hand_crossbow', '75 gp'),
  ('srd_srd_2024_handaxe', '5 gp'), ('srd_srd_2024_heavy_crossbow', '50 gp'), ('srd_srd_2024_hide_armor', '10 gp'), ('srd_srd_2024_javelin', '5 sp'),
  ('srd_srd_2024_lance', '10 gp'), ('srd_srd_2024_leather_armor', '10 gp'), ('srd_srd_2024_light_crossbow', '25 gp'), ('srd_srd_2024_light_hammer', '2 gp'),
  ('srd_srd_2024_longbow', '50 gp'), ('srd_srd_2024_longsword', '15 gp'), ('srd_srd_2024_mace', '5 gp'), ('srd_srd_2024_maul', '10 gp'),
  ('srd_srd_2024_morningstar', '15 gp'), ('srd_srd_2024_musket', '500 gp'), ('srd_srd_2024_padded_armor', '5 gp'), ('srd_srd_2024_pike', '5 gp'),
  ('srd_srd_2024_pistol', '250 gp'), ('srd_srd_2024_plate_armor', '1500 gp'), ('srd_srd_2024_quarterstaff', '2 sp'), ('srd_srd_2024_rapier', '25 gp'),
  ('srd_srd_2024_ring_mail', '30 gp'), ('srd_srd_2024_scale_mail', '50 gp'), ('srd_srd_2024_scimitar', '25 gp'), ('srd_srd_2024_shield', '10 gp'),
  ('srd_srd_2024_shortbow', '25 gp'), ('srd_srd_2024_shortsword', '10 gp'), ('srd_srd_2024_sickle', '1 gp'), ('srd_srd_2024_sling', '1 sp'),
  ('srd_srd_2024_spear', '1 gp'), ('srd_srd_2024_splint_armor', '200 gp'), ('srd_srd_2024_studded_leather_armor', '45 gp'), ('srd_srd_2024_trident', '5 gp'),
  ('srd_srd_2024_war_pick', '5 gp'), ('srd_srd_2024_warhammer', '15 gp'), ('srd_srd_2024_whip', '2 gp'), ('srd_srd_battleaxe', '10 gp'),
  ('srd_srd_blowgun', '10 gp'), ('srd_srd_breastplate', '400 gp'), ('srd_srd_chain_mail', '75 gp'), ('srd_srd_chain_shirt', '50 gp'),
  ('srd_srd_club', '1 sp'), ('srd_srd_crossbow_hand', '75 gp'), ('srd_srd_crossbow_heavy', '50 gp'), ('srd_srd_crossbow_light', '25 gp'),
  ('srd_srd_dagger', '2 gp'), ('srd_srd_dart', '5 cp'), ('srd_srd_flail', '10 gp'), ('srd_srd_glaive', '20 gp'),
  ('srd_srd_greataxe', '30 gp'), ('srd_srd_greatclub', '2 sp'), ('srd_srd_greatsword', '50 gp'), ('srd_srd_halberd', '20 gp'),
  ('srd_srd_half_plate', '750 gp'), ('srd_srd_handaxe', '5 gp'), ('srd_srd_hide', '10 gp'), ('srd_srd_javelin', '5 sp'),
  ('srd_srd_lance', '10 gp'), ('srd_srd_leather', '10 gp'), ('srd_srd_light_hammer', '2 gp'), ('srd_srd_longbow', '50 gp'),
  ('srd_srd_longsword', '15 gp'), ('srd_srd_mace', '5 gp'), ('srd_srd_maul', '10 gp'), ('srd_srd_morningstar', '15 gp'),
  ('srd_srd_net', '1 gp'), ('srd_srd_padded', '5 gp'), ('srd_srd_pike', '5 gp'), ('srd_srd_plate', '1500 gp'),
  ('srd_srd_quarterstaff', '2 sp'), ('srd_srd_rapier', '25 gp'), ('srd_srd_ring_mail', '30 gp'), ('srd_srd_scale_mail', '50 gp'),
  ('srd_srd_scimitar', '25 gp'), ('srd_srd_shortbow', '25 gp'), ('srd_srd_shortsword', '10 gp'), ('srd_srd_sickle', '1 gp'),
  ('srd_srd_sling', '1 sp'), ('srd_srd_spear', '1 gp'), ('srd_srd_splint', '200 gp'), ('srd_srd_studded_leather', '45 gp'),
  ('srd_srd_trident', '5 gp'), ('srd_srd_war_pick', '5 gp'), ('srd_srd_warhammer', '15 gp'), ('srd_srd_whip', '2 gp')
  ) c(id, cost)
 where li.id = c.id and li.cost is null;
update public.library_items set cost = null where cost in ('0.00', 'null');
update public.library_items set cost = '50 gp' where id = 'srd_srd_potion_of_healing' and cost = '50.00';
-- SRD 5.2 prints a warhammer at 5 lb; 5.1 at 2.
update public.library_items set weight = 5 where id = 'srd_srd_2024_warhammer';
-- A5E: Weapon +3 is very rare, as its own text says.
update public.library_items set rarity = 'very_rare' where id = 'srd_a5e_weapon_3' and rarity = 'uncommon';

-- ── The families ─────────────────────────────────────────────────────────────
-- `template`: the member whose words and numbers the entry takes when it has no row of its own yet (a book's own "Mordant Blade" has).
create temporary table fold_entries (entry text primary key, record_key text, template text, name text, pattern text, rules jsonb, concept text, on_bases boolean) on commit drop;
insert into fold_entries values
  ('srd_srd_adamantine_armor', 'srd_adamantine-armor', 'srd_srd_adamantine_armor_breastplate', 'Adamantine Armor', null, '{}'::jsonb, 'adamantine_armor', true),
  ('srd_srd_armor_of_resistance', 'srd_armor-of-resistance', 'srd_srd_armor_of_resistance_breastplate', 'Armor of Resistance', null, '{}'::jsonb, 'armor_of_resistance', true),
  ('srd_srd_mithral_armor', 'srd_mithral-armor', 'srd_srd_mithral_armor_breastplate', 'Mithral Armor', null, '{"armor": {"no_stealth_disadvantage": true, "no_strength": true}}'::jsonb, 'mithral_armor', true),
  ('srd_srd_dancing_sword', 'srd_dancing-sword', 'srd_srd_dancing_sword_longsword', 'Dancing Sword', null, '{}'::jsonb, 'dancing_sword', true),
  ('srd_srd_defender', 'srd_defender', 'srd_srd_defender_longsword', 'Defender', null, '{}'::jsonb, 'defender', true),
  ('srd_srd_dragon_slayer', 'srd_dragon-slayer', 'srd_srd_dragon_slayer_longsword', 'Dragon Slayer', null, '{"weapon": {"extra": [{"label": "Dragon''s bane", "dice": "3d6", "against": ["dragon"]}]}}'::jsonb, 'dragon_slayer', true),
  ('srd_srd_flame_tongue', 'srd_flame-tongue', 'srd_srd_flame_tongue_longsword', 'Flame Tongue', null, '{"weapon": {"extra": [{"label": "Flames", "dice": "2d6", "type": "fire", "choice": true}]}}'::jsonb, 'flame_tongue', true),
  ('srd_srd_frost_brand', 'srd_frost-brand', 'srd_srd_frost_brand_longsword', 'Frost Brand', null, '{"weapon": {"extra": [{"label": "Frost", "dice": "1d6", "type": "cold"}]}, "passive": [{"kind": "defense", "level": "resistance", "damage_types": ["fire"], "when": {"attuned": true}}]}'::jsonb, 'frost_brand', true),
  ('srd_srd_giant_slayer', 'srd_giant-slayer', 'srd_srd_giant_slayer_longsword', 'Giant Slayer', null, '{"weapon": {"extra": [{"label": "Giant''s bane", "dice": "2d6", "against": ["giant"]}]}}'::jsonb, 'giant_slayer', true),
  ('srd_srd_holy_avenger', 'srd_holy-avenger', 'srd_srd_holy_avenger_longsword', 'Holy Avenger', null, '{"weapon": {"extra": [{"label": "Holy", "dice": "2d10", "type": "radiant", "against": ["fiend", "undead"]}]}, "passive": [{"kind": "d20_mode", "mode": "advantage", "test": {"roll": "save", "against": ["magic"]}, "when": {"attuned": true}}]}'::jsonb, 'holy_avenger', true),
  ('srd_srd_luck_blade', 'srd_luck-blade', 'srd_srd_luck_blade_longsword', 'Luck Blade', null, '{"passive": [{"kind": "d20_bonus", "test": {"roll": "save"}, "add": [{"kind": "flat", "value": 1}], "when": {"attuned": true, "equipped": false}}]}'::jsonb, 'luck_blade', true),
  ('srd_srd_nine_lives_stealer', 'srd_nine-lives-stealer', 'srd_srd_nine_lives_stealer_longsword', 'Nine Lives Stealer', null, '{}'::jsonb, 'nine_lives_stealer', true),
  ('srd_srd_sword_of_life_stealing', 'srd_sword-of-life-stealing', 'srd_srd_sword_of_life_stealing_longsword', 'Sword of Life Stealing', null, '{"weapon": {"extra": [{"label": "Life stealing", "dice": "3d6", "type": "necrotic", "not_against": ["construct", "undead"], "on": "natural_20"}]}}'::jsonb, 'sword_of_life_stealing', true),
  ('srd_srd_sword_of_sharpness', 'srd_sword-of-sharpness', 'srd_srd_sword_of_sharpness_longsword', 'Sword of Sharpness', null, '{"weapon": {"extra": [{"label": "Sharpness", "dice": "4d6", "type": "slashing", "on": "natural_20"}]}}'::jsonb, 'sword_of_sharpness', true),
  ('srd_srd_sword_of_wounding', 'srd_sword-of-wounding', 'srd_srd_sword_of_wounding_longsword', 'Sword of Wounding', null, '{}'::jsonb, 'sword_of_wounding', true),
  ('srd_srd_vicious_weapon', 'srd_vicious-weapon', 'srd_srd_vicious_weapon_longsword', 'Vicious Weapon', null, '{"weapon": {"extra": [{"label": "Vicious", "dice": "2d6", "on": "natural_20"}]}}'::jsonb, 'vicious_weapon', true),
  ('srd_srd_vorpal_sword', 'srd_vorpal-sword', 'srd_srd_vorpal_sword_longsword', 'Vorpal Sword', null, '{"weapon": {"extra": [{"label": "It keeps its head", "dice": "6d8", "type": "slashing", "on": "natural_20", "choice": true}]}}'::jsonb, 'vorpal_sword', true),
  ('srd_srd_weapon_1', 'srd_weapon-1', 'srd_srd_longsword_1', 'Weapon (+1)', '{base} (+1)', '{}'::jsonb, 'weapon_1', true),
  ('srd_srd_weapon_2', 'srd_weapon-2', 'srd_srd_longsword_2', 'Weapon (+2)', '{base} (+2)', '{}'::jsonb, 'weapon_2', true),
  ('srd_srd_weapon_3', 'srd_weapon-3', 'srd_srd_longsword_3', 'Weapon (+3)', '{base} (+3)', '{}'::jsonb, 'weapon_3', true),
  ('srd_srd_2024_adamantine_armor', 'srd-2024_adamantine-armor', 'srd_srd_2024_adamantine_armor_breastplate', 'Adamantine Armor', null, '{}'::jsonb, 'adamantine_armor', true),
  ('srd_srd_2024_armor_of_resistance', 'srd-2024_armor-of-resistance', 'srd_srd_2024_armor_of_resistance_breastplate', 'Armor of Resistance', null, '{}'::jsonb, 'armor_of_resistance', true),
  ('srd_srd_2024_armor_of_vulnerability', 'srd-2024_armor-of-vulnerability', 'srd_srd_2024_armor_of_vulnerability_breastplate', 'Armor of Vulnerability', null, '{}'::jsonb, 'armor_of_vulnerability', true),
  ('srd_srd_2024_demon_armor', 'srd-2024_demon-armor', 'srd_srd_2024_demon_breastplate', 'Demon Armor', 'Demon {base}', '{}'::jsonb, 'demon_armor', true),
  ('srd_srd_2024_dwarven_plate_on_bases', 'srd-2024_dwarven-plate-on-bases', 'srd_srd_2024_dwarven_half_plate', 'Dwarven Plate', 'Dwarven {base}', '{}'::jsonb, 'dwarven_plate', true),
  ('srd_srd_2024_elven_chain', 'srd-2024_elven-chain', 'srd_srd_2024_elven_chain_mail', 'Elven Chain', 'Elven {base}', '{}'::jsonb, 'elven_chain', true),
  ('srd_srd_2024_mithral_armor', 'srd-2024_mithral-armor', 'srd_srd_2024_mithral_armor_breastplate', 'Mithral Armor', null, '{"armor": {"no_stealth_disadvantage": true, "no_strength": true}}'::jsonb, 'mithral_armor', true),
  ('srd_srd_2024_armor_1', 'srd-2024_armor-1', 'srd_srd_2024_breastplate_plus_1', 'Armor (+1)', '{base} (+1)', '{}'::jsonb, 'armor_1', true),
  ('srd_srd_2024_armor_2', 'srd-2024_armor-2', 'srd_srd_2024_breastplate_plus_2', 'Armor (+2)', '{base} (+2)', '{}'::jsonb, 'armor_2', true),
  ('srd_srd_2024_armor_3', 'srd-2024_armor-3', 'srd_srd_2024_breastplate_plus_3', 'Armor (+3)', '{base} (+3)', '{}'::jsonb, 'armor_3', true),
  ('srd_srd_2024_plate_armor_of_etherealness_on_bases', 'srd-2024_plate-armor-of-etherealness-on-bases', 'srd_srd_2024_half_plate_armor_of_etherealness', 'Plate Armor of Etherealness', '{base} of Etherealness', '{}'::jsonb, 'plate_armor_of_etherealness', true),
  ('srd_srd_2024_berserker_axe', 'srd-2024_berserker-axe', 'srd_srd_2024_berserker_battleaxe', 'Berserker Axe', 'Berserker {base}', '{"passive": [{"kind": "hp_max", "add": [{"kind": "level", "of": "character"}], "when": {"attuned": true, "equipped": false}}]}'::jsonb, 'berserker_axe', true),
  ('srd_srd_2024_dancing_sword', 'srd-2024_dancing-sword', 'srd_srd_2024_dancing_longsword', 'Dancing Sword', 'Dancing {base}', '{}'::jsonb, 'dancing_sword', true),
  ('srd_srd_2024_defender', 'srd-2024_defender', 'srd_srd_2024_defender_longsword', 'Defender', null, '{}'::jsonb, 'defender', true),
  ('srd_srd_2024_flame_tongue', 'srd-2024_flame-tongue', 'srd_srd_2024_flame_tongue_longsword', 'Flame Tongue', 'Flame Tongue {base}', '{"weapon": {"extra": [{"label": "Flames", "dice": "2d6", "type": "fire", "choice": true}]}}'::jsonb, 'flame_tongue', true),
  ('srd_srd_2024_frost_brand', 'srd-2024_frost-brand', 'srd_srd_2024_frost_brand_longsword', 'Frost Brand', null, '{"weapon": {"extra": [{"label": "Frost", "dice": "1d6", "type": "cold"}]}, "passive": [{"kind": "defense", "level": "resistance", "damage_types": ["fire"], "when": {"attuned": true}}]}'::jsonb, 'frost_brand', true),
  ('srd_srd_2024_giant_slayer', 'srd-2024_giant-slayer', 'srd_srd_2024_giant_slayer_longsword', 'Giant Slayer', null, '{"weapon": {"extra": [{"label": "Giant''s bane", "dice": "2d6", "against": ["giant"]}]}}'::jsonb, 'giant_slayer', true),
  ('srd_srd_2024_hammer_of_thunderbolts', 'srd-2024_hammer-of-thunderbolts', 'srd_srd_2024_hammer_of_thunderbolts_maul', 'Hammer of Thunderbolts', null, '{}'::jsonb, 'hammer_of_thunderbolts', true),
  ('srd_srd_2024_holy_avenger', 'srd-2024_holy-avenger', 'srd_srd_2024_holy_avenger_longsword', 'Holy Avenger', null, '{"weapon": {"extra": [{"label": "Holy", "dice": "2d10", "type": "radiant", "against": ["fiend", "undead"]}]}, "passive": [{"kind": "d20_mode", "mode": "advantage", "test": {"roll": "save", "against": ["magic"]}, "when": {"attuned": true}}]}'::jsonb, 'holy_avenger', true),
  ('srd_srd_2024_luck_blade', 'srd-2024_luck-blade', 'srd_srd_2024_luck_blade_longsword', 'Luck Blade', null, '{"passive": [{"kind": "d20_bonus", "test": {"roll": "save"}, "add": [{"kind": "flat", "value": 1}], "when": {"attuned": true, "equipped": false}}]}'::jsonb, 'luck_blade', true),
  ('srd_srd_2024_nine_lives_stealer', 'srd-2024_nine-lives-stealer', 'srd_srd_2024_nine_lives_stealer_longsword', 'Nine Lives Stealer', null, '{}'::jsonb, 'nine_lives_stealer', true),
  ('srd_srd_2024_oathbow', 'srd-2024_oathbow', 'srd_srd_2024_oathbow_longbow', 'Oathbow', null, '{"weapon": {"extra": [{"label": "Sworn enemy", "dice": "3d6", "type": "piercing", "choice": true}]}}'::jsonb, 'oathbow', true),
  ('srd_srd_2024_vicious_weapon', 'srd-2024_vicious-weapon', 'srd_srd_2024_vicious_longsword', 'Vicious Weapon', 'Vicious {base}', '{"weapon": {"extra": [{"label": "Vicious", "dice": "2d6"}]}}'::jsonb, 'vicious_weapon', true),
  ('srd_srd_2024_vorpal_sword', 'srd-2024_vorpal-sword', 'srd_srd_2024_vorpal_longsword', 'Vorpal Sword', 'Vorpal {base}', '{"weapon": {"extra": [{"label": "It keeps its head", "dice": "30", "type": "slashing", "on": "natural_20", "choice": true}]}}'::jsonb, 'vorpal_sword', true),
  ('srd_srd_2024_weapon_of_warning', 'srd-2024_weapon-of-warning', 'srd_srd_2024_weapon_of_warning_longsword', 'Weapon of Warning', null, '{"passive": [{"kind": "d20_mode", "mode": "advantage", "test": {"roll": "initiative"}, "when": {"attuned": true, "equipped": false}}]}'::jsonb, 'weapon_of_warning', true),
  ('srd_srd_2024_weapon_1', 'srd-2024_weapon-1', 'srd_srd_2024_longsword_plus_1', 'Weapon (+1)', '{base} (+1)', '{}'::jsonb, 'weapon_1', true),
  ('srd_srd_2024_weapon_2', 'srd-2024_weapon-2', 'srd_srd_2024_longsword_plus_2', 'Weapon (+2)', '{base} (+2)', '{}'::jsonb, 'weapon_2', true),
  ('srd_srd_2024_weapon_3', 'srd-2024_weapon-3', 'srd_srd_2024_longsword_plus_3', 'Weapon (+3)', '{base} (+3)', '{}'::jsonb, 'weapon_3', true),
  ('srd_srd_2024_sword_of_life_stealing', 'srd-2024_sword-of-life-stealing', 'srd_srd_2024_longsword_of_life_stealing', 'Sword of Life Stealing', '{base} of Life Stealing', '{"weapon": {"extra": [{"label": "Life stealing", "dice": "15", "type": "necrotic", "not_against": ["construct", "undead"], "on": "natural_20"}]}}'::jsonb, 'sword_of_life_stealing', true),
  ('srd_srd_2024_sword_of_sharpness', 'srd-2024_sword-of-sharpness', 'srd_srd_2024_longsword_of_sharpness', 'Sword of Sharpness', '{base} of Sharpness', '{"weapon": {"extra": [{"label": "Sharpness", "dice": "14", "type": "slashing", "on": "natural_20"}]}}'::jsonb, 'sword_of_sharpness', true),
  ('srd_srd_2024_sword_of_wounding', 'srd-2024_sword-of-wounding', 'srd_srd_2024_longsword_of_wounding', 'Sword of Wounding', '{base} of Wounding', '{"weapon": {"extra": [{"label": "Wounding", "dice": "2d6", "type": "necrotic"}]}}'::jsonb, 'sword_of_wounding', true),
  ('srd_vom_agile_armor', 'vom_agile_armor', 'srd_vom_agile_breastplate', 'Agile Armor', 'Agile {base}', '{"armor": {"dex": 1}}'::jsonb, 'agile_armor', true),
  ('srd_vom_bloodprice_armor', 'vom_bloodprice_armor', 'srd_vom_bloodprice_breastplate', 'Bloodprice Armor', 'Bloodprice {base}', '{}'::jsonb, 'bloodprice_armor', true),
  ('srd_vom_chillblain_armor', 'vom_chillblain_armor', 'srd_vom_chillblain_breastplate', 'Chillblain Armor', 'Chillblain {base}', '{"passive": [{"kind": "defense", "level": "resistance", "damage_types": ["cold"]}]}'::jsonb, 'chillblain_armor', true),
  ('srd_vom_crocodile_armor', 'vom_crocodile_armor', 'srd_vom_crocodile_hide_armor', 'Crocodile Armor', 'Crocodile {base} Armor', '{"passive": [{"kind": "speed", "mode": "swim", "op": "as_walk", "value": []}]}'::jsonb, 'crocodile_armor', true),
  ('srd_vom_encouraging_armor', 'vom_encouraging_armor', 'srd_vom_encouraging_breastplate', 'Encouraging Armor', 'Encouraging {base}', '{}'::jsonb, 'encouraging_armor', true),
  ('srd_vom_ghost_barding', 'vom_ghost-barding', 'srd_vom_ghost_barding_breastplate', 'Ghost Barding', 'Ghost Barding {base}', '{}'::jsonb, 'ghost_barding', false),
  ('srd_vom_grave_ward_armor', 'vom_grave_ward_armor', 'srd_vom_grave_ward_breastplate', 'Grave Ward Armor', 'Grave Ward {base}', '{}'::jsonb, 'grave_ward_armor', true),
  ('srd_vom_mirrored_armor', 'vom_mirrored_armor', 'srd_vom_mirrored_breastplate', 'Mirrored Armor', 'Mirrored {base}', '{}'::jsonb, 'mirrored_armor', true),
  ('srd_vom_molten_hellfire_armor', 'vom_molten_hellfire_armor', 'srd_vom_molten_hellfire_breastplate', 'Molten Hellfire Armor', 'Molten Hellfire {base}', '{}'::jsonb, 'molten_hellfire_armor', true),
  ('srd_vom_muffled_armor', 'vom_muffled_armor', 'srd_vom_muffled_half_plate', 'Muffled Armor', 'Muffled {base}', '{"armor": {"no_stealth_disadvantage": true}}'::jsonb, 'muffled_armor', true),
  ('srd_vom_swarmfoe_suit', 'vom_swarmfoe_suit', 'srd_vom_swarmfoe_hide', 'Swarmfoe Suit', 'Swarmfoe {base}', '{}'::jsonb, 'swarmfoe_suit', true),
  ('srd_vom_troll_skin_armor', 'vom_troll_skin_armor', 'srd_vom_troll_skin_hide', 'Troll Skin Armor', 'Troll Skin {base}', '{}'::jsonb, 'troll_skin_armor', true),
  ('srd_vom_white_ape_armor', 'vom_white-ape-armor', 'srd_vom_white_ape_hide', 'White Ape Armor', 'White Ape {base}', '{}'::jsonb, 'white_ape_armor', true),
  ('srd_vom_armor_of_the_leaf', 'vom_armor_of_the_leaf', 'srd_vom_studded_leather_armor_of_the_leaf', 'Armor of the Leaf', '{base} Armor of the Leaf', '{}'::jsonb, 'armor_of_the_leaf', true),
  ('srd_vom_armor_of_warding_1', 'vom_armor-of-warding-1', 'srd_vom_breastplate_of_warding_1', 'Armor of Warding (+1)', 'Armor of Warding (+1, {base})', '{}'::jsonb, 'armor_of_warding_1', true),
  ('srd_vom_armor_of_warding_2', 'vom_armor-of-warding-2', 'srd_vom_breastplate_of_warding_2', 'Armor of Warding (+2)', 'Armor of Warding (+2, {base})', '{}'::jsonb, 'armor_of_warding_2', true),
  ('srd_vom_armor_of_warding_3', 'vom_armor-of-warding-3', 'srd_vom_breastplate_of_warding_3', 'Armor of Warding (+3)', 'Armor of Warding (+3, {base})', '{}'::jsonb, 'armor_of_warding_3', true),
  ('srd_vom_blackguard_s_blade', 'vom_blackguard_s_blade', 'srd_vom_blackguards_dagger', 'Blackguard''s Blade', 'Blackguard''s {base}', '{}'::jsonb, 'blackguards_blade', true),
  ('srd_vom_bloodfuel_weapon', 'vom_bloodfuel_weapon', 'srd_vom_bloodfuel_longsword', 'Bloodfuel Weapon', 'Bloodfuel {base}', '{}'::jsonb, 'bloodfuel_weapon', true),
  ('srd_vom_bloodthirsty_weapon', 'vom_bloodthirsty_weapon', 'srd_vom_bloodthirsty_longsword', 'Bloodthirsty Weapon', 'Bloodthirsty {base}', '{}'::jsonb, 'bloodthirsty_weapon', true),
  ('srd_vom_buzzing_blade', 'vom_buzzing_blade', 'srd_vom_buzzing_longsword', 'Buzzing Blade', 'Buzzing {base}', '{"weapon": {"extra": [{"label": "Buzzing", "dice": "2d6", "type": "thunder", "choice": true}]}}'::jsonb, 'buzzing_blade', true),
  ('srd_vom_chainbreaker_blade', 'vom_chainbreaker_blade', 'srd_vom_chainbreaker_longsword', 'Chainbreaker Blade', 'Chainbreaker {base}', '{}'::jsonb, 'chainbreaker_blade', true),
  ('srd_vom_dawn_shard', 'vom_dawn-shard', 'srd_vom_dawn_shard_longsword', 'Dawn Shard', 'Dawn Shard {base}', '{"weapon": {"extra": [{"label": "Dawn", "dice": "1d6", "type": "radiant"}, {"label": "Dawn, against the undead", "dice": "1d6", "type": "radiant", "against": ["undead"]}]}}'::jsonb, 'dawn_shard', true),
  ('srd_vom_forgefire_hammer', 'vom_forgefire_hammer', 'srd_vom_forgefire_maul', 'Forgefire Hammer', 'Forgefire {base}', '{"weapon": {"extra": [{"label": "Red-hot", "dice": "1d6", "type": "fire", "choice": true}]}}'::jsonb, 'forgefire_hammer', true),
  ('srd_vom_glazed_blade', 'vom_glazed_blade', 'srd_vom_glazed_longsword', 'Glazed Blade', 'Glazed {base}', '{}'::jsonb, 'glazed_blade', true),
  ('srd_vom_iceblink_sword', 'vom_iceblink-sword', 'srd_vom_iceblink_longsword', 'Iceblink Sword', 'Iceblink {base}', '{"weapon": {"extra": [{"label": "Chill", "dice": "1d6", "type": "cold"}]}}'::jsonb, 'iceblink_sword', true),
  ('srd_vom_impaling_weapon', 'vom_impaling_weapon', 'srd_vom_impaling_lance', 'Impaling Weapon', 'Impaling {base}', '{}'::jsonb, 'impaling_weapon', true),
  ('srd_vom_labyrs_of_the_raging_bull', 'vom_labyrs_of_the_raging_bull', 'srd_vom_labrys_of_the_raging_bull_battleaxe', 'Labrys of the Raging Bull', null, '{}'::jsonb, 'labrys_of_the_raging_bull', true),
  ('srd_vom_leaf_bladed_sword', 'vom_leaf_bladed_sword', 'srd_vom_leaf_bladed_longsword', 'Leaf-Bladed Sword', 'Leaf-Bladed {base}', '{"weapon": {"extra": [{"label": "Leaf''s bane", "dice": "1d8", "against": ["aberration", "undead"]}]}}'::jsonb, 'leaf_bladed_sword', true),
  ('srd_vom_moonsteel_weapon', 'vom_moonsteel_weapon', 'srd_vom_moonsteel_dagger', 'Moonsteel Weapon', 'Moonsteel {base}', '{"weapon": {"extra": [{"label": "Moonlight", "dice": "1d6", "type": "radiant"}]}}'::jsonb, 'moonsteel_weapon', true),
  ('srd_vom_mordant_blade', 'vom_mordant_blade', 'srd_vom_mordant_longsword', 'Mordant Blade', 'Mordant {base}', '{"weapon": {"extra": [{"label": "Weeping acid", "dice": "2d6", "type": "acid", "choice": true}]}}'::jsonb, 'mordant_blade', true),
  ('srd_vom_mountaineer_s_crossbow', 'vom_mountaineer_s_crossbow', 'srd_vom_mountaineers_hand_crossbow', 'Mountaineer''s Crossbow', 'Mountaineer''s {base}', '{}'::jsonb, 'mountaineers_crossbow', true),
  ('srd_vom_slimeblade', 'vom_slimeblade', 'srd_vom_slimeblade_longsword', 'Slimeblade', 'Slimeblade {base}', '{}'::jsonb, 'slimeblade', true),
  ('srd_vom_standard_of_divinity', 'vom_standard-of-divinity', 'srd_vom_standard_of_divinity_glaive', 'Standard of Divinity', null, '{}'::jsonb, 'standard_of_divinity', true),
  ('srd_vom_bow_of_accuracy', 'vom_bow_of_accuracy', 'srd_vom_longbow_of_accuracy', 'Bow of Accuracy', '{base} of Accuracy', '{}'::jsonb, 'bow_of_accuracy', true),
  ('srd_vom_sword_of_fallen_saints', 'vom_sword_of_fallen_saints', 'srd_vom_longsword_of_fallen_saints', 'Sword of Fallen Saints', '{base} of Fallen Saints', '{}'::jsonb, 'sword_of_fallen_saints', true),
  ('srd_vom_sword_of_volsung', 'vom_sword_of_volsung', 'srd_vom_longsword_of_volsung', 'Sword of Volsung', '{base} of Volsung', '{"weapon": {"extra": [{"label": "Dragon''s bane", "dice": "1d6", "type": "slashing", "against": ["dragon"]}]}, "passive": [{"kind": "condition_immunity", "conditions": ["Frightened"], "when": {"attuned": true}}]}'::jsonb, 'sword_of_volsung', true);

-- An entry, then its members as "<old row> <base>"; "-" marks a row that had no base of its own and only moves.
create temporary table fold_map on commit drop as
select entry, split_part(line, ' ', 1) as old, split_part(line, ' ', 2) as base, split_part(line, ' ', 3) <> '-' as listed
  from (
    select max(raw) filter (where raw !~ '^ ') over (partition by grp) as entry, btrim(raw) as line, raw ~ '^ ' as member
      from (select raw, count(*) filter (where raw !~ '^ ') over (order by n) as grp
              from regexp_split_to_table($map$srd_srd_adamantine_armor
  srd_srd_adamantine_armor_breastplate srd_srd_breastplate
  srd_srd_adamantine_armor_chain_mail srd_srd_chain_mail
  srd_srd_adamantine_armor_chain_shirt srd_srd_chain_shirt
  srd_srd_adamantine_armor_half_plate srd_srd_half_plate
  srd_srd_adamantine_armor_plate srd_srd_plate
  srd_srd_adamantine_armor_ring_mail srd_srd_ring_mail
  srd_srd_adamantine_armor_scale_mail srd_srd_scale_mail
  srd_srd_adamantine_armor_splint srd_srd_splint
srd_srd_armor_of_resistance
  srd_srd_armor_of_resistance_breastplate srd_srd_breastplate
  srd_srd_armor_of_resistance_chain_mail srd_srd_chain_mail
  srd_srd_armor_of_resistance_chain_shirt srd_srd_chain_shirt
  srd_srd_armor_of_resistance_half_plate srd_srd_half_plate
  srd_srd_armor_of_resistance_hide srd_srd_hide
  srd_srd_armor_of_resistance_leather srd_srd_leather
  srd_srd_armor_of_resistance_padded srd_srd_padded
  srd_srd_armor_of_resistance_plate srd_srd_plate
  srd_srd_armor_of_resistance_ring_mail srd_srd_ring_mail
  srd_srd_armor_of_resistance_scale_mail srd_srd_scale_mail
  srd_srd_armor_of_resistance_splint srd_srd_splint
  srd_srd_armor_of_resistance_studded_leather srd_srd_studded_leather
srd_srd_mithral_armor
  srd_srd_mithral_armor_breastplate srd_srd_breastplate
  srd_srd_mithral_armor_chain_mail srd_srd_chain_mail
  srd_srd_mithral_armor_chain_shirt srd_srd_chain_shirt
  srd_srd_mithral_armor_half_plate srd_srd_half_plate
  srd_srd_mithral_armor_plate srd_srd_plate
  srd_srd_mithral_armor_ring_mail srd_srd_ring_mail
  srd_srd_mithral_armor_scale_mail srd_srd_scale_mail
  srd_srd_mithral_armor_splint srd_srd_splint
srd_srd_dancing_sword
  srd_srd_dancing_sword_greatsword srd_srd_greatsword
  srd_srd_dancing_sword_longsword srd_srd_longsword
  srd_srd_dancing_sword_rapier srd_srd_rapier
  srd_srd_dancing_sword_shortsword srd_srd_shortsword
srd_srd_defender
  srd_srd_defender_greatsword srd_srd_greatsword
  srd_srd_defender_longsword srd_srd_longsword
  srd_srd_defender_rapier srd_srd_rapier
  srd_srd_defender_shortsword srd_srd_shortsword
srd_srd_dragon_slayer
  srd_srd_dragon_slayer_greatsword srd_srd_greatsword
  srd_srd_dragon_slayer_longsword srd_srd_longsword
  srd_srd_dragon_slayer_rapier srd_srd_rapier
  srd_srd_dragon_slayer_shortsword srd_srd_shortsword
srd_srd_flame_tongue
  srd_srd_flame_tongue_greatsword srd_srd_greatsword
  srd_srd_flame_tongue_longsword srd_srd_longsword
  srd_srd_flame_tongue_rapier srd_srd_rapier
  srd_srd_flame_tongue_shortsword srd_srd_shortsword
srd_srd_frost_brand
  srd_srd_frost_brand_greatsword srd_srd_greatsword
  srd_srd_frost_brand_longsword srd_srd_longsword
  srd_srd_frost_brand_rapier srd_srd_rapier
  srd_srd_frost_brand_shortsword srd_srd_shortsword
srd_srd_giant_slayer
  srd_srd_giant_slayer_battleaxe srd_srd_battleaxe
  srd_srd_giant_slayer_greataxe srd_srd_greataxe
  srd_srd_giant_slayer_greatsword srd_srd_greatsword
  srd_srd_giant_slayer_handaxe srd_srd_handaxe
  srd_srd_giant_slayer_longsword srd_srd_longsword
  srd_srd_giant_slayer_rapier srd_srd_rapier
  srd_srd_giant_slayer_shortsword srd_srd_shortsword
srd_srd_holy_avenger
  srd_srd_holy_avenger_greatsword srd_srd_greatsword
  srd_srd_holy_avenger_longsword srd_srd_longsword
  srd_srd_holy_avenger_rapier srd_srd_rapier
  srd_srd_holy_avenger_shortsword srd_srd_shortsword
srd_srd_luck_blade
  srd_srd_luck_blade_greatsword srd_srd_greatsword
  srd_srd_luck_blade_longsword srd_srd_longsword
  srd_srd_luck_blade_rapier srd_srd_rapier
  srd_srd_luck_blade_shortsword srd_srd_shortsword
srd_srd_nine_lives_stealer
  srd_srd_nine_lives_stealer_greatsword srd_srd_greatsword
  srd_srd_nine_lives_stealer_longsword srd_srd_longsword
  srd_srd_nine_lives_stealer_rapier srd_srd_rapier
  srd_srd_nine_lives_stealer_shortsword srd_srd_shortsword
srd_srd_sword_of_life_stealing
  srd_srd_sword_of_life_stealing_greatsword srd_srd_greatsword
  srd_srd_sword_of_life_stealing_longsword srd_srd_longsword
  srd_srd_sword_of_life_stealing_rapier srd_srd_rapier
  srd_srd_sword_of_life_stealing_shortsword srd_srd_shortsword
srd_srd_sword_of_sharpness
  srd_srd_sword_of_sharpness_greatsword srd_srd_greatsword
  srd_srd_sword_of_sharpness_longsword srd_srd_longsword
  srd_srd_sword_of_sharpness_scimitar srd_srd_scimitar
  srd_srd_sword_of_sharpness_shortsword srd_srd_shortsword
srd_srd_sword_of_wounding
  srd_srd_sword_of_wounding_greatsword srd_srd_greatsword
  srd_srd_sword_of_wounding_longsword srd_srd_longsword
  srd_srd_sword_of_wounding_rapier srd_srd_rapier
  srd_srd_sword_of_wounding_shortsword srd_srd_shortsword
srd_srd_vicious_weapon
  srd_srd_vicious_weapon_battleaxe srd_srd_battleaxe
  srd_srd_vicious_weapon_blowgun srd_srd_blowgun
  srd_srd_vicious_weapon_club srd_srd_club
  srd_srd_vicious_weapon_crossbow_hand srd_srd_crossbow_hand
  srd_srd_vicious_weapon_crossbow_heavy srd_srd_crossbow_heavy
  srd_srd_vicious_weapon_crossbow_light srd_srd_crossbow_light
  srd_srd_vicious_weapon_dagger srd_srd_dagger
  srd_srd_vicious_weapon_dart srd_srd_dart
  srd_srd_vicious_weapon_flail srd_srd_flail
  srd_srd_vicious_weapon_glaive srd_srd_glaive
  srd_srd_vicious_weapon_greataxe srd_srd_greataxe
  srd_srd_vicious_weapon_greatclub srd_srd_greatclub
  srd_srd_vicious_weapon_greatsword srd_srd_greatsword
  srd_srd_vicious_weapon_halberd srd_srd_halberd
  srd_srd_vicious_weapon_handaxe srd_srd_handaxe
  srd_srd_vicious_weapon_javelin srd_srd_javelin
  srd_srd_vicious_weapon_lance srd_srd_lance
  srd_srd_vicious_weapon_light_hammer srd_srd_light_hammer
  srd_srd_vicious_weapon_longbow srd_srd_longbow
  srd_srd_vicious_weapon_longsword srd_srd_longsword
  srd_srd_vicious_weapon_mace srd_srd_mace
  srd_srd_vicious_weapon_maul srd_srd_maul
  srd_srd_vicious_weapon_morningstar srd_srd_morningstar
  srd_srd_vicious_weapon_net srd_srd_net
  srd_srd_vicious_weapon_pike srd_srd_pike
  srd_srd_vicious_weapon_quarterstaff srd_srd_quarterstaff
  srd_srd_vicious_weapon_rapier srd_srd_rapier
  srd_srd_vicious_weapon_scimitar srd_srd_scimitar
  srd_srd_vicious_weapon_shortbow srd_srd_shortbow
  srd_srd_vicious_weapon_shortsword srd_srd_shortsword
  srd_srd_vicious_weapon_sickle srd_srd_sickle
  srd_srd_vicious_weapon_sling srd_srd_sling
  srd_srd_vicious_weapon_spear srd_srd_spear
  srd_srd_vicious_weapon_trident srd_srd_trident
  srd_srd_vicious_weapon_war_pick srd_srd_war_pick
  srd_srd_vicious_weapon_warhammer srd_srd_warhammer
  srd_srd_vicious_weapon_whip srd_srd_whip
srd_srd_vorpal_sword
  srd_srd_vorpal_sword_greatsword srd_srd_greatsword
  srd_srd_vorpal_sword_longsword srd_srd_longsword
  srd_srd_vorpal_sword_scimitar srd_srd_scimitar
  srd_srd_vorpal_sword_shortsword srd_srd_shortsword
srd_srd_weapon_1
  srd_srd_battleaxe_1 srd_srd_battleaxe
  srd_srd_blowgun_1 srd_srd_blowgun
  srd_srd_club_1 srd_srd_club
  srd_srd_crossbow_hand_1 srd_srd_crossbow_hand
  srd_srd_crossbow_heavy_1 srd_srd_crossbow_heavy
  srd_srd_crossbow_light_1 srd_srd_crossbow_light
  srd_srd_dagger_1 srd_srd_dagger
  srd_srd_dart_1 srd_srd_dart
  srd_srd_flail_1 srd_srd_flail
  srd_srd_glaive_1 srd_srd_glaive
  srd_srd_greataxe_1 srd_srd_greataxe
  srd_srd_greatclub_1 srd_srd_greatclub
  srd_srd_greatsword_1 srd_srd_greatsword
  srd_srd_halberd_1 srd_srd_halberd
  srd_srd_handaxe_1 srd_srd_handaxe
  srd_srd_javelin_1 srd_srd_javelin
  srd_srd_lance_1 srd_srd_lance
  srd_srd_light_hammer_1 srd_srd_light_hammer
  srd_srd_longbow_1 srd_srd_longbow
  srd_srd_longsword_1 srd_srd_longsword
  srd_srd_mace_1 srd_srd_mace
  srd_srd_maul_1 srd_srd_maul
  srd_srd_morningstar_1 srd_srd_morningstar
  srd_srd_net_1 srd_srd_net
  srd_srd_pike_1 srd_srd_pike
  srd_srd_quarterstaff_1 srd_srd_quarterstaff
  srd_srd_rapier_1 srd_srd_rapier
  srd_srd_scimitar_1 srd_srd_scimitar
  srd_srd_shortbow_1 srd_srd_shortbow
  srd_srd_shortsword_1 srd_srd_shortsword
  srd_srd_sickle_1 srd_srd_sickle
  srd_srd_sling_1 srd_srd_sling
  srd_srd_spear_1 srd_srd_spear
  srd_srd_trident_1 srd_srd_trident
  srd_srd_war_pick_1 srd_srd_war_pick
  srd_srd_warhammer_1 srd_srd_warhammer
  srd_srd_whip_1 srd_srd_whip
srd_srd_weapon_2
  srd_srd_battleaxe_2 srd_srd_battleaxe
  srd_srd_blowgun_2 srd_srd_blowgun
  srd_srd_club_2 srd_srd_club
  srd_srd_crossbow_hand_2 srd_srd_crossbow_hand
  srd_srd_crossbow_heavy_2 srd_srd_crossbow_heavy
  srd_srd_crossbow_light_2 srd_srd_crossbow_light
  srd_srd_dagger_2 srd_srd_dagger
  srd_srd_dart_2 srd_srd_dart
  srd_srd_flail_2 srd_srd_flail
  srd_srd_glaive_2 srd_srd_glaive
  srd_srd_greataxe_2 srd_srd_greataxe
  srd_srd_greatclub_2 srd_srd_greatclub
  srd_srd_greatsword_2 srd_srd_greatsword
  srd_srd_halberd_2 srd_srd_halberd
  srd_srd_handaxe_2 srd_srd_handaxe
  srd_srd_javelin_2 srd_srd_javelin
  srd_srd_lance_2 srd_srd_lance
  srd_srd_light_hammer_2 srd_srd_light_hammer
  srd_srd_longbow_2 srd_srd_longbow
  srd_srd_longsword_2 srd_srd_longsword
  srd_srd_mace_2 srd_srd_mace
  srd_srd_maul_2 srd_srd_maul
  srd_srd_morningstar_2 srd_srd_morningstar
  srd_srd_net_2 srd_srd_net
  srd_srd_pike_2 srd_srd_pike
  srd_srd_quarterstaff_2 srd_srd_quarterstaff
  srd_srd_rapier_2 srd_srd_rapier
  srd_srd_scimitar_2 srd_srd_scimitar
  srd_srd_shortbow_2 srd_srd_shortbow
  srd_srd_shortsword_2 srd_srd_shortsword
  srd_srd_sickle_2 srd_srd_sickle
  srd_srd_sling_2 srd_srd_sling
  srd_srd_spear_2 srd_srd_spear
  srd_srd_trident_2 srd_srd_trident
  srd_srd_war_pick_2 srd_srd_war_pick
  srd_srd_warhammer_2 srd_srd_warhammer
  srd_srd_whip_2 srd_srd_whip
srd_srd_weapon_3
  srd_srd_battleaxe_3 srd_srd_battleaxe
  srd_srd_blowgun_3 srd_srd_blowgun
  srd_srd_club_3 srd_srd_club
  srd_srd_crossbow_hand_3 srd_srd_crossbow_hand
  srd_srd_crossbow_heavy_3 srd_srd_crossbow_heavy
  srd_srd_crossbow_light_3 srd_srd_crossbow_light
  srd_srd_dagger_3 srd_srd_dagger
  srd_srd_dart_3 srd_srd_dart
  srd_srd_flail_3 srd_srd_flail
  srd_srd_glaive_3 srd_srd_glaive
  srd_srd_greataxe_3 srd_srd_greataxe
  srd_srd_greatclub_3 srd_srd_greatclub
  srd_srd_greatsword_3 srd_srd_greatsword
  srd_srd_halberd_3 srd_srd_halberd
  srd_srd_handaxe_3 srd_srd_handaxe
  srd_srd_javelin_3 srd_srd_javelin
  srd_srd_lance_3 srd_srd_lance
  srd_srd_light_hammer_3 srd_srd_light_hammer
  srd_srd_longbow_3 srd_srd_longbow
  srd_srd_longsword_3 srd_srd_longsword
  srd_srd_mace_3 srd_srd_mace
  srd_srd_maul_3 srd_srd_maul
  srd_srd_morningstar_3 srd_srd_morningstar
  srd_srd_net_3 srd_srd_net
  srd_srd_pike_3 srd_srd_pike
  srd_srd_quarterstaff_3 srd_srd_quarterstaff
  srd_srd_rapier_3 srd_srd_rapier
  srd_srd_scimitar_3 srd_srd_scimitar
  srd_srd_shortbow_3 srd_srd_shortbow
  srd_srd_shortsword_3 srd_srd_shortsword
  srd_srd_sickle_3 srd_srd_sickle
  srd_srd_sling_3 srd_srd_sling
  srd_srd_spear_3 srd_srd_spear
  srd_srd_trident_3 srd_srd_trident
  srd_srd_war_pick_3 srd_srd_war_pick
  srd_srd_warhammer_3 srd_srd_warhammer
  srd_srd_whip_3 srd_srd_whip
srd_srd_2024_adamantine_armor
  srd_srd_2024_adamantine_armor_breastplate srd_srd_2024_breastplate
  srd_srd_2024_adamantine_armor_chain_mail srd_srd_2024_chain_mail
  srd_srd_2024_adamantine_armor_chain_shirt srd_srd_2024_chain_shirt
  srd_srd_2024_adamantine_armor_half_plate_armor srd_srd_2024_half_plate_armor
  srd_srd_2024_adamantine_armor_plate srd_srd_2024_plate_armor
  srd_srd_2024_adamantine_armor_ring_mail srd_srd_2024_ring_mail
  srd_srd_2024_adamantine_armor_scale_mail srd_srd_2024_scale_mail
  srd_srd_2024_adamantine_armor_splint srd_srd_2024_splint_armor
srd_srd_2024_armor_of_resistance
  srd_srd_2024_armor_of_resistance_breastplate srd_srd_2024_breastplate
  srd_srd_2024_armor_of_resistance_chain_mail srd_srd_2024_chain_mail
  srd_srd_2024_armor_of_resistance_chain_shirt srd_srd_2024_chain_shirt
  srd_srd_2024_armor_of_resistance_half_plate srd_srd_2024_half_plate_armor
  srd_srd_2024_armor_of_resistance_hide_armor srd_srd_2024_hide_armor
  srd_srd_2024_armor_of_resistance_leather srd_srd_2024_leather_armor
  srd_srd_2024_armor_of_resistance_padded srd_srd_2024_padded_armor
  srd_srd_2024_armor_of_resistance_plate srd_srd_2024_plate_armor
  srd_srd_2024_armor_of_resistance_ring_mail srd_srd_2024_ring_mail
  srd_srd_2024_armor_of_resistance_scale_mail srd_srd_2024_scale_mail
  srd_srd_2024_armor_of_resistance_splint srd_srd_2024_splint_armor
  srd_srd_2024_armor_of_resistance_studded_leather srd_srd_2024_studded_leather_armor
srd_srd_2024_armor_of_vulnerability
  srd_srd_2024_armor_of_vulnerability_breastplate srd_srd_2024_breastplate
  srd_srd_2024_armor_of_vulnerability_chain_mail srd_srd_2024_chain_mail
  srd_srd_2024_armor_of_vulnerability_chain_shirt srd_srd_2024_chain_shirt
  srd_srd_2024_armor_of_vulnerability_half_plate_armor srd_srd_2024_half_plate_armor
  srd_srd_2024_armor_of_vulnerability_hide_armor srd_srd_2024_hide_armor
  srd_srd_2024_armor_of_vulnerability_leather_armor srd_srd_2024_leather_armor
  srd_srd_2024_armor_of_vulnerability_padded_armor srd_srd_2024_padded_armor
  srd_srd_2024_armor_of_vulnerability_plate_armor srd_srd_2024_plate_armor
  srd_srd_2024_armor_of_vulnerability_ring_mail srd_srd_2024_ring_mail
  srd_srd_2024_armor_of_vulnerability_scale_mail srd_srd_2024_scale_mail
  srd_srd_2024_armor_of_vulnerability_splint_armor srd_srd_2024_splint_armor
  srd_srd_2024_armor_of_vulnerability_studded_leather_armor srd_srd_2024_studded_leather_armor
srd_srd_2024_demon_armor
  srd_srd_2024_demon_breastplate srd_srd_2024_breastplate
  srd_srd_2024_demon_chain_mail srd_srd_2024_chain_mail
  srd_srd_2024_demon_chain_shirt srd_srd_2024_chain_shirt
  srd_srd_2024_demon_half_plate_armor srd_srd_2024_half_plate_armor
  srd_srd_2024_demon_hide_armor srd_srd_2024_hide_armor
  srd_srd_2024_demon_leather_armor srd_srd_2024_leather_armor
  srd_srd_2024_demon_padded_armor srd_srd_2024_padded_armor
  srd_srd_2024_demon_plate_armor srd_srd_2024_plate_armor
  srd_srd_2024_demon_ring_mail srd_srd_2024_ring_mail
  srd_srd_2024_demon_scale_mail srd_srd_2024_scale_mail
  srd_srd_2024_demon_splint_armor srd_srd_2024_splint_armor
  srd_srd_2024_demon_studded_leather_armor srd_srd_2024_studded_leather_armor
srd_srd_2024_dwarven_plate_on_bases
  srd_srd_2024_dwarven_half_plate srd_srd_2024_half_plate_armor
  srd_srd_2024_dwarven_plate srd_srd_2024_plate_armor
srd_srd_2024_elven_chain
  srd_srd_2024_elven_chain_mail srd_srd_2024_chain_mail
  srd_srd_2024_elven_chain_shirt srd_srd_2024_chain_shirt
srd_srd_2024_mithral_armor
  srd_srd_2024_mithral_armor_breastplate srd_srd_2024_breastplate
  srd_srd_2024_mithral_armor_chain_mail srd_srd_2024_chain_mail
  srd_srd_2024_mithral_armor_chain_shirt srd_srd_2024_chain_shirt
  srd_srd_2024_mithral_armor_half_plate srd_srd_2024_half_plate_armor
  srd_srd_2024_mithral_armor_plate srd_srd_2024_plate_armor
  srd_srd_2024_mithral_armor_ring_mail srd_srd_2024_ring_mail
  srd_srd_2024_mithral_armor_scale_mail srd_srd_2024_scale_mail
  srd_srd_2024_mithral_armor_splint srd_srd_2024_splint_armor
srd_srd_2024_armor_1
  srd_srd_2024_breastplate_plus_1 srd_srd_2024_breastplate
  srd_srd_2024_chain_mail_plus_1 srd_srd_2024_chain_mail
  srd_srd_2024_chain_shirt_plus_1 srd_srd_2024_chain_shirt
  srd_srd_2024_half_plate_armor_plus_1 srd_srd_2024_half_plate_armor
  srd_srd_2024_hide_armor_plus_1 srd_srd_2024_hide_armor
  srd_srd_2024_leather_armor_plus_1 srd_srd_2024_leather_armor
  srd_srd_2024_padded_armor_plus_1 srd_srd_2024_padded_armor
  srd_srd_2024_plate_armor_plus_1 srd_srd_2024_plate_armor
  srd_srd_2024_ring_mail_plus_1 srd_srd_2024_ring_mail
  srd_srd_2024_scale_mail_plus_1 srd_srd_2024_scale_mail
  srd_srd_2024_splint_armor_plus_1 srd_srd_2024_splint_armor
  srd_srd_2024_studded_leather_armor_plus_1 srd_srd_2024_studded_leather_armor
srd_srd_2024_armor_2
  srd_srd_2024_breastplate_plus_2 srd_srd_2024_breastplate
  srd_srd_2024_chain_mail_plus_2 srd_srd_2024_chain_mail
  srd_srd_2024_chain_shirt_plus_2 srd_srd_2024_chain_shirt
  srd_srd_2024_half_plate_armor_plus_2 srd_srd_2024_half_plate_armor
  srd_srd_2024_hide_armor_plus_2 srd_srd_2024_hide_armor
  srd_srd_2024_leather_armor_plus_2 srd_srd_2024_leather_armor
  srd_srd_2024_padded_armor_plus_2 srd_srd_2024_padded_armor
  srd_srd_2024_plate_armor_plus_2 srd_srd_2024_plate_armor
  srd_srd_2024_ring_mail_plus_2 srd_srd_2024_ring_mail
  srd_srd_2024_scale_mail_plus_2 srd_srd_2024_scale_mail
  srd_srd_2024_splint_armor_plus_2 srd_srd_2024_splint_armor
  srd_srd_2024_studded_leather_armor_plus_2 srd_srd_2024_studded_leather_armor
srd_srd_2024_armor_3
  srd_srd_2024_breastplate_plus_3 srd_srd_2024_breastplate
  srd_srd_2024_chain_mail_plus_3 srd_srd_2024_chain_mail
  srd_srd_2024_chain_shirt_plus_3 srd_srd_2024_chain_shirt
  srd_srd_2024_half_plate_armor_plus_3 srd_srd_2024_half_plate_armor
  srd_srd_2024_hide_armor_plus_3 srd_srd_2024_hide_armor
  srd_srd_2024_leather_armor_plus_3 srd_srd_2024_leather_armor
  srd_srd_2024_padded_armor_plus_3 srd_srd_2024_padded_armor
  srd_srd_2024_plate_armor_plus_3 srd_srd_2024_plate_armor
  srd_srd_2024_ring_mail_plus_3 srd_srd_2024_ring_mail
  srd_srd_2024_scale_mail_plus_3 srd_srd_2024_scale_mail
  srd_srd_2024_splint_armor_plus_3 srd_srd_2024_splint_armor
  srd_srd_2024_studded_leather_armor_plus_3 srd_srd_2024_studded_leather_armor
srd_srd_2024_plate_armor_of_etherealness_on_bases
  srd_srd_2024_half_plate_armor_of_etherealness srd_srd_2024_half_plate_armor
  srd_srd_2024_plate_armor_of_etherealness srd_srd_2024_plate_armor
srd_srd_2024_berserker_axe
  srd_srd_2024_berserker_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_berserker_greataxe srd_srd_2024_greataxe
  srd_srd_2024_berserker_halberd srd_srd_2024_halberd
srd_srd_2024_dancing_sword
  srd_srd_2024_dancing_greatsword srd_srd_2024_greatsword
  srd_srd_2024_dancing_longsword srd_srd_2024_longsword
  srd_srd_2024_dancing_rapier srd_srd_2024_rapier
  srd_srd_2024_dancing_scimitar srd_srd_2024_scimitar
  srd_srd_2024_dancing_shortsword srd_srd_2024_shortsword
srd_srd_2024_defender
  srd_srd_2024_defender_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_defender_blowgun srd_srd_2024_blowgun
  srd_srd_2024_defender_club srd_srd_2024_club
  srd_srd_2024_defender_dagger srd_srd_2024_dagger
  srd_srd_2024_defender_dart srd_srd_2024_dart
  srd_srd_2024_defender_flail srd_srd_2024_flail
  srd_srd_2024_defender_glaive srd_srd_2024_glaive
  srd_srd_2024_defender_greataxe srd_srd_2024_greataxe
  srd_srd_2024_defender_greatclub srd_srd_2024_greatclub
  srd_srd_2024_defender_greatsword srd_srd_2024_greatsword
  srd_srd_2024_defender_halberd srd_srd_2024_halberd
  srd_srd_2024_defender_hand_crossbow srd_srd_2024_hand_crossbow
  srd_srd_2024_defender_handaxe srd_srd_2024_handaxe
  srd_srd_2024_defender_heavy_crossbow srd_srd_2024_heavy_crossbow
  srd_srd_2024_defender_javelin srd_srd_2024_javelin
  srd_srd_2024_defender_lance srd_srd_2024_lance
  srd_srd_2024_defender_light_crossbow srd_srd_2024_light_crossbow
  srd_srd_2024_defender_light_hammer srd_srd_2024_light_hammer
  srd_srd_2024_defender_longbow srd_srd_2024_longbow
  srd_srd_2024_defender_longsword srd_srd_2024_longsword
  srd_srd_2024_defender_mace srd_srd_2024_mace
  srd_srd_2024_defender_maul srd_srd_2024_maul
  srd_srd_2024_defender_morningstar srd_srd_2024_morningstar
  srd_srd_2024_defender_musket srd_srd_2024_musket
  srd_srd_2024_defender_pike srd_srd_2024_pike
  srd_srd_2024_defender_pistol srd_srd_2024_pistol
  srd_srd_2024_defender_quarterstaff srd_srd_2024_quarterstaff
  srd_srd_2024_defender_rapier srd_srd_2024_rapier
  srd_srd_2024_defender_scimitar srd_srd_2024_scimitar
  srd_srd_2024_defender_shortbow srd_srd_2024_shortbow
  srd_srd_2024_defender_shortsword srd_srd_2024_shortsword
  srd_srd_2024_defender_sickle srd_srd_2024_sickle
  srd_srd_2024_defender_sling srd_srd_2024_sling
  srd_srd_2024_defender_spear srd_srd_2024_spear
  srd_srd_2024_defender_trident srd_srd_2024_trident
  srd_srd_2024_defender_war_pick srd_srd_2024_war_pick
  srd_srd_2024_defender_warhammer srd_srd_2024_warhammer
  srd_srd_2024_defender_whip srd_srd_2024_whip
srd_srd_2024_flame_tongue
  srd_srd_2024_flame_tongue_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_flame_tongue_club srd_srd_2024_club
  srd_srd_2024_flame_tongue_dagger srd_srd_2024_dagger
  srd_srd_2024_flame_tongue_dart srd_srd_2024_dart
  srd_srd_2024_flame_tongue_flail srd_srd_2024_flail
  srd_srd_2024_flame_tongue_glaive srd_srd_2024_glaive
  srd_srd_2024_flame_tongue_greataxe srd_srd_2024_greataxe
  srd_srd_2024_flame_tongue_greatclub srd_srd_2024_greatclub
  srd_srd_2024_flame_tongue_greatsword srd_srd_2024_greatsword
  srd_srd_2024_flame_tongue_halberd srd_srd_2024_halberd
  srd_srd_2024_flame_tongue_handaxe srd_srd_2024_handaxe
  srd_srd_2024_flame_tongue_javelin srd_srd_2024_javelin
  srd_srd_2024_flame_tongue_lance srd_srd_2024_lance
  srd_srd_2024_flame_tongue_light_hammer srd_srd_2024_light_hammer
  srd_srd_2024_flame_tongue_longsword srd_srd_2024_longsword
  srd_srd_2024_flame_tongue_mace srd_srd_2024_mace
  srd_srd_2024_flame_tongue_maul srd_srd_2024_maul
  srd_srd_2024_flame_tongue_morningstar srd_srd_2024_morningstar
  srd_srd_2024_flame_tongue_pike srd_srd_2024_pike
  srd_srd_2024_flame_tongue_quarterstaff srd_srd_2024_quarterstaff
  srd_srd_2024_flame_tongue_rapier srd_srd_2024_rapier
  srd_srd_2024_flame_tongue_scimitar srd_srd_2024_scimitar
  srd_srd_2024_flame_tongue_shortsword srd_srd_2024_shortsword
  srd_srd_2024_flame_tongue_sickle srd_srd_2024_sickle
  srd_srd_2024_flame_tongue_spear srd_srd_2024_spear
  srd_srd_2024_flame_tongue_trident srd_srd_2024_trident
  srd_srd_2024_flame_tongue_war_pick srd_srd_2024_war_pick
  srd_srd_2024_flame_tongue_warhammer srd_srd_2024_warhammer
  srd_srd_2024_flame_tongue_whip srd_srd_2024_whip
srd_srd_2024_frost_brand
  srd_srd_2024_frost_brand_glaive srd_srd_2024_glaive
  srd_srd_2024_frost_brand_greatsword srd_srd_2024_greatsword
  srd_srd_2024_frost_brand_longsword srd_srd_2024_longsword
  srd_srd_2024_frost_brand_rapier srd_srd_2024_rapier
  srd_srd_2024_frost_brand_scimitar srd_srd_2024_scimitar
  srd_srd_2024_frost_brand_shortsword srd_srd_2024_shortsword
srd_srd_2024_giant_slayer
  srd_srd_2024_giant_slayer_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_giant_slayer_blowgun srd_srd_2024_blowgun
  srd_srd_2024_giant_slayer_club srd_srd_2024_club
  srd_srd_2024_giant_slayer_dagger srd_srd_2024_dagger
  srd_srd_2024_giant_slayer_dart srd_srd_2024_dart
  srd_srd_2024_giant_slayer_flail srd_srd_2024_flail
  srd_srd_2024_giant_slayer_glaive srd_srd_2024_glaive
  srd_srd_2024_giant_slayer_greataxe srd_srd_2024_greataxe
  srd_srd_2024_giant_slayer_greatclub srd_srd_2024_greatclub
  srd_srd_2024_giant_slayer_greatsword srd_srd_2024_greatsword
  srd_srd_2024_giant_slayer_halberd srd_srd_2024_halberd
  srd_srd_2024_giant_slayer_hand_crossbow srd_srd_2024_hand_crossbow
  srd_srd_2024_giant_slayer_handaxe srd_srd_2024_handaxe
  srd_srd_2024_giant_slayer_heavy_crossbow srd_srd_2024_heavy_crossbow
  srd_srd_2024_giant_slayer_javelin srd_srd_2024_javelin
  srd_srd_2024_giant_slayer_lance srd_srd_2024_lance
  srd_srd_2024_giant_slayer_light_crossbow srd_srd_2024_light_crossbow
  srd_srd_2024_giant_slayer_light_hammer srd_srd_2024_light_hammer
  srd_srd_2024_giant_slayer_longbow srd_srd_2024_longbow
  srd_srd_2024_giant_slayer_longsword srd_srd_2024_longsword
  srd_srd_2024_giant_slayer_mace srd_srd_2024_mace
  srd_srd_2024_giant_slayer_maul srd_srd_2024_maul
  srd_srd_2024_giant_slayer_morningstar srd_srd_2024_morningstar
  srd_srd_2024_giant_slayer_musket srd_srd_2024_musket
  srd_srd_2024_giant_slayer_pike srd_srd_2024_pike
  srd_srd_2024_giant_slayer_pistol srd_srd_2024_pistol
  srd_srd_2024_giant_slayer_quarterstaff srd_srd_2024_quarterstaff
  srd_srd_2024_giant_slayer_rapier srd_srd_2024_rapier
  srd_srd_2024_giant_slayer_scimitar srd_srd_2024_scimitar
  srd_srd_2024_giant_slayer_shortbow srd_srd_2024_shortbow
  srd_srd_2024_giant_slayer_shortsword srd_srd_2024_shortsword
  srd_srd_2024_giant_slayer_sickle srd_srd_2024_sickle
  srd_srd_2024_giant_slayer_sling srd_srd_2024_sling
  srd_srd_2024_giant_slayer_spear srd_srd_2024_spear
  srd_srd_2024_giant_slayer_trident srd_srd_2024_trident
  srd_srd_2024_giant_slayer_war_pick srd_srd_2024_war_pick
  srd_srd_2024_giant_slayer_warhammer srd_srd_2024_warhammer
  srd_srd_2024_giant_slayer_whip srd_srd_2024_whip
srd_srd_2024_hammer_of_thunderbolts
  srd_srd_2024_hammer_of_thunderbolts_maul srd_srd_2024_maul
  srd_srd_2024_hammer_of_thunderbolts_warhammer srd_srd_2024_warhammer
srd_srd_2024_holy_avenger
  srd_srd_2024_holy_avenger_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_holy_avenger_blowgun srd_srd_2024_blowgun
  srd_srd_2024_holy_avenger_club srd_srd_2024_club
  srd_srd_2024_holy_avenger_dagger srd_srd_2024_dagger
  srd_srd_2024_holy_avenger_dart srd_srd_2024_dart
  srd_srd_2024_holy_avenger_flail srd_srd_2024_flail
  srd_srd_2024_holy_avenger_glaive srd_srd_2024_glaive
  srd_srd_2024_holy_avenger_greataxe srd_srd_2024_greataxe
  srd_srd_2024_holy_avenger_greatclub srd_srd_2024_greatclub
  srd_srd_2024_holy_avenger_greatsword srd_srd_2024_greatsword
  srd_srd_2024_holy_avenger_halberd srd_srd_2024_halberd
  srd_srd_2024_holy_avenger_hand_crossbow srd_srd_2024_hand_crossbow
  srd_srd_2024_holy_avenger_handaxe srd_srd_2024_handaxe
  srd_srd_2024_holy_avenger_heavy_crossbow srd_srd_2024_heavy_crossbow
  srd_srd_2024_holy_avenger_javelin srd_srd_2024_javelin
  srd_srd_2024_holy_avenger_lance srd_srd_2024_lance
  srd_srd_2024_holy_avenger_light_crossbow srd_srd_2024_light_crossbow
  srd_srd_2024_holy_avenger_light_hammer srd_srd_2024_light_hammer
  srd_srd_2024_holy_avenger_longbow srd_srd_2024_longbow
  srd_srd_2024_holy_avenger_longsword srd_srd_2024_longsword
  srd_srd_2024_holy_avenger_mace srd_srd_2024_mace
  srd_srd_2024_holy_avenger_maul srd_srd_2024_maul
  srd_srd_2024_holy_avenger_morningstar srd_srd_2024_morningstar
  srd_srd_2024_holy_avenger_musket srd_srd_2024_musket
  srd_srd_2024_holy_avenger_pike srd_srd_2024_pike
  srd_srd_2024_holy_avenger_pistol srd_srd_2024_pistol
  srd_srd_2024_holy_avenger_quarterstaff srd_srd_2024_quarterstaff
  srd_srd_2024_holy_avenger_rapier srd_srd_2024_rapier
  srd_srd_2024_holy_avenger_scimitar srd_srd_2024_scimitar
  srd_srd_2024_holy_avenger_shortbow srd_srd_2024_shortbow
  srd_srd_2024_holy_avenger_shortsword srd_srd_2024_shortsword
  srd_srd_2024_holy_avenger_sickle srd_srd_2024_sickle
  srd_srd_2024_holy_avenger_sling srd_srd_2024_sling
  srd_srd_2024_holy_avenger_spear srd_srd_2024_spear
  srd_srd_2024_holy_avenger_trident srd_srd_2024_trident
  srd_srd_2024_holy_avenger_war_pick srd_srd_2024_war_pick
  srd_srd_2024_holy_avenger_warhammer srd_srd_2024_warhammer
  srd_srd_2024_holy_avenger_whip srd_srd_2024_whip
srd_srd_2024_luck_blade
  srd_srd_2024_luck_blade_glaive srd_srd_2024_glaive
  srd_srd_2024_luck_blade_greatsword srd_srd_2024_greatsword
  srd_srd_2024_luck_blade_longsword srd_srd_2024_longsword
  srd_srd_2024_luck_blade_rapier srd_srd_2024_rapier
  srd_srd_2024_luck_blade_scimitar srd_srd_2024_scimitar
  srd_srd_2024_luck_blade_shortsword srd_srd_2024_shortsword
  srd_srd_2024_luck_blade_sickle srd_srd_2024_sickle
srd_srd_2024_nine_lives_stealer
  srd_srd_2024_nine_lives_stealer_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_nine_lives_stealer_blowgun srd_srd_2024_blowgun
  srd_srd_2024_nine_lives_stealer_club srd_srd_2024_club
  srd_srd_2024_nine_lives_stealer_dagger srd_srd_2024_dagger
  srd_srd_2024_nine_lives_stealer_dart srd_srd_2024_dart
  srd_srd_2024_nine_lives_stealer_flail srd_srd_2024_flail
  srd_srd_2024_nine_lives_stealer_glaive srd_srd_2024_glaive
  srd_srd_2024_nine_lives_stealer_greataxe srd_srd_2024_greataxe
  srd_srd_2024_nine_lives_stealer_greatclub srd_srd_2024_greatclub
  srd_srd_2024_nine_lives_stealer_greatsword srd_srd_2024_greatsword
  srd_srd_2024_nine_lives_stealer_halberd srd_srd_2024_halberd
  srd_srd_2024_nine_lives_stealer_hand_crossbow srd_srd_2024_hand_crossbow
  srd_srd_2024_nine_lives_stealer_handaxe srd_srd_2024_handaxe
  srd_srd_2024_nine_lives_stealer_heavy_crossbow srd_srd_2024_heavy_crossbow
  srd_srd_2024_nine_lives_stealer_javelin srd_srd_2024_javelin
  srd_srd_2024_nine_lives_stealer_lance srd_srd_2024_lance
  srd_srd_2024_nine_lives_stealer_light_crossbow srd_srd_2024_light_crossbow
  srd_srd_2024_nine_lives_stealer_light_hammer srd_srd_2024_light_hammer
  srd_srd_2024_nine_lives_stealer_longbow srd_srd_2024_longbow
  srd_srd_2024_nine_lives_stealer_longsword srd_srd_2024_longsword
  srd_srd_2024_nine_lives_stealer_mace srd_srd_2024_mace
  srd_srd_2024_nine_lives_stealer_maul srd_srd_2024_maul
  srd_srd_2024_nine_lives_stealer_morningstar srd_srd_2024_morningstar
  srd_srd_2024_nine_lives_stealer_musket srd_srd_2024_musket
  srd_srd_2024_nine_lives_stealer_pike srd_srd_2024_pike
  srd_srd_2024_nine_lives_stealer_pistol srd_srd_2024_pistol
  srd_srd_2024_nine_lives_stealer_quarterstaff srd_srd_2024_quarterstaff
  srd_srd_2024_nine_lives_stealer_rapier srd_srd_2024_rapier
  srd_srd_2024_nine_lives_stealer_scimitar srd_srd_2024_scimitar
  srd_srd_2024_nine_lives_stealer_shortbow srd_srd_2024_shortbow
  srd_srd_2024_nine_lives_stealer_shortsword srd_srd_2024_shortsword
  srd_srd_2024_nine_lives_stealer_sickle srd_srd_2024_sickle
  srd_srd_2024_nine_lives_stealer_sling srd_srd_2024_sling
  srd_srd_2024_nine_lives_stealer_spear srd_srd_2024_spear
  srd_srd_2024_nine_lives_stealer_trident srd_srd_2024_trident
  srd_srd_2024_nine_lives_stealer_war_pick srd_srd_2024_war_pick
  srd_srd_2024_nine_lives_stealer_warhammer srd_srd_2024_warhammer
  srd_srd_2024_nine_lives_stealer_whip srd_srd_2024_whip
srd_srd_2024_oathbow
  srd_srd_2024_oathbow_longbow srd_srd_2024_longbow
  srd_srd_2024_oathbow_shortbow srd_srd_2024_shortbow
srd_srd_2024_vicious_weapon
  srd_srd_2024_vicious_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_vicious_blowgun srd_srd_2024_blowgun
  srd_srd_2024_vicious_club srd_srd_2024_club
  srd_srd_2024_vicious_dagger srd_srd_2024_dagger
  srd_srd_2024_vicious_dart srd_srd_2024_dart
  srd_srd_2024_vicious_flail srd_srd_2024_flail
  srd_srd_2024_vicious_glaive srd_srd_2024_glaive
  srd_srd_2024_vicious_greataxe srd_srd_2024_greataxe
  srd_srd_2024_vicious_greatclub srd_srd_2024_greatclub
  srd_srd_2024_vicious_greatsword srd_srd_2024_greatsword
  srd_srd_2024_vicious_halberd srd_srd_2024_halberd
  srd_srd_2024_vicious_hand_crossbow srd_srd_2024_hand_crossbow
  srd_srd_2024_vicious_handaxe srd_srd_2024_handaxe
  srd_srd_2024_vicious_heavy_crossbow srd_srd_2024_heavy_crossbow
  srd_srd_2024_vicious_javelin srd_srd_2024_javelin
  srd_srd_2024_vicious_lance srd_srd_2024_lance
  srd_srd_2024_vicious_light_crossbow srd_srd_2024_light_crossbow
  srd_srd_2024_vicious_light_hammer srd_srd_2024_light_hammer
  srd_srd_2024_vicious_longbow srd_srd_2024_longbow
  srd_srd_2024_vicious_longsword srd_srd_2024_longsword
  srd_srd_2024_vicious_mace srd_srd_2024_mace
  srd_srd_2024_vicious_maul srd_srd_2024_maul
  srd_srd_2024_vicious_morningstar srd_srd_2024_morningstar
  srd_srd_2024_vicious_musket srd_srd_2024_musket
  srd_srd_2024_vicious_pike srd_srd_2024_pike
  srd_srd_2024_vicious_pistol srd_srd_2024_pistol
  srd_srd_2024_vicious_quarterstaff srd_srd_2024_quarterstaff
  srd_srd_2024_vicious_rapier srd_srd_2024_rapier
  srd_srd_2024_vicious_scimitar srd_srd_2024_scimitar
  srd_srd_2024_vicious_shortbow srd_srd_2024_shortbow
  srd_srd_2024_vicious_shortsword srd_srd_2024_shortsword
  srd_srd_2024_vicious_sickle srd_srd_2024_sickle
  srd_srd_2024_vicious_sling srd_srd_2024_sling
  srd_srd_2024_vicious_spear srd_srd_2024_spear
  srd_srd_2024_vicious_trident srd_srd_2024_trident
  srd_srd_2024_vicious_war_pick srd_srd_2024_war_pick
  srd_srd_2024_vicious_warhammer srd_srd_2024_warhammer
  srd_srd_2024_vicious_whip srd_srd_2024_whip
srd_srd_2024_vorpal_sword
  srd_srd_2024_vorpal_glaive srd_srd_2024_glaive
  srd_srd_2024_vorpal_greatsword srd_srd_2024_greatsword
  srd_srd_2024_vorpal_longsword srd_srd_2024_longsword
  srd_srd_2024_vorpal_scimitar srd_srd_2024_scimitar
srd_srd_2024_weapon_of_warning
  srd_srd_2024_weapon_of_warning_battleaxe srd_srd_2024_battleaxe
  srd_srd_2024_weapon_of_warning_blowgun srd_srd_2024_blowgun
  srd_srd_2024_weapon_of_warning_club srd_srd_2024_club
  srd_srd_2024_weapon_of_warning_dagger srd_srd_2024_dagger
  srd_srd_2024_weapon_of_warning_dart srd_srd_2024_dart
  srd_srd_2024_weapon_of_warning_flail srd_srd_2024_flail
  srd_srd_2024_weapon_of_warning_glaive srd_srd_2024_glaive
  srd_srd_2024_weapon_of_warning_greataxe srd_srd_2024_greataxe
  srd_srd_2024_weapon_of_warning_greatclub srd_srd_2024_greatclub
  srd_srd_2024_weapon_of_warning_greatsword srd_srd_2024_greatsword
  srd_srd_2024_weapon_of_warning_halberd srd_srd_2024_halberd
  srd_srd_2024_weapon_of_warning_hand_crossbow srd_srd_2024_hand_crossbow
  srd_srd_2024_weapon_of_warning_handaxe srd_srd_2024_handaxe
  srd_srd_2024_weapon_of_warning_heavy_crossbow srd_srd_2024_heavy_crossbow
  srd_srd_2024_weapon_of_warning_javelin srd_srd_2024_javelin
  srd_srd_2024_weapon_of_warning_lance srd_srd_2024_lance
  srd_srd_2024_weapon_of_warning_light_crossbow srd_srd_2024_light_crossbow
  srd_srd_2024_weapon_of_warning_light_hammer srd_srd_2024_light_hammer
  srd_srd_2024_weapon_of_warning_longbow srd_srd_2024_longbow
  srd_srd_2024_weapon_of_warning_longsword srd_srd_2024_longsword
  srd_srd_2024_weapon_of_warning_mace srd_srd_2024_mace
  srd_srd_2024_weapon_of_warning_maul srd_srd_2024_maul
  srd_srd_2024_weapon_of_warning_morningstar srd_srd_2024_morningstar
  srd_srd_2024_weapon_of_warning_musket srd_srd_2024_musket
  srd_srd_2024_weapon_of_warning_pike srd_srd_2024_pike
  srd_srd_2024_weapon_of_warning_pistol srd_srd_2024_pistol
  srd_srd_2024_weapon_of_warning_quarterstaff srd_srd_2024_quarterstaff
  srd_srd_2024_weapon_of_warning_rapier srd_srd_2024_rapier
  srd_srd_2024_weapon_of_warning_scimitar srd_srd_2024_scimitar
  srd_srd_2024_weapon_of_warning_shortbow srd_srd_2024_shortbow
  srd_srd_2024_weapon_of_warning_shortsword srd_srd_2024_shortsword
  srd_srd_2024_weapon_of_warning_sickle srd_srd_2024_sickle
  srd_srd_2024_weapon_of_warning_sling srd_srd_2024_sling
  srd_srd_2024_weapon_of_warning_spear srd_srd_2024_spear
  srd_srd_2024_weapon_of_warning_trident srd_srd_2024_trident
  srd_srd_2024_weapon_of_warning_war_pick srd_srd_2024_war_pick
  srd_srd_2024_weapon_of_warning_warhammer srd_srd_2024_warhammer
  srd_srd_2024_weapon_of_warning_whip srd_srd_2024_whip
srd_srd_2024_weapon_1
  srd_srd_2024_battleaxe_plus_1 srd_srd_2024_battleaxe
  srd_srd_2024_blowgun_plus_1 srd_srd_2024_blowgun
  srd_srd_2024_club_plus_1 srd_srd_2024_club
  srd_srd_2024_dagger_plus_1 srd_srd_2024_dagger
  srd_srd_2024_dart_plus_1 srd_srd_2024_dart
  srd_srd_2024_flail_plus_1 srd_srd_2024_flail
  srd_srd_2024_glaive_plus_1 srd_srd_2024_glaive
  srd_srd_2024_greataxe_plus_1 srd_srd_2024_greataxe
  srd_srd_2024_greatclub_plus_1 srd_srd_2024_greatclub
  srd_srd_2024_greatsword_plus_1 srd_srd_2024_greatsword
  srd_srd_2024_halberd_plus_1 srd_srd_2024_halberd
  srd_srd_2024_hand_crossbow_plus_1 srd_srd_2024_hand_crossbow
  srd_srd_2024_handaxe_plus_1 srd_srd_2024_handaxe
  srd_srd_2024_heavy_crossbow_plus_1 srd_srd_2024_heavy_crossbow
  srd_srd_2024_javelin_plus_1 srd_srd_2024_javelin
  srd_srd_2024_lance_plus_1 srd_srd_2024_lance
  srd_srd_2024_light_crossbow_plus_1 srd_srd_2024_light_crossbow
  srd_srd_2024_light_hammer_plus_1 srd_srd_2024_light_hammer
  srd_srd_2024_longbow_plus_1 srd_srd_2024_longbow
  srd_srd_2024_longsword_plus_1 srd_srd_2024_longsword
  srd_srd_2024_mace_plus_1 srd_srd_2024_mace
  srd_srd_2024_maul_plus_1 srd_srd_2024_maul
  srd_srd_2024_morningstar_plus_1 srd_srd_2024_morningstar
  srd_srd_2024_musket_plus_1 srd_srd_2024_musket
  srd_srd_2024_pike_plus_1 srd_srd_2024_pike
  srd_srd_2024_pistol_plus_1 srd_srd_2024_pistol
  srd_srd_2024_quarterstaff_plus_1 srd_srd_2024_quarterstaff
  srd_srd_2024_rapier_plus_1 srd_srd_2024_rapier
  srd_srd_2024_scimitar_plus_1 srd_srd_2024_scimitar
  srd_srd_2024_shortbow_plus_1 srd_srd_2024_shortbow
  srd_srd_2024_shortsword_plus_1 srd_srd_2024_shortsword
  srd_srd_2024_sickle_plus_1 srd_srd_2024_sickle
  srd_srd_2024_sling_plus_1 srd_srd_2024_sling
  srd_srd_2024_spear_plus_1 srd_srd_2024_spear
  srd_srd_2024_trident_plus_1 srd_srd_2024_trident
  srd_srd_2024_war_pick_plus_1 srd_srd_2024_war_pick
  srd_srd_2024_warhammer_plus_1 srd_srd_2024_warhammer
  srd_srd_2024_whip_plus_1 srd_srd_2024_whip
srd_srd_2024_weapon_2
  srd_srd_2024_battleaxe_plus_2 srd_srd_2024_battleaxe
  srd_srd_2024_blowgun_plus_2 srd_srd_2024_blowgun
  srd_srd_2024_club_plus_2 srd_srd_2024_club
  srd_srd_2024_dagger_plus_2 srd_srd_2024_dagger
  srd_srd_2024_dart_plus_2 srd_srd_2024_dart
  srd_srd_2024_flail_plus_2 srd_srd_2024_flail
  srd_srd_2024_glaive_plus_2 srd_srd_2024_glaive
  srd_srd_2024_greataxe_plus_2 srd_srd_2024_greataxe
  srd_srd_2024_greatclub_plus_2 srd_srd_2024_greatclub
  srd_srd_2024_greatsword_plus_2 srd_srd_2024_greatsword
  srd_srd_2024_halberd_plus_2 srd_srd_2024_halberd
  srd_srd_2024_hand_crossbow_plus_2 srd_srd_2024_hand_crossbow
  srd_srd_2024_handaxe_plus_2 srd_srd_2024_handaxe
  srd_srd_2024_heavy_crossbow_plus_2 srd_srd_2024_heavy_crossbow
  srd_srd_2024_javelin_plus_2 srd_srd_2024_javelin
  srd_srd_2024_lance_plus_2 srd_srd_2024_lance
  srd_srd_2024_light_crossbow_plus_2 srd_srd_2024_light_crossbow
  srd_srd_2024_light_hammer_plus_2 srd_srd_2024_light_hammer
  srd_srd_2024_longbow_plus_2 srd_srd_2024_longbow
  srd_srd_2024_longsword_plus_2 srd_srd_2024_longsword
  srd_srd_2024_mace_plus_2 srd_srd_2024_mace
  srd_srd_2024_maul_plus_2 srd_srd_2024_maul
  srd_srd_2024_morningstar_plus_2 srd_srd_2024_morningstar
  srd_srd_2024_musket_plus_2 srd_srd_2024_musket
  srd_srd_2024_pike_plus_2 srd_srd_2024_pike
  srd_srd_2024_pistol_plus_2 srd_srd_2024_pistol
  srd_srd_2024_quarterstaff_plus_2 srd_srd_2024_quarterstaff
  srd_srd_2024_rapier_plus_2 srd_srd_2024_rapier
  srd_srd_2024_scimitar_plus_2 srd_srd_2024_scimitar
  srd_srd_2024_shortbow_plus_2 srd_srd_2024_shortbow
  srd_srd_2024_shortsword_plus_2 srd_srd_2024_shortsword
  srd_srd_2024_sickle_plus_2 srd_srd_2024_sickle
  srd_srd_2024_sling_plus_2 srd_srd_2024_sling
  srd_srd_2024_spear_plus_2 srd_srd_2024_spear
  srd_srd_2024_trident_plus_2 srd_srd_2024_trident
  srd_srd_2024_war_pick_plus_2 srd_srd_2024_war_pick
  srd_srd_2024_warhammer_plus_2 srd_srd_2024_warhammer
  srd_srd_2024_whip_plus_2 srd_srd_2024_whip
srd_srd_2024_weapon_3
  srd_srd_2024_battleaxe_plus_3 srd_srd_2024_battleaxe
  srd_srd_2024_blowgun_plus_3 srd_srd_2024_blowgun
  srd_srd_2024_club_plus_3 srd_srd_2024_club
  srd_srd_2024_dagger_plus_3 srd_srd_2024_dagger
  srd_srd_2024_dart_plus_3 srd_srd_2024_dart
  srd_srd_2024_flail_plus_3 srd_srd_2024_flail
  srd_srd_2024_glaive_plus_3 srd_srd_2024_glaive
  srd_srd_2024_greataxe_plus_3 srd_srd_2024_greataxe
  srd_srd_2024_greatclub_plus_3 srd_srd_2024_greatclub
  srd_srd_2024_greatsword_plus_3 srd_srd_2024_greatsword
  srd_srd_2024_halberd_plus_3 srd_srd_2024_halberd
  srd_srd_2024_hand_crossbow_plus_3 srd_srd_2024_hand_crossbow
  srd_srd_2024_handaxe_plus_3 srd_srd_2024_handaxe
  srd_srd_2024_heavy_crossbow_plus_3 srd_srd_2024_heavy_crossbow
  srd_srd_2024_javelin_plus_3 srd_srd_2024_javelin
  srd_srd_2024_lance_plus_3 srd_srd_2024_lance
  srd_srd_2024_light_crossbow_plus_3 srd_srd_2024_light_crossbow
  srd_srd_2024_light_hammer_plus_3 srd_srd_2024_light_hammer
  srd_srd_2024_longbow_plus_3 srd_srd_2024_longbow
  srd_srd_2024_longsword_plus_3 srd_srd_2024_longsword
  srd_srd_2024_mace_plus_3 srd_srd_2024_mace
  srd_srd_2024_maul_plus_3 srd_srd_2024_maul
  srd_srd_2024_morningstar_plus_3 srd_srd_2024_morningstar
  srd_srd_2024_musket_plus_3 srd_srd_2024_musket
  srd_srd_2024_pike_plus_3 srd_srd_2024_pike
  srd_srd_2024_pistol_plus_3 srd_srd_2024_pistol
  srd_srd_2024_quarterstaff_plus_3 srd_srd_2024_quarterstaff
  srd_srd_2024_rapier_plus_3 srd_srd_2024_rapier
  srd_srd_2024_scimitar_plus_3 srd_srd_2024_scimitar
  srd_srd_2024_shortbow_plus_3 srd_srd_2024_shortbow
  srd_srd_2024_shortsword_plus_3 srd_srd_2024_shortsword
  srd_srd_2024_sickle_plus_3 srd_srd_2024_sickle
  srd_srd_2024_sling_plus_3 srd_srd_2024_sling
  srd_srd_2024_spear_plus_3 srd_srd_2024_spear
  srd_srd_2024_trident_plus_3 srd_srd_2024_trident
  srd_srd_2024_war_pick_plus_3 srd_srd_2024_war_pick
  srd_srd_2024_warhammer_plus_3 srd_srd_2024_warhammer
  srd_srd_2024_whip_plus_3 srd_srd_2024_whip
srd_srd_2024_sword_of_life_stealing
  srd_srd_2024_glaive_of_life_stealing srd_srd_2024_glaive
  srd_srd_2024_greatsword_of_life_stealing srd_srd_2024_greatsword
  srd_srd_2024_longsword_of_life_stealing srd_srd_2024_longsword
  srd_srd_2024_rapier_of_life_stealing srd_srd_2024_rapier
  srd_srd_2024_scimitar_of_life_stealing srd_srd_2024_scimitar
  srd_srd_2024_shortsword_of_life_stealing srd_srd_2024_shortsword
srd_srd_2024_sword_of_sharpness
  srd_srd_2024_glaive_of_sharpness srd_srd_2024_glaive
  srd_srd_2024_greatsword_of_sharpness srd_srd_2024_greatsword
  srd_srd_2024_longsword_of_sharpness srd_srd_2024_longsword
  srd_srd_2024_scimitar_of_sharpness srd_srd_2024_scimitar
srd_srd_2024_sword_of_wounding
  srd_srd_2024_glaive_of_wounding srd_srd_2024_glaive
  srd_srd_2024_greatsword_of_wounding srd_srd_2024_greatsword
  srd_srd_2024_longsword_of_wounding srd_srd_2024_longsword
  srd_srd_2024_rapier_of_wounding srd_srd_2024_rapier
  srd_srd_2024_scimitar_of_wounding srd_srd_2024_scimitar
  srd_srd_2024_shortsword_of_wounding srd_srd_2024_shortsword
srd_vom_agile_armor
  srd_vom_agile_breastplate srd_srd_breastplate
  srd_vom_agile_chain_mail srd_srd_chain_mail
  srd_vom_agile_chain_shirt srd_srd_chain_shirt
  srd_vom_agile_half_plate srd_srd_half_plate
  srd_vom_agile_hide srd_srd_hide
  srd_vom_agile_plate srd_srd_plate
  srd_vom_agile_ring_mail srd_srd_ring_mail
  srd_vom_agile_scale_mail srd_srd_scale_mail
  srd_vom_agile_splint srd_srd_splint
srd_vom_bloodprice_armor
  srd_vom_bloodprice_breastplate srd_srd_breastplate
  srd_vom_bloodprice_chain_mail srd_srd_chain_mail
  srd_vom_bloodprice_chain_shirt srd_srd_chain_shirt
  srd_vom_bloodprice_half_plate srd_srd_half_plate
  srd_vom_bloodprice_hide srd_srd_hide
  srd_vom_bloodprice_leather srd_srd_leather
  srd_vom_bloodprice_padded srd_srd_padded
  srd_vom_bloodprice_plate srd_srd_plate
  srd_vom_bloodprice_ring_mail srd_srd_ring_mail
  srd_vom_bloodprice_scale_mail srd_srd_scale_mail
  srd_vom_bloodprice_splint srd_srd_splint
  srd_vom_bloodprice_studded_leather srd_srd_studded_leather
srd_vom_chillblain_armor
  srd_vom_chillblain_breastplate srd_srd_breastplate
  srd_vom_chillblain_chain_mail srd_srd_chain_mail
  srd_vom_chillblain_chain_shirt srd_srd_chain_shirt
  srd_vom_chillblain_half_plate srd_srd_half_plate
  srd_vom_chillblain_plate srd_srd_plate
  srd_vom_chillblain_ring_mail srd_srd_ring_mail
  srd_vom_chillblain_scale_mail srd_srd_scale_mail
  srd_vom_chillblain_splint srd_srd_splint
srd_vom_crocodile_armor
  srd_vom_crocodile_hide_armor srd_srd_hide
  srd_vom_crocodile_leather_armor srd_srd_leather
srd_vom_encouraging_armor
  srd_vom_encouraging_breastplate srd_srd_breastplate
  srd_vom_encouraging_chain_mail srd_srd_chain_mail
  srd_vom_encouraging_chain_shirt srd_srd_chain_shirt
  srd_vom_encouraging_half_plate srd_srd_half_plate
  srd_vom_encouraging_hide_armor srd_srd_hide
  srd_vom_encouraging_leather_armor srd_srd_leather
  srd_vom_encouraging_padded_armor srd_srd_padded
  srd_vom_encouraging_plate srd_srd_plate
  srd_vom_encouraging_ring_mail srd_srd_ring_mail
  srd_vom_encouraging_scale_mail srd_srd_scale_mail
  srd_vom_encouraging_splint srd_srd_splint
  srd_vom_encouraging_studded_leather srd_srd_studded_leather
srd_vom_ghost_barding
  srd_vom_ghost_barding_breastplate srd_srd_breastplate
  srd_vom_ghost_barding_chain_mail srd_srd_chain_mail
  srd_vom_ghost_barding_chain_shirt srd_srd_chain_shirt
  srd_vom_ghost_barding_half_plate srd_srd_half_plate
  srd_vom_ghost_barding_hide srd_srd_hide
  srd_vom_ghost_barding_leather srd_srd_leather
  srd_vom_ghost_barding_padded srd_srd_padded
  srd_vom_ghost_barding_plate srd_srd_plate
  srd_vom_ghost_barding_ring_mail srd_srd_ring_mail
  srd_vom_ghost_barding_scale_mail srd_srd_scale_mail
  srd_vom_ghost_barding_splint srd_srd_splint
  srd_vom_ghost_barding_studded_leather srd_srd_studded_leather
srd_vom_grave_ward_armor
  srd_vom_grave_ward_breastplate srd_srd_breastplate
  srd_vom_grave_ward_chain_mail srd_srd_chain_mail
  srd_vom_grave_ward_chain_shirt srd_srd_chain_shirt
  srd_vom_grave_ward_half_plate srd_srd_half_plate
  srd_vom_grave_ward_hide srd_srd_hide
  srd_vom_grave_ward_leather srd_srd_leather
  srd_vom_grave_ward_padded srd_srd_padded
  srd_vom_grave_ward_plate srd_srd_plate
  srd_vom_grave_ward_ring_mail srd_srd_ring_mail
  srd_vom_grave_ward_scale_mail srd_srd_scale_mail
  srd_vom_grave_ward_splint srd_srd_splint
  srd_vom_grave_ward_studded_leather srd_srd_studded_leather
srd_vom_mirrored_armor
  srd_vom_mirrored_breastplate srd_srd_breastplate
  srd_vom_mirrored_half_plate srd_srd_half_plate
  srd_vom_mirrored_plate srd_srd_plate
srd_vom_molten_hellfire_armor
  srd_vom_molten_hellfire_breastplate srd_srd_breastplate
  srd_vom_molten_hellfire_chain_mail srd_srd_chain_mail
  srd_vom_molten_hellfire_chain_shirt srd_srd_chain_shirt
  srd_vom_molten_hellfire_half_plate srd_srd_half_plate
  srd_vom_molten_hellfire_plate srd_srd_plate
  srd_vom_molten_hellfire_ring_mail srd_srd_ring_mail
  srd_vom_molten_hellfire_scale_mail srd_srd_scale_mail
  srd_vom_molten_hellfire_splint srd_srd_splint
srd_vom_muffled_armor
  srd_vom_muffled_chain_mail srd_srd_chain_mail
  srd_vom_muffled_half_plate srd_srd_half_plate
  srd_vom_muffled_padded srd_srd_padded
  srd_vom_muffled_plate srd_srd_plate
  srd_vom_muffled_ring_mail srd_srd_ring_mail
  srd_vom_muffled_scale_mail srd_srd_scale_mail
  srd_vom_muffled_splint srd_srd_splint
srd_vom_swarmfoe_suit
  srd_vom_swarmfoe_hide srd_srd_hide
  srd_vom_swarmfoe_leather srd_srd_leather
srd_vom_troll_skin_armor
  srd_vom_troll_skin_hide srd_srd_hide
  srd_vom_troll_skin_leather srd_srd_leather
srd_vom_white_ape_armor
  srd_vom_white_ape_hide srd_srd_hide
  srd_vom_white_ape_leather srd_srd_leather
srd_vom_armor_of_the_leaf
  srd_vom_hide_armor_of_the_leaf srd_srd_hide
  srd_vom_leather_armor_of_the_leaf srd_srd_leather
  srd_vom_padded_armor_of_the_leaf srd_srd_padded
  srd_vom_studded_leather_armor_of_the_leaf srd_srd_studded_leather
srd_vom_armor_of_warding_1
  srd_vom_breastplate_of_warding_1 srd_srd_breastplate
  srd_vom_chain_mail_of_warding_1 srd_srd_chain_mail
  srd_vom_chain_shirt_of_warding_1 srd_srd_chain_shirt
  srd_vom_half_plate_of_warding_1 srd_srd_half_plate
  srd_vom_hide_armor_of_warding_1 srd_srd_hide
  srd_vom_leather_armor_of_warding_1 srd_srd_leather
  srd_vom_padded_armor_of_warding_1 srd_srd_padded
  srd_vom_plate_of_warding_1 srd_srd_plate
  srd_vom_ring_mail_of_warding_1 srd_srd_ring_mail
  srd_vom_scale_mail_of_warding_1 srd_srd_scale_mail
  srd_vom_splint_of_warding_1 srd_srd_splint
  srd_vom_studded_leather_of_warding_1 srd_srd_studded_leather
  srd_vom_armor_of_warding srd_srd_breastplate -
srd_vom_armor_of_warding_2
  srd_vom_breastplate_of_warding_2 srd_srd_breastplate
  srd_vom_chain_mail_of_warding_2 srd_srd_chain_mail
  srd_vom_chain_shirt_of_warding_2 srd_srd_chain_shirt
  srd_vom_half_plate_of_warding_2 srd_srd_half_plate
  srd_vom_hide_armor_of_warding_2 srd_srd_hide
  srd_vom_leather_armor_of_warding_2 srd_srd_leather
  srd_vom_padded_armor_of_warding_2 srd_srd_padded
  srd_vom_plate_of_warding_2 srd_srd_plate
  srd_vom_ring_mail_of_warding_2 srd_srd_ring_mail
  srd_vom_scale_mail_of_warding_2 srd_srd_scale_mail
  srd_vom_splint_of_warding_2 srd_srd_splint
  srd_vom_studded_leather_of_warding_2 srd_srd_studded_leather
srd_vom_armor_of_warding_3
  srd_vom_breastplate_of_warding_3 srd_srd_breastplate
  srd_vom_chain_mail_of_warding_3 srd_srd_chain_mail
  srd_vom_chain_shirt_of_warding_3 srd_srd_chain_shirt
  srd_vom_half_plate_of_warding_3 srd_srd_half_plate
  srd_vom_hide_armor_of_warding_3 srd_srd_hide
  srd_vom_leather_armor_of_warding_3 srd_srd_leather
  srd_vom_padded_armor_of_warding_3 srd_srd_padded
  srd_vom_plate_of_warding_3 srd_srd_plate
  srd_vom_ring_mail_of_warding_3 srd_srd_ring_mail
  srd_vom_scale_mail_of_warding_3 srd_srd_scale_mail
  srd_vom_splint_of_warding_3 srd_srd_splint
  srd_vom_studded_leather_of_warding_3 srd_srd_studded_leather
srd_vom_blackguard_s_blade
  srd_vom_blackguards_dagger srd_srd_dagger
  srd_vom_blackguards_shortsword srd_srd_shortsword
srd_vom_bloodfuel_weapon
  srd_vom_bloodfuel_battleaxe srd_srd_battleaxe
  srd_vom_bloodfuel_blowgun srd_srd_blowgun
  srd_vom_bloodfuel_crossbow_hand srd_srd_crossbow_hand
  srd_vom_bloodfuel_crossbow_heavy srd_srd_crossbow_heavy
  srd_vom_bloodfuel_crossbow_light srd_srd_crossbow_light
  srd_vom_bloodfuel_dagger srd_srd_dagger
  srd_vom_bloodfuel_dart srd_srd_dart
  srd_vom_bloodfuel_glaive srd_srd_glaive
  srd_vom_bloodfuel_greataxe srd_srd_greataxe
  srd_vom_bloodfuel_greatsword srd_srd_greatsword
  srd_vom_bloodfuel_halberd srd_srd_halberd
  srd_vom_bloodfuel_handaxe srd_srd_handaxe
  srd_vom_bloodfuel_javelin srd_srd_javelin
  srd_vom_bloodfuel_lance srd_srd_lance
  srd_vom_bloodfuel_longbow srd_srd_longbow
  srd_vom_bloodfuel_longsword srd_srd_longsword
  srd_vom_bloodfuel_morningstar srd_srd_morningstar
  srd_vom_bloodfuel_pike srd_srd_pike
  srd_vom_bloodfuel_rapier srd_srd_rapier
  srd_vom_bloodfuel_scimitar srd_srd_scimitar
  srd_vom_bloodfuel_shortbow srd_srd_shortbow
  srd_vom_bloodfuel_shortsword srd_srd_shortsword
  srd_vom_bloodfuel_sickle srd_srd_sickle
  srd_vom_bloodfuel_spear srd_srd_spear
  srd_vom_bloodfuel_trident srd_srd_trident
  srd_vom_bloodfuel_warpick srd_srd_war_pick
  srd_vom_bloodfuel_whip srd_srd_whip
srd_vom_bloodthirsty_weapon
  srd_vom_bloodthirsty_battleaxe srd_srd_battleaxe
  srd_vom_bloodthirsty_blowgun srd_srd_blowgun
  srd_vom_bloodthirsty_crossbow_hand srd_srd_crossbow_hand
  srd_vom_bloodthirsty_crossbow_heavy srd_srd_crossbow_heavy
  srd_vom_bloodthirsty_crossbow_light srd_srd_crossbow_light
  srd_vom_bloodthirsty_dagger srd_srd_dagger
  srd_vom_bloodthirsty_dart srd_srd_dart
  srd_vom_bloodthirsty_glaive srd_srd_glaive
  srd_vom_bloodthirsty_greataxe srd_srd_greataxe
  srd_vom_bloodthirsty_greatsword srd_srd_greatsword
  srd_vom_bloodthirsty_halberd srd_srd_halberd
  srd_vom_bloodthirsty_handaxe srd_srd_handaxe
  srd_vom_bloodthirsty_javelin srd_srd_javelin
  srd_vom_bloodthirsty_lance srd_srd_lance
  srd_vom_bloodthirsty_longbow srd_srd_longbow
  srd_vom_bloodthirsty_longsword srd_srd_longsword
  srd_vom_bloodthirsty_morningstar srd_srd_morningstar
  srd_vom_bloodthirsty_pike srd_srd_pike
  srd_vom_bloodthirsty_rapier srd_srd_rapier
  srd_vom_bloodthirsty_scimitar srd_srd_scimitar
  srd_vom_bloodthirsty_shortbow srd_srd_shortbow
  srd_vom_bloodthirsty_shortsword srd_srd_shortsword
  srd_vom_bloodthirsty_sickle srd_srd_sickle
  srd_vom_bloodthirsty_spear srd_srd_spear
  srd_vom_bloodthirsty_trident srd_srd_trident
  srd_vom_bloodthirsty_warpick srd_srd_war_pick
  srd_vom_bloodthirsty_whip srd_srd_whip
srd_vom_buzzing_blade
  srd_vom_buzzing_battleaxe srd_srd_battleaxe
  srd_vom_buzzing_greataxe srd_srd_greataxe
  srd_vom_buzzing_greatsword srd_srd_greatsword
  srd_vom_buzzing_handaxe srd_srd_handaxe
  srd_vom_buzzing_longsword srd_srd_longsword
  srd_vom_buzzing_rapier srd_srd_rapier
  srd_vom_buzzing_scimitar srd_srd_scimitar
  srd_vom_buzzing_shortsword srd_srd_shortsword
srd_vom_chainbreaker_blade
  srd_vom_chainbreaker_greatsword srd_srd_greatsword
  srd_vom_chainbreaker_longsword srd_srd_longsword
  srd_vom_chainbreaker_rapier srd_srd_rapier
  srd_vom_chainbreaker_scimitar srd_srd_scimitar
  srd_vom_chainbreaker_shortsword srd_srd_shortsword
srd_vom_dawn_shard
  srd_vom_dawn_shard_dagger srd_srd_dagger
  srd_vom_dawn_shard_greatsword srd_srd_greatsword
  srd_vom_dawn_shard_longsword srd_srd_longsword
  srd_vom_dawn_shard_rapier srd_srd_rapier
  srd_vom_dawn_shard_scimitar srd_srd_scimitar
  srd_vom_dawn_shard_shortsword srd_srd_shortsword
srd_vom_forgefire_hammer
  srd_vom_forgefire_maul srd_srd_maul
  srd_vom_forgefire_warhammer srd_srd_warhammer
srd_vom_glazed_blade
  srd_vom_glazed_battleaxe srd_srd_battleaxe
  srd_vom_glazed_greataxe srd_srd_greataxe
  srd_vom_glazed_greatsword srd_srd_greatsword
  srd_vom_glazed_handaxe srd_srd_handaxe
  srd_vom_glazed_longsword srd_srd_longsword
  srd_vom_glazed_rapier srd_srd_rapier
  srd_vom_glazed_scimitar srd_srd_scimitar
  srd_vom_glazed_shortsword srd_srd_shortsword
srd_vom_iceblink_sword
  srd_vom_iceblink_greatsword srd_srd_greatsword
  srd_vom_iceblink_longsword srd_srd_longsword
  srd_vom_iceblink_rapier srd_srd_rapier
  srd_vom_iceblink_scimitar srd_srd_scimitar
  srd_vom_iceblink_shortsword srd_srd_shortsword
srd_vom_impaling_weapon
  srd_vom_impaling_lance srd_srd_lance
  srd_vom_impaling_morningstar srd_srd_morningstar
  srd_vom_impaling_pike srd_srd_pike
  srd_vom_impaling_rapier srd_srd_rapier
  srd_vom_impaling_warpick srd_srd_war_pick
srd_vom_labyrs_of_the_raging_bull
  srd_vom_labrys_of_the_raging_bull_battleaxe srd_srd_battleaxe
  srd_vom_labrys_of_the_raging_bull_greataxe srd_srd_greataxe
srd_vom_leaf_bladed_sword
  srd_vom_leaf_bladed_greatsword srd_srd_greatsword
  srd_vom_leaf_bladed_longsword srd_srd_longsword
  srd_vom_leaf_bladed_rapier srd_srd_rapier
  srd_vom_leaf_bladed_scimitar srd_srd_scimitar
  srd_vom_leaf_bladed_shortsword srd_srd_shortsword
srd_vom_moonsteel_weapon
  srd_vom_moonsteel_dagger srd_srd_dagger
  srd_vom_moonsteel_rapier srd_srd_rapier
srd_vom_mordant_blade
  srd_vom_mordant_battleaxe srd_srd_battleaxe
  srd_vom_mordant_glaive srd_srd_glaive
  srd_vom_mordant_greataxe srd_srd_greataxe
  srd_vom_mordant_greatsword srd_srd_greatsword
  srd_vom_mordant_halberd srd_srd_halberd
  srd_vom_mordant_longsword srd_srd_longsword
  srd_vom_mordant_scimitar srd_srd_scimitar
  srd_vom_mordant_shortsword srd_srd_shortsword
  srd_vom_mordant_sickle srd_srd_sickle
  srd_vom_mordant_whip srd_srd_whip
srd_vom_mountaineer_s_crossbow
  srd_vom_mountaineers_hand_crossbow srd_srd_crossbow_hand
  srd_vom_mountaineers_heavy_crossbow srd_srd_crossbow_heavy
  srd_vom_mountaineers_light_crossbow srd_srd_crossbow_light
srd_vom_slimeblade
  srd_vom_slimeblade_greatsword srd_srd_greatsword
  srd_vom_slimeblade_longsword srd_srd_longsword
  srd_vom_slimeblade_rapier srd_srd_rapier
  srd_vom_slimeblade_scimitar srd_srd_scimitar
  srd_vom_slimeblade_shortsword srd_srd_shortsword
srd_vom_standard_of_divinity
  srd_vom_standard_of_divinity_glaive srd_srd_glaive
  srd_vom_standard_of_divinity_halberd srd_srd_halberd
  srd_vom_standard_of_divinity_lance srd_srd_lance
  srd_vom_standard_of_divinity_pike srd_srd_pike
srd_vom_bow_of_accuracy
  srd_vom_longbow_of_accuracy srd_srd_longbow
  srd_vom_shortbow_of_accuracy srd_srd_shortbow
srd_vom_sword_of_fallen_saints
  srd_vom_greatsword_of_fallen_saints srd_srd_greatsword
  srd_vom_longsword_of_fallen_saints srd_srd_longsword
  srd_vom_rapier_of_fallen_saints srd_srd_rapier
  srd_vom_scimitar_of_fallen_saints srd_srd_scimitar
  srd_vom_shortsword_of_fallen_saints srd_srd_shortsword
srd_vom_sword_of_volsung
  srd_vom_greatsword_of_volsung srd_srd_greatsword
  srd_vom_longsword_of_volsung srd_srd_longsword$map$, E'\n') with ordinality as t(raw, n)) numbered
  ) lines
 where member;
-- Only what this database has: an older local copy of the library may lack a row or a base.
delete from fold_map f where not exists (select 1 from public.library_items l where l.id = f.old) or not exists (select 1 from public.library_items l where l.id = f.base);

-- The weapon magic, effects and armour magic a family's text adds to what its row already has.
create function pg_temp.with_rules(p_mechanics jsonb, p_rules jsonb) returns jsonb language sql immutable as $$
  select p_mechanics || p_rules
      || case when p_rules ? 'weapon' then jsonb_build_object('weapon', coalesce(p_mechanics -> 'weapon', '{"magical": true}') || (p_rules -> 'weapon')) else '{}'::jsonb end
      || case when p_rules ? 'passive' then jsonb_build_object('passive', coalesce(p_mechanics -> 'passive', '[]') || (p_rules -> 'passive')) else '{}'::jsonb end;
$$;

insert into public.library_items (id, name, item_type, subtype, rarity, requires_attunement, attunement_requirements, weight, cost, damage_rolls, properties,
       mastery, charges, recharge, description, source, source_title, source_url, tags, image_url, image_focal_point, weapon_range, versatile_damage,
       curse_description, is_arcane_focus, mundane_description, ruleset, conceptual_key, source_document_key, source_record_key, source_revision,
       source_license, provenance, armor, mechanics, bases)
select e.entry, e.name, t.item_type, t.subtype, t.rarity, t.requires_attunement, t.attunement_requirements, case when e.on_bases then null else 1 end, null, null, '{}',
       null, t.charges, t.recharge, t.description, t.source, t.source_title, t.source_url, t.tags, t.image_url, t.image_focal_point, null, null,
       t.curse_description, t.is_arcane_focus, t.mundane_description, t.ruleset, e.concept, t.source_document_key, e.record_key, t.source_revision,
       t.source_license, t.provenance - 'imported', null, t.mechanics, null
  from fold_entries e join public.library_items t on t.id = e.template
 where not exists (select 1 from public.library_items l where l.id = e.entry);

update public.library_items l
   set name = e.name,
       -- A book's own "Chillblain Armor" row had less of its text's layout and none of its +1; its members had both.
       mechanics = pg_temp.with_rules(t.mechanics, e.rules),
       description = t.description,
       -- Open5e left three of a family's twelve without it.
       requires_attunement = m.attuned,
       weight = case when e.on_bases then null else l.weight end, damage_rolls = null, armor = null, properties = '{}', mastery = null, weapon_range = null, versatile_damage = null,
       provenance = l.provenance || jsonb_build_object('folded', m.keys),
       bases = case when e.on_bases then jsonb_strip_nulls(jsonb_build_object('name', e.pattern, 'items', m.items)) end
  from fold_entries e
  join public.library_items t on t.id = e.template
  join (
    select f.entry, bool_or(o.requires_attunement) as attuned,
           jsonb_agg(o.source_record_key order by o.id) as keys,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object('item', f.base, 'image_url', o.image_url,
             'focal_point', case when jsonb_typeof(o.image_focal_point -> 'x') = 'number' then jsonb_build_object('x', o.image_focal_point -> 'x', 'y', o.image_focal_point -> 'y') end)) order by f.base) filter (where f.listed) as items
      from fold_map f join public.library_items o on o.id = f.old
     group by f.entry
  ) m on m.entry = e.entry
 where l.id = e.entry and m.items is not null;

-- Each of the two chains named its own armour; the entry's words cover both.
update public.library_items set description = replace(description, 'training with Heavy armor', 'training with Medium or Heavy armor') where id = 'srd_srd_2024_elven_chain';

-- Entries that had no members at all: the book says "any weapon", and the row had neither damage nor a base.
update public.library_items l
   set bases = jsonb_build_object('items', b.items), weight = null,
       mechanics = case when l.id = 'srd_srd_2024_dragon_slayer'
         then pg_temp.with_rules(l.mechanics, '{"weapon": {"extra": [{"label": "Dragon''s bane", "dice": "3d6", "against": ["dragon"]}]}}') else l.mechanics end
  from (
    select v.id, jsonb_agg(jsonb_build_object('item', w.id) order by w.id) as items
      from (values ('srd_srd_2024_dragon_slayer', array['srd_srd_2024_battleaxe', 'srd_srd_2024_blowgun', 'srd_srd_2024_club', 'srd_srd_2024_dagger', 'srd_srd_2024_dart', 'srd_srd_2024_flail', 'srd_srd_2024_glaive', 'srd_srd_2024_greataxe', 'srd_srd_2024_greatclub', 'srd_srd_2024_greatsword', 'srd_srd_2024_halberd', 'srd_srd_2024_hand_crossbow', 'srd_srd_2024_handaxe', 'srd_srd_2024_heavy_crossbow', 'srd_srd_2024_javelin', 'srd_srd_2024_lance', 'srd_srd_2024_light_crossbow', 'srd_srd_2024_light_hammer', 'srd_srd_2024_longbow', 'srd_srd_2024_longsword', 'srd_srd_2024_mace', 'srd_srd_2024_maul', 'srd_srd_2024_morningstar', 'srd_srd_2024_musket', 'srd_srd_2024_pike', 'srd_srd_2024_pistol', 'srd_srd_2024_quarterstaff', 'srd_srd_2024_rapier', 'srd_srd_2024_scimitar', 'srd_srd_2024_shortbow', 'srd_srd_2024_shortsword', 'srd_srd_2024_sickle', 'srd_srd_2024_sling', 'srd_srd_2024_spear', 'srd_srd_2024_trident', 'srd_srd_2024_war_pick', 'srd_srd_2024_warhammer', 'srd_srd_2024_whip']), ('srd_a5e_weapon_1', array['srd_srd_battleaxe', 'srd_srd_blowgun', 'srd_srd_club', 'srd_srd_crossbow_hand', 'srd_srd_crossbow_heavy', 'srd_srd_crossbow_light', 'srd_srd_dagger', 'srd_srd_dart', 'srd_srd_flail', 'srd_srd_glaive', 'srd_srd_greataxe', 'srd_srd_greatclub', 'srd_srd_greatsword', 'srd_srd_halberd', 'srd_srd_handaxe', 'srd_srd_javelin', 'srd_srd_lance', 'srd_srd_light_hammer', 'srd_srd_longbow', 'srd_srd_longsword', 'srd_srd_mace', 'srd_srd_maul', 'srd_srd_morningstar', 'srd_srd_net', 'srd_srd_pike', 'srd_srd_quarterstaff', 'srd_srd_rapier', 'srd_srd_scimitar', 'srd_srd_shortbow', 'srd_srd_shortsword', 'srd_srd_sickle', 'srd_srd_sling', 'srd_srd_spear', 'srd_srd_trident', 'srd_srd_war_pick', 'srd_srd_warhammer', 'srd_srd_whip'])) v(id, bases)
      join public.library_items w on w.id = any (v.bases)
     group by v.id
  ) b
 where l.id = b.id or (b.id = 'srd_a5e_weapon_1' and l.id in ('srd_a5e_weapon_2', 'srd_a5e_weapon_3'));

-- ── Everything that names a member names the entry on its base ───────────────
-- `ref` is the entry on its base. `open` is what a list that may leave the base to chance (a loot or roll table) names.
create temporary table fold_refs on commit drop as
select f.old, f.entry, case when e.on_bases then f.base end as base,
       f.entry || case when e.on_bases then '@' || f.base else '' end as ref, f.entry || case when e.on_bases then '@' || f.base else '' end as open
  from fold_map f join fold_entries e using (entry);
-- An entry that was there already and now comes on bases: what holds it has none yet, and a copy of that row would be refused.
insert into fold_refs (old, entry, base, ref, open)
select l.id, l.id, b.item, l.id || '@' || b.item, l.id
  from public.library_items l
 cross join lateral (
   select x ->> 'item' as item from jsonb_array_elements(l.bases -> 'items') x
    order by (x ->> 'item' like '%longsword') desc, (x ->> 'item' like '%breastplate') desc, x ->> 'item' limit 1
 ) b
 where l.bases is not null;
alter table fold_refs add primary key (old);

-- These refuse a change to what was handed out, asked or sent. A row's item is renamed here, not changed.
alter table public.loot_placements disable trigger validate_loot_placement;
alter table public.table_questions disable trigger table_questions_guard;
alter table public.crafting_inventions disable trigger crafting_inventions_freeze_draft;

-- Two old rows can land on one entry and base; a shop and a species list it once.
delete from public.store_items s
 using (select t.id, row_number() over (partition by t.location_id, r.entry, r.base order by t.sort_order, t.created_at, t.id) as n
          from public.store_items t join fold_refs r on r.old = t.library_item_id) twice
 where twice.id = s.id and twice.n > 1;
delete from public.campaign_species_yields s
 using (select t.id, row_number() over (partition by t.species_id, r.entry, r.base order by t.sort_order, t.created_at, t.id) as n
          from public.campaign_species_yields t join fold_refs r on r.old = t.library_item_id) twice
 where twice.id = s.id and twice.n > 1;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['party_inventory', 'npc_inventory', 'store_items', 'loot_placements', 'crafting_recipe_outputs', 'crafting_recipe_ingredients', 'campaign_species_yields'] loop
    -- An ingredient without a base means any base will do, so an entry's own ingredient rows stay open.
    execute format('update public.%I t set library_item_id = r.entry, base_library_item_id = r.base from fold_refs r where t.library_item_id = r.old and (r.old <> r.entry or %L <> ''crafting_recipe_ingredients'')', v_table, v_table);
  end loop;
end;
$$;

update public.encounters t
   set item_ids = (select array_agg(coalesce(r.ref, i.id) order by i.n) from unnest(t.item_ids) with ordinality as i(id, n) left join fold_refs r on r.old = i.id)
 where t.item_ids && (select array_agg(old) from fold_refs);
-- A mastery is of a kind of weapon: the base is the kind.
update public.party_members t
   set weapon_masteries = (select array_agg(distinct coalesce(f.base, i.id)) from unnest(t.weapon_masteries) as i(id) left join fold_map f on f.old = i.id)
 where t.weapon_masteries && (select array_agg(old) from fold_map);
update public.downtime_outcomes t set reward_id = r.ref from fold_refs r where t.reward_id = r.old;
update public.downtime_deck_backs t set reward_id = r.ref from fold_refs r where t.reward_id = r.old;

-- References inside documents. A `library_item_id` key names the entry, with its base in `base_library_item_id` beside it; any other
-- string that is exactly a member's id is a reference to an item ("entry@base").
create function pg_temp.fold_json(p jsonb, p_open boolean) returns jsonb language plpgsql stable as $$
declare
  v jsonb;
  r fold_refs%rowtype;
begin
  case jsonb_typeof(p)
    when 'string' then
      select * into r from fold_refs f where f.old = p #>> '{}';
      return case when found then to_jsonb(case when p_open then r.open else r.ref end) else p end;
    when 'array' then
      select coalesce(jsonb_agg(pg_temp.fold_json(e.value, p_open) order by e.n), '[]') into v from jsonb_array_elements(p) with ordinality as e(value, n);
      return v;
    when 'object' then
      select coalesce(jsonb_object_agg(coalesce(f.ref, e.key), case when e.key = 'library_item_id' then e.value else pg_temp.fold_json(e.value, p_open) end), '{}') into v
        from jsonb_each(p) e left join fold_refs f on f.old = e.key;
      if jsonb_typeof(p -> 'library_item_id') = 'string' then
        select * into r from fold_refs f where f.old = p ->> 'library_item_id';
        if found then
          v := v || jsonb_build_object('library_item_id', r.entry) || case when r.base is null then '{}'::jsonb else jsonb_build_object('base_library_item_id', r.base) end;
        end if;
      end if;
      return v;
    else
      return p;
  end case;
end;
$$;
do $$
declare
  v_spot text[];
begin
  foreach v_spot slice 1 in array array[['roll_tables', 'entries', 'open'], ['library_roll_tables', 'entries', 'open'], ['loot_tables', 'entries', 'open'],
      ['table_questions', 'options', ''], ['campaign_messages', 'metadata', ''], ['loot_placements', 'payload', ''], ['scriptorium_chapters', 'content', ''],
      ['crafting_inventions', 'bench', ''], ['crafting_inventions', 'draft', ''], ['items', 'bundle_items', ''], ['library_items', 'bundle_items', '']] loop
    execute format('update public.%1$I set %2$I = pg_temp.fold_json(%2$I, %3$L) where %2$I::text ~ ''"srd_'' and %2$I is distinct from pg_temp.fold_json(%2$I, %3$L)',
      v_spot[1], v_spot[2], v_spot[3] = 'open');
  end loop;
end;
$$;

alter table public.loot_placements enable trigger validate_loot_placement;
alter table public.table_questions enable trigger table_questions_guard;
alter table public.crafting_inventions enable trigger crafting_inventions_freeze_draft;

-- Their search vectors go with them (on delete cascade); the entries' are written by the embed pass after release.
delete from public.library_items l using fold_map f where l.id = f.old;
