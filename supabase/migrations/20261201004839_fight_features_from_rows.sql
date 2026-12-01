-- #911 wave 8: what a character does in a fight is on the features it holds.
--
-- Where does this fact live today? In code, by class, subclass and feature name (Extra Attack by "barbarian" and "fighter", Sneak
--   Attack and Rage by catalogue key), and in the catalogue that seeds these rows.
-- Why can no existing table hold it? One does: the rows' own `mechanics`. No new table and no new column.
-- What does it replace? The name tables in `src/rules/fight/allies/features.ts`, removed in the same change.
--
-- Generated from the catalogue: one field of one row each, set only where the row still holds the value the catalogue had before
-- (or none), so a row edited since is left alone. A row that is not there is skipped and reported. The catalogue and the rows
-- say the same afterwards, so the importer changes nothing back.

create temp table fight_rows (rec text, rs text, field text, was jsonb, now jsonb);
insert into fight_rows values
  ('srd_barbarian_rage', '2014', 'toggle', '{"key":"rage","label":"Rage","spends":{"key":"rage_uses","amount":1},"ends_on":"short_rest"}'::jsonb, '{"key":"rage","label":"Rage","spends":{"key":"rage_uses","amount":1},"ends_on":"short_rest","condition":"Raging"}'::jsonb),
  ('srd_barbarian_rage', '2014', 'riders', '[{"label":"Rage","dice":{"kind":"scaling"},"applies_to":"melee_strength","once_per_turn":false,"requires_toggle":"rage"}]'::jsonb, '[{"label":"Rage","dice":{"kind":"scaling"},"applies_to":"melee_strength","once_per_turn":false,"auto":true,"requires_toggle":"rage"}]'::jsonb),
  ('srd_life-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"radiant","applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"radiant","applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('srd_barbarian_extra-attack', '2014', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd_fighter_extra-attack', '2014', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2,"11":3,"20":4}}]'::jsonb),
  ('srd_champion_improved-critical', '2014', 'passive', null::jsonb, '[{"kind":"crit_range","from":19,"with":["weapon"]}]'::jsonb),
  ('srd_champion_superior-critical', '2014', 'passive', null::jsonb, '[{"kind":"crit_range","from":18,"with":["weapon"]}]'::jsonb),
  ('srd_fighter_action-surge', '2014', 'effect', null::jsonb, '{"kind":"extra_action"}'::jsonb),
  ('srd_fighter_second-wind', '2014', 'effect', null::jsonb, '{"kind":"heal","dice":{"1":"1d10"},"add":[{"kind":"class_level"}]}'::jsonb),
  ('srd_monk_ki', '2014', 'actions', '[{"name":"Flurry of Blows","activation":"bonus_action","spends":{"key":"ki_points","amount":1}},{"name":"Patient Defense","activation":"bonus_action","spends":{"key":"ki_points","amount":1}},{"name":"Step of the Wind","activation":"bonus_action","spends":{"key":"ki_points","amount":1}}]'::jsonb, '[{"name":"Flurry of Blows","activation":"bonus_action","spends":{"key":"ki_points","amount":1},"effect":{"kind":"unarmed_strikes","count":{"2":2}}},{"name":"Patient Defense","activation":"bonus_action","spends":{"key":"ki_points","amount":1}},{"name":"Step of the Wind","activation":"bonus_action","spends":{"key":"ki_points","amount":1}}]'::jsonb),
  ('srd_monk_martial-arts', '2014', 'scaling', '{"label":"Martial Arts Die","values":{"1":"d4","5":"d6","11":"d8","17":"d10"}}'::jsonb, '{"label":"Martial Arts Die","values":{"1":"d4","5":"d6","11":"d8","17":"d10"},"use":"unarmed_die"}'::jsonb),
  ('srd_monk_martial-arts', '2014', 'actions', null::jsonb, '[{"name":"Martial Arts","activation":"bonus_action","effect":{"kind":"unarmed_strikes","count":{"1":1}}}]'::jsonb),
  ('srd_monk_extra-attack', '2014', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd_paladin_divine-smite', '2014', 'riders', '[{"label":"Divine Smite","dice":{"kind":"slot","base":"2d8","base_level":1,"per_level":"1d8","max_dice":5},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false,"cost":{"kind":"spell_slot"}},{"label":"Divine Smite (undead or fiend)","dice":{"kind":"fixed","expression":"1d8"},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false}]'::jsonb, '[{"label":"Divine Smite","dice":{"kind":"slot","base":"2d8","base_level":1,"per_level":"1d8","max_dice":5},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false,"cost":{"kind":"spell_slot"}},{"label":"Divine Smite (undead or fiend)","dice":{"kind":"fixed","expression":"1d8"},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false,"with":"Divine Smite","against":["fiend","undead"]}]'::jsonb),
  ('srd_paladin_extra-attack', '2014', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd_paladin_improved-divine-smite', '2014', 'riders', '[{"label":"Improved Divine Smite","dice":{"kind":"fixed","expression":"1d8"},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false}]'::jsonb, '[{"label":"Improved Divine Smite","dice":{"kind":"fixed","expression":"1d8"},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false,"auto":true}]'::jsonb),
  ('srd_ranger_extra-attack', '2014', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd_rogue_sneak-attack', '2014', 'riders', '[{"label":"Sneak Attack","dice":{"kind":"scaling"},"applies_to":"finesse_or_ranged","once_per_turn":true}]'::jsonb, '[{"label":"Sneak Attack","dice":{"kind":"scaling"},"applies_to":"finesse_or_ranged","once_per_turn":true,"auto":true,"needs":"advantage_or_adjacent_ally"}]'::jsonb),
  ('srd-2024_barbarian_rage', '2024', 'riders', '[{"label":"Rage","dice":{"kind":"scaling"},"applies_to":"melee_strength","once_per_turn":false,"requires_toggle":"rage"},{"label":"Rage","dice":{"kind":"scaling"},"applies_to":"unarmed","once_per_turn":false,"requires_toggle":"rage"}]'::jsonb, '[{"label":"Rage","dice":{"kind":"scaling"},"applies_to":"melee_strength","once_per_turn":false,"auto":true,"requires_toggle":"rage"},{"label":"Rage","dice":{"kind":"scaling"},"applies_to":"unarmed","once_per_turn":false,"auto":true,"requires_toggle":"rage"}]'::jsonb),
  ('srd-2024_barbarian_rage', '2024', 'toggle', '{"key":"rage","label":"Rage","spends":{"key":"rage_uses","amount":1},"ends_on":"short_rest"}'::jsonb, '{"key":"rage","label":"Rage","spends":{"key":"rage_uses","amount":1},"ends_on":"short_rest","condition":"Raging"}'::jsonb),
  ('srd-2024_barbarian_extra-attack', '2024', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd-2024_fighter_extra-attack', '2024', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd-2024_fighter_two-extra-attacks', '2024', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"11":3}}]'::jsonb),
  ('srd-2024_fighter_three-extra-attacks', '2024', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"20":4}}]'::jsonb),
  ('srd-2024_fighter_champion_improved-critical', '2024', 'passive', null::jsonb, '[{"kind":"crit_range","from":19,"with":["weapon","unarmed"]}]'::jsonb),
  ('srd-2024_fighter_champion_superior-critical', '2024', 'passive', null::jsonb, '[{"kind":"crit_range","from":18,"with":["weapon","unarmed"]}]'::jsonb),
  ('srd-2024_fighter_second-wind', '2024', 'effect', null::jsonb, '{"kind":"heal","dice":{"1":"1d10"},"add":[{"kind":"class_level"}]}'::jsonb),
  ('srd-2024_fighter_action-surge', '2024', 'effect', null::jsonb, '{"kind":"extra_action"}'::jsonb),
  ('srd-2024_monk_martial-arts', '2024', 'scaling', '{"label":"Martial Arts Die","values":{"1":"1d6","5":"1d8","11":"1d10","17":"1d12"}}'::jsonb, '{"label":"Martial Arts Die","values":{"1":"1d6","5":"1d8","11":"1d10","17":"1d12"},"use":"unarmed_die"}'::jsonb),
  ('srd-2024_monk_martial-arts', '2024', 'actions', null::jsonb, '[{"name":"Martial Arts","activation":"bonus_action","effect":{"kind":"unarmed_strikes","count":{"1":1}}}]'::jsonb),
  ('srd-2024_monk_extra-attack', '2024', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd-2024_monk_monks-focus', '2024', 'actions', '[{"name":"Flurry of Blows","activation":"bonus_action","spends":{"key":"ki_points","amount":1}},{"name":"Patient Defense","activation":"bonus_action"},{"name":"Patient Defense (Focus)","activation":"bonus_action","spends":{"key":"ki_points","amount":1}},{"name":"Step of the Wind","activation":"bonus_action"},{"name":"Step of the Wind (Focus)","activation":"bonus_action","spends":{"key":"ki_points","amount":1}}]'::jsonb, '[{"name":"Flurry of Blows","activation":"bonus_action","spends":{"key":"ki_points","amount":1},"effect":{"kind":"unarmed_strikes","count":{"2":2,"10":3}}},{"name":"Patient Defense","activation":"bonus_action"},{"name":"Patient Defense (Focus)","activation":"bonus_action","spends":{"key":"ki_points","amount":1}},{"name":"Step of the Wind","activation":"bonus_action"},{"name":"Step of the Wind (Focus)","activation":"bonus_action","spends":{"key":"ki_points","amount":1}}]'::jsonb),
  ('srd-2024_paladin_extra-attack', '2024', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd-2024_ranger_extra-attack', '2024', 'passive', null::jsonb, '[{"kind":"attacks_per_action","count":{"5":2}}]'::jsonb),
  ('srd-2024_paladin_paladins-smite', '2024', 'uses', '{"key":"paladins_smite","label":"Paladin''s Smite","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false}'::jsonb, '{"key":"paladins_smite","label":"Paladin''s Smite","amount":{"kind":"fixed","value":1},"recharge":"long","pool":false,"free_spell":"srd_srd_2024_divine_smite"}'::jsonb),
  ('srd-2024_paladin_paladins-smite', '2024', 'riders', null::jsonb, '[{"label":"Divine Smite","dice":{"kind":"slot","base":"2d8","base_level":1,"per_level":"1d8","max_dice":5},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false,"cost":{"kind":"spell_slot"}},{"label":"Divine Smite (Fiend or Undead)","dice":{"kind":"fixed","expression":"1d8"},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false,"with":"Divine Smite","against":["fiend","undead"]}]'::jsonb),
  ('srd-2024_paladin_radiant-strikes', '2024', 'riders', null::jsonb, '[{"label":"Radiant Strikes","dice":{"kind":"fixed","expression":"1d8"},"damage_type":"radiant","applies_to":"melee_weapon","once_per_turn":false,"auto":true},{"label":"Radiant Strikes","dice":{"kind":"fixed","expression":"1d8"},"damage_type":"radiant","applies_to":"unarmed","once_per_turn":false,"auto":true}]'::jsonb),
  ('srd-2024_rogue_sneak-attack', '2024', 'riders', '[{"label":"Sneak Attack","dice":{"kind":"scaling"},"applies_to":"finesse_or_ranged","once_per_turn":true}]'::jsonb, '[{"label":"Sneak Attack","dice":{"kind":"scaling"},"applies_to":"finesse_or_ranged","once_per_turn":true,"auto":true,"needs":"advantage_or_adjacent_ally"}]'::jsonb),
  ('toh_path-of-the-herald_thunderous-oratory', '2014', 'riders', '[{"label":"Thunderous Oratory","dice":{"kind":"fixed","expression":"2d6"},"damage_type":"thunder","applies_to":"weapon","once_per_turn":false,"requires_toggle":"rage"}]'::jsonb, '[{"label":"Thunderous Oratory","dice":{"kind":"fixed","expression":"2d6"},"damage_type":"thunder","applies_to":"weapon","once_per_turn":false,"auto":true,"requires_toggle":"rage"}]'::jsonb),
  ('tdcs_path-of-the-juggernaut_demolishing-might', '2014', 'riders', '[{"label":"Demolishing Might (constructs)","dice":{"kind":"fixed","expression":"1d8"},"applies_to":"melee_weapon","once_per_turn":false}]'::jsonb, '[{"label":"Demolishing Might (constructs)","dice":{"kind":"fixed","expression":"1d8"},"applies_to":"melee_weapon","once_per_turn":false,"auto":true,"against":["construct"]}]'::jsonb),
  ('open5e_demise-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"necrotic","applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"necrotic","applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('toh_hunt-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('open5e_mischief-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"poison","applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"poison","applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('toh_portal-domain_transpositional-divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('toh_serpent-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"poison","applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"poison","applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('open5e_storm-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"thunder","applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"thunder","applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('toh_vermin-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"poison","applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"poison","applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('toh_wind-domain_divine-strike', '2014', 'riders', '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"thunder","applies_to":"weapon","once_per_turn":true}]'::jsonb, '[{"label":"Divine Strike","dice":{"kind":"scaling"},"damage_type":"thunder","applies_to":"weapon","once_per_turn":true,"auto":true}]'::jsonb),
  ('toh_circle-of-the-shapeless_ooze-form', '2014', 'riders', '[{"label":"Acid Weapons","dice":{"kind":"scaling"},"damage_type":"acid","applies_to":"melee_weapon","once_per_turn":false,"requires_toggle":"ooze_form"}]'::jsonb, '[{"label":"Acid Weapons","dice":{"kind":"scaling"},"damage_type":"acid","applies_to":"melee_weapon","once_per_turn":false,"auto":true,"requires_toggle":"ooze_form"}]'::jsonb),
  ('bfrd_metallurgist_heavy-hitter', '2014', 'riders', '[{"label":"Heavy Hitter","dice":{"kind":"scaling"},"damage_type":"force","applies_to":"weapon","once_per_turn":false}]'::jsonb, '[{"label":"Heavy Hitter","dice":{"kind":"scaling"},"damage_type":"force","applies_to":"weapon","once_per_turn":false,"auto":true}]'::jsonb),
  ('toh_oath-of-the-elements_elemental-strike', '2014', 'riders', '[{"label":"Elemental Strike","dice":{"kind":"flat","add":[{"kind":"ability","ability":"cha"}],"min":1},"applies_to":"weapon","once_per_turn":false,"requires_toggle":"elemental_strike"}]'::jsonb, '[{"label":"Elemental Strike","dice":{"kind":"flat","add":[{"kind":"ability","ability":"cha"}],"min":1},"applies_to":"weapon","once_per_turn":false,"auto":true,"requires_toggle":"elemental_strike"}]'::jsonb),
  ('toh_oath-of-the-elements_elemental-champion', '2014', 'riders', '[{"label":"Elemental Champion","dice":{"kind":"fixed","expression":"3d6"},"applies_to":"weapon","once_per_turn":false,"requires_toggle":"elemental_champion"}]'::jsonb, '[{"label":"Elemental Champion","dice":{"kind":"fixed","expression":"3d6"},"applies_to":"weapon","once_per_turn":false,"auto":true,"requires_toggle":"elemental_champion"}]'::jsonb),
  ('toh_oath-of-the-hearth_roaring-fire', '2014', 'riders', '[{"label":"Roaring Fire","dice":{"kind":"fixed","expression":"1d6"},"damage_type":"fire","applies_to":"weapon","once_per_turn":false,"requires_toggle":"roaring_fire"}]'::jsonb, '[{"label":"Roaring Fire","dice":{"kind":"fixed","expression":"1d6"},"damage_type":"fire","applies_to":"weapon","once_per_turn":false,"auto":true,"requires_toggle":"roaring_fire"}]'::jsonb),
  ('open5e_oathless-betrayer_aura-of-loathing', '2014', 'riders', '[{"label":"Aura of Loathing","dice":{"kind":"flat","add":[{"kind":"ability","ability":"cha"}],"min":1},"applies_to":"melee_weapon","once_per_turn":false}]'::jsonb, '[{"label":"Aura of Loathing","dice":{"kind":"flat","add":[{"kind":"ability","ability":"cha"}],"min":1},"applies_to":"melee_weapon","once_per_turn":false,"auto":true}]'::jsonb),
  ('toh_wasteland-strider_chaotic-strikes', '2014', 'riders', '[{"label":"Chaotic Strikes","dice":{"kind":"fixed","expression":"1d4"},"applies_to":"weapon","once_per_turn":false,"requires_toggle":"chaotic_strikes"}]'::jsonb, '[{"label":"Chaotic Strikes","dice":{"kind":"fixed","expression":"1d4"},"applies_to":"weapon","once_per_turn":false,"auto":true,"requires_toggle":"chaotic_strikes"}]'::jsonb);

-- Two archetype features with no record key, by id and name.
create temp table fight_ids (id uuid, name text, passive jsonb);
insert into fight_ids values
  ('72fa95c4-48f8-4465-97fb-04f568ff12d2', 'Extra Attack', '[{"kind":"attacks_per_action","count":{"5":2,"11":3}}]'),
  ('d9135c6f-2d0d-44be-b10e-108cd22e5992', 'My Claws Are Sharp', '[{"kind":"attacks_per_action","count":{"6":2}}]');

do $$
declare r record; v_n integer; v_done integer := 0; v_total integer;
begin
  select count(*) into v_total from fight_rows;
  -- One field at a time: two fields of one row would otherwise be one update that sees only the first.
  for r in select * from fight_rows loop
    update public.class_features cf
       set mechanics = cf.mechanics || jsonb_build_object(r.field, r.now)
     where cf.user_id is null and cf.source_record_key = r.rec and cf.ruleset = r.rs
       and (cf.mechanics -> r.field) is not distinct from r.was;
    get diagnostics v_n = row_count;
    v_done := v_done + v_n;
  end loop;
  raise notice 'fight_features_from_rows: % of % fields set', v_done, v_total;
end $$;

update public.class_features cf set mechanics = coalesce(cf.mechanics, '{}'::jsonb) || jsonb_build_object('passive', i.passive)
  from fight_ids i where cf.id = i.id and cf.name = i.name and cf.user_id is null and not coalesce(cf.mechanics ? 'passive', false);

drop table fight_rows;
drop table fight_ids;
