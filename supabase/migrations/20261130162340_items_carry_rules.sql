-- #911 wave 5b: items carry their rules as data. `armor_class` text goes.
--
-- Where does this fact live today? As formatted text on the row ("14 + Dex modifier (max 2)"), in tables in the code keyed
-- by item name (the armour the library lists without a value, the rings and cloaks that add to armour class and saves), and
-- in prose nobody read: some seventy library armours state a "+1 bonus to AC" that never counted, and a shield reading
-- "11 + Dex modifier +2" gave +11.
-- Why can no existing table hold it? One does: two fields on the item's own row. `armor` is the mundane piece, structured;
-- `mechanics.passive` is the engine's vocabulary, the same as a feature row's. No new table.
-- What does it replace? `items.armor_class` and `library_items.armor_class`, dropped below with every reader; the tables in
-- `src/rules/armorClass.ts`.
--
-- A magic bonus is an effect on top of the mundane piece, so an unidentified +1 chain mail looks and counts as chain mail.
-- Nothing at run time reads an item's words or name. This file reads them, once.

alter table public.items add column armor jsonb, add column mechanics jsonb not null default '{}'::jsonb;
alter table public.library_items add column armor jsonb, add column mechanics jsonb not null default '{}'::jsonb;
alter table public.items add constraint items_armor_object check (armor is null or jsonb_typeof(armor) = 'object'),
  add constraint items_mechanics_object check (jsonb_typeof(mechanics) = 'object');
alter table public.library_items add constraint library_items_armor_object check (armor is null or jsonb_typeof(armor) = 'object'),
  add constraint library_items_mechanics_object check (jsonb_typeof(mechanics) = 'object');
comment on column public.items.armor is
  'The mundane armour or shield this is: {kind: body, category, base, dex, strength?, stealth_disadvantage?} or {kind: shield, bonus} (src/types/itemRules.types.ts). Magic is in mechanics.';
comment on column public.items.mechanics is
  '{passive: [...]}: what it does while worn (and attuned, where an effect asks it), in the engine''s vocabulary. A player''s vault read leaves it out until every copy they carry is identified; that keeps the sheet honest and is no secret for a copy of a library item, whose row everyone may read.';
comment on column public.library_items.armor is 'See items.armor.';
comment on column public.library_items.mechanics is 'See items.mechanics.';

-- ── 1. The text, once ───────────────────────────────────────────────────────────────────────────────────────────────

-- N of a "+N" armour: the leading "+N (...)" form of the text, else "+N" in the name (the text is then the total).
create function pg_temp.armor_bonus(t text, nm text) returns integer language sql immutable as $$
  select coalesce((regexp_match(t, '^\s*\+(\d+)\s*\((.*)\)\s*$'))[1]::integer, (regexp_match(nm, '\+\s*(\d)\y'))[1]::integer, 0);
$$;
create function pg_temp.bonus_mechanics(n integer) returns jsonb language sql immutable as $$
  select case when n > 0 then jsonb_build_object('passive', jsonb_build_array(jsonb_build_object('kind', 'ac_bonus',
           'add', jsonb_build_array(jsonb_build_object('kind', 'flat', 'value', n))))) else '{}'::jsonb end;
$$;
-- No Dex in the text is heavy armour, a capped one medium, a full one light.
create function pg_temp.body_armor(t text, nm text) returns jsonb language sql immutable as $$
  with p as (
    select coalesce((regexp_match(t, '^\s*\+(\d+)\s*\((.*)\)\s*$'))[2], t) as body,
           t ~ '^\s*\+(\d+)\s*\((.*)\)\s*$' as prefixed, pg_temp.armor_bonus(t, nm) as n
  ), q as (select *, (regexp_match(body, '^\s*(\d+)'))[1]::integer as head from p)
  select case when head is null then null else jsonb_build_object('kind', 'body',
    'category', case when body !~* 'dex' then 'heavy' when body ~* 'max\s*\d+' then 'medium' else 'light' end,
    'base', head - case when prefixed then 0 else n end,
    'dex', case when body !~* 'dex' then to_jsonb('none'::text)
                when body ~* 'max\s*\d+' then to_jsonb((regexp_match(body, 'max\s*(\d+)', 'i'))[1]::integer)
                else to_jsonb('full'::text) end) end
  from q;
$$;
-- A shield's leading number and Dex are the base it is added to (the maintainer, 30 Nov 2026): only the trailing "+N"
-- counts, else a bare number, else a shield's ordinary 2. A "+N" in the name is the magic on top.
create function pg_temp.shield_armor(t text, nm text) returns jsonb language sql immutable as $$
  with r as (
    select coalesce((regexp_match(t, '\+\s*(\d+)\s*$'))[1]::integer, (regexp_match(t, '^\s*(\d+)\s*$'))[1]::integer) as written,
           coalesce((regexp_match(nm, '\+\s*(\d)\y'))[1]::integer, 0) as magic)
  select jsonb_build_object('kind', 'shield', 'bonus', case when written is null then 2 else greatest(written - magic, 0) end) from r;
$$;

update public.items set
  armor = case item_type when 'armor' then pg_temp.body_armor(armor_class, name) when 'shield' then pg_temp.shield_armor(armor_class, name) end,
  mechanics = case
    when item_type = 'armor' and pg_temp.body_armor(armor_class, name) is not null then pg_temp.bonus_mechanics(pg_temp.armor_bonus(armor_class, name))
    when item_type = 'shield' then pg_temp.bonus_mechanics(coalesce((regexp_match(name, '\+\s*(\d)\y'))[1]::integer, 0))
    else '{}'::jsonb end
 where item_type in ('armor', 'shield');
update public.library_items set
  armor = case item_type when 'armor' then pg_temp.body_armor(armor_class, name) when 'shield' then pg_temp.shield_armor(armor_class, name) end,
  mechanics = case
    when item_type = 'armor' and pg_temp.body_armor(armor_class, name) is not null then pg_temp.bonus_mechanics(pg_temp.armor_bonus(armor_class, name))
    when item_type = 'shield' then pg_temp.bonus_mechanics(coalesce((regexp_match(name, '\+\s*(\d)\y'))[1]::integer, 0))
    else '{}'::jsonb end
 where item_type in ('armor', 'shield');
-- A mount's armour is not worn by a character.
update public.library_items set armor = null, mechanics = '{}'::jsonb where item_type = 'armor' and name ~* 'barding';

-- What the import wrote, for the rows above: a refresh may still fill Strength and Stealth on them, and never undoes what
-- the sections below set.
update public.library_items
   set provenance = provenance || jsonb_build_object('imported', coalesce(provenance -> 'imported', '{}'::jsonb)
         || jsonb_build_object('armor', armor, 'mechanics', mechanics))
 where item_type in ('armor', 'shield') and provenance ->> 'provider' = 'open5e-v2';

-- ── 2. Library armour that had no value: its type's, and its magic on top ─────────────────────────────────────────────
-- Read row by row on 30 Nov 2026. Rows that name a whole family ("Bloodprice Armor", beside Bloodprice Breastplate,
-- Bloodprice Plate and so on) have no one type and stay without.
create temp table conv_armor (id text primary key, armor jsonb not null, mechanics jsonb not null, item_type text);
insert into conv_armor (id, armor, mechanics, item_type) values
  ('srd_vom_breastplate_of_warding_1', '{"kind":"body","category":"medium","base":14,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_breastplate_of_warding_2', '{"kind":"body","category":"medium","base":14,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_breastplate_of_warding_3', '{"kind":"body","category":"medium","base":14,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_chain_mail_of_warding_1', '{"kind":"body","category":"heavy","base":16,"dex":"none","strength":13,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_chain_mail_of_warding_2', '{"kind":"body","category":"heavy","base":16,"dex":"none","strength":13,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_chain_mail_of_warding_3', '{"kind":"body","category":"heavy","base":16,"dex":"none","strength":13,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_chain_shirt_of_warding_1', '{"kind":"body","category":"medium","base":13,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_chain_shirt_of_warding_2', '{"kind":"body","category":"medium","base":13,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_chain_shirt_of_warding_3', '{"kind":"body","category":"medium","base":13,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_half_plate_of_warding_1', '{"kind":"body","category":"medium","base":15,"dex":2,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_half_plate_of_warding_2', '{"kind":"body","category":"medium","base":15,"dex":2,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_half_plate_of_warding_3', '{"kind":"body","category":"medium","base":15,"dex":2,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_hide_armor_of_warding_1', '{"kind":"body","category":"medium","base":12,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_hide_armor_of_warding_2', '{"kind":"body","category":"medium","base":12,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_hide_armor_of_warding_3', '{"kind":"body","category":"medium","base":12,"dex":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_leather_armor_of_warding_1', '{"kind":"body","category":"light","base":11,"dex":"full"}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_leather_armor_of_warding_2', '{"kind":"body","category":"light","base":11,"dex":"full"}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_leather_armor_of_warding_3', '{"kind":"body","category":"light","base":11,"dex":"full"}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_padded_armor_of_warding_1', '{"kind":"body","category":"light","base":11,"dex":"full","stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_padded_armor_of_warding_2', '{"kind":"body","category":"light","base":11,"dex":"full","stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_padded_armor_of_warding_3', '{"kind":"body","category":"light","base":11,"dex":"full","stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_plate_of_warding_1', '{"kind":"body","category":"heavy","base":18,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_plate_of_warding_2', '{"kind":"body","category":"heavy","base":18,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_plate_of_warding_3', '{"kind":"body","category":"heavy","base":18,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_ring_mail_of_warding_1', '{"kind":"body","category":"heavy","base":14,"dex":"none","stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_ring_mail_of_warding_2', '{"kind":"body","category":"heavy","base":14,"dex":"none","stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_ring_mail_of_warding_3', '{"kind":"body","category":"heavy","base":14,"dex":"none","stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_scale_mail_of_warding_1', '{"kind":"body","category":"medium","base":14,"dex":2,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_scale_mail_of_warding_2', '{"kind":"body","category":"medium","base":14,"dex":2,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_scale_mail_of_warding_3', '{"kind":"body","category":"medium","base":14,"dex":2,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_splint_of_warding_1', '{"kind":"body","category":"heavy","base":17,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_splint_of_warding_2', '{"kind":"body","category":"heavy","base":17,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_splint_of_warding_3', '{"kind":"body","category":"heavy","base":17,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_studded_leather_of_warding_1', '{"kind":"body","category":"light","base":12,"dex":"full"}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_studded_leather_of_warding_2', '{"kind":"body","category":"light","base":12,"dex":"full"}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_studded_leather_of_warding_3', '{"kind":"body","category":"light","base":12,"dex":"full"}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_breastplate', '{"kind":"body","category":"medium","base":14,"dex":3}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_chain_mail', '{"kind":"body","category":"heavy","base":16,"dex":1,"strength":13,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_chain_shirt', '{"kind":"body","category":"medium","base":13,"dex":3}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_half_plate', '{"kind":"body","category":"medium","base":15,"dex":3,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_hide', '{"kind":"body","category":"medium","base":12,"dex":3}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_plate', '{"kind":"body","category":"heavy","base":18,"dex":1,"strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_ring_mail', '{"kind":"body","category":"heavy","base":14,"dex":1,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_scale_mail', '{"kind":"body","category":"medium","base":14,"dex":3,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_agile_splint', '{"kind":"body","category":"heavy","base":17,"dex":1,"strength":15,"stealth_disadvantage":true}'::jsonb, '{}'::jsonb, null::text),
  ('srd_srd_2024_armor_of_invulnerability', '{"kind":"body","category":"heavy","base":18,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{"passive":[{"kind":"defense","level":"resistance","damage_types":["bludgeoning","piercing","slashing"],"when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_a5e_armored_corset', '{"kind":"body","category":"light","base":14,"dex":2}'::jsonb, '{"passive":[{"kind":"d20_mode","test":{"roll":"check","skills":["acrobatics"]},"mode":"disadvantage"}]}'::jsonb, null::text),
  ('srd_a5e_celestial_aegis', '{"kind":"body","category":"heavy","base":18,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}],"when":{"attuned":true}},{"kind":"size","purpose":"carry","steps":1,"when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_a5e_infernal_carapace', '{"kind":"body","category":"heavy","base":18,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}],"when":{"attuned":true}},{"kind":"size","purpose":"carry","steps":1,"when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_a5e_coat_of_padarn_beisrudd', '{"kind":"body","category":"medium","base":13,"dex":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":4}],"when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_srd_2024_dragon_scale_mail', '{"kind":"body","category":"medium","base":14,"dex":2,"stealth_disadvantage":true}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}],"when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_a5e_frost_giant_s_plate', '{"kind":"body","category":"heavy","base":18,"dex":"none","strength":15,"stealth_disadvantage":true}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}]},{"kind":"defense","level":"resistance","damage_types":["cold"]}]}'::jsonb, null::text),
  ('srd_a5e_glamoured_padded_leather', '{"kind":"body","category":"light","base":11,"dex":"full"}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_srd_2024_glamoured_studded_leather', '{"kind":"body","category":"light","base":12,"dex":"full"}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_a5e_golden_chain_shirt', '{"kind":"body","category":"medium","base":14,"dex":"full"}'::jsonb, '{"passive":[{"kind":"d20_mode","test":{"roll":"save","abilities":["str"]},"mode":"advantage","when":{"attuned":true}},{"kind":"d20_mode","test":{"roll":"check","abilities":["str"]},"mode":"advantage","when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_a5e_osseous_plate', '{"kind":"body","category":"medium","base":16,"dex":"none","strength":13}'::jsonb, '{"passive":[{"kind":"defense","level":"resistance","damage_types":["poison","necrotic"],"when":{"attuned":true}},{"kind":"defense","level":"vulnerability","damage_types":["bludgeoning"],"when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_a5e_tailored_suit_of_armor', '{"kind":"body","category":"light","base":11,"dex":"full"}'::jsonb, '{}'::jsonb, null::text),
  ('srd_a5e_shield_1', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, 'shield'),
  ('srd_a5e_shield_2', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}]}]}'::jsonb, 'shield'),
  ('srd_a5e_shield_3', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":3}]}]}'::jsonb, 'shield'),
  ('srd_a5e_aegis_of_the_eternal_moon', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}],"when":{"attuned":true}}]}'::jsonb, 'shield'),
  ('srd_a5e_green_scale_shield', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"defense","level":"resistance","damage_types":["poison"]}]}'::jsonb, 'shield'),
  ('srd_a5e_mirror_shield', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"defense","level":"resistance","damage_types":["radiant"],"when":{"attuned":true}}]}'::jsonb, 'shield'),
  ('srd_vom_brazen_bulwark', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_vom_grasping_shield', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_vom_grim_escutcheon', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}],"when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_vom_shield_of_gnawing', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_vom_shield_of_missile_reversal', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_vom_verses_of_vengeance', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_vom_void_touched_buckler', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}]}]}'::jsonb, null::text),
  ('srd_vom_zephyr_shield', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}]}]}'::jsonb, null::text),
  ('srd_vom_tarian_graddfeydd_ddraig', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}]}]}'::jsonb, null::text),
  ('srd_srd_arrow_catching_shield', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_srd_2024_arrow_catching_shield', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_srd_spellguard_shield', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage","when":{"attuned":true}},{"kind":"d20_mode","side":"against","test":{"roll":"attack","with":"spell"},"mode":"disadvantage","when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_srd_2024_spellguard_shield', '{"kind":"shield","bonus":2}'::jsonb, '{"passive":[{"kind":"d20_mode","test":{"roll":"save","against":["magic"]},"mode":"advantage","when":{"attuned":true}},{"kind":"d20_mode","side":"against","test":{"roll":"attack","with":"spell"},"mode":"disadvantage","when":{"attuned":true}}]}'::jsonb, null::text),
  ('srd_vom_adamantine_spearbiter', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_srd_animated_shield', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_srd_2024_animated_shield', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_crusaders_shield', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_goblin_shield', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_srd_shield_of_missile_attraction', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_srd_2024_shield_of_missile_attraction', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_shield_of_the_fallen', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text),
  ('srd_vom_spearbiter', '{"kind":"shield","bonus":2}'::jsonb, '{}'::jsonb, null::text);
update public.library_items li
   set armor = c.armor, mechanics = c.mechanics, item_type = coalesce(c.item_type, li.item_type)
  from conv_armor c where li.id = c.id;

-- A bonus the armour's own words state, which the stored number never included (checked row by row: every one held the bare
-- armour). "against" is a bonus against one kind of foe, not armour class; a name with its own "+N" is done above.
update public.library_items li
   set mechanics = jsonb_build_object('passive', coalesce(li.mechanics -> 'passive', '[]'::jsonb) || jsonb_build_array(
         jsonb_build_object('kind', 'ac_bonus', 'add', jsonb_build_array(jsonb_build_object('kind', 'flat',
           'value', (regexp_match(li.description, '\+([123]) bonus to (?:your )?(?:AC|Armor Class)(?! against)', 'i'))[1]::integer)))
         || case when li.requires_attunement then '{"when":{"attuned":true}}'::jsonb else '{}'::jsonb end))
 where li.item_type = 'armor' and li.armor is not null and li.armor_class is not null
   and li.name !~ '\(\+\d\)' and li.name !~* 'barding'
   and li.description ~* '\+[123] bonus to (your )?(AC|Armor Class)(?! against)';

-- ── 3. Strength and Stealth of the standard armours ─────────────────────────────────────────────────────────────────
-- By the armour a library row is made of, which its name states; the books' own exceptions (mithral, muffled) have neither.
update public.library_items li
   set armor = li.armor
     || case when s.strength is null or li.name ~* 'mithral' then '{}'::jsonb else jsonb_build_object('strength', s.strength) end
     || case when s.noisy and li.name !~* 'mithral|muffled' then '{"stealth_disadvantage":true}'::jsonb else '{}'::jsonb end
  from (values
      ('padded', 'light', 11, null::integer, true), ('scale.?mail', 'medium', 14, null, true), ('half.?plate', 'medium', 15, null, true),
      ('ring.?mail', 'heavy', 14, null, true), ('chain.?mail', 'heavy', 16, 13, true), ('splint', 'heavy', 17, 15, true),
      ('plate', 'heavy', 18, 15, true)) as s(word, category, base, strength, noisy)
 where li.item_type = 'armor' and li.armor ->> 'kind' = 'body' and li.id not in (select id from conv_armor)
   and li.name ~* s.word and li.armor ->> 'category' = s.category and (li.armor ->> 'base')::integer = s.base;

-- ── 4. Gear that did something by its name ──────────────────────────────────────────────────────────────────────────
-- The tables in the code matched the conceptual key, else the name; this is their last reading. Homebrew rows are the copies
-- a DM customised, so they keep what the sheet already gave them.
create function pg_temp.item_key(conceptual_key text, nm text) returns text language sql immutable as $$
  select coalesce(conceptual_key, trim(both '_' from regexp_replace(regexp_replace(lower(nm), '\+\d+', '', 'g'), '[^a-z0-9]+', '_', 'g')));
$$;
create temp table conv_gear (key text primary key, passive jsonb not null);
insert into conv_gear (key, passive) values
  ('ring_of_protection', '[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}],"when":{"attuned":true}},{"kind":"d20_bonus","test":{"roll":"save"},"add":[{"kind":"flat","value":1}],"when":{"attuned":true}}]'),
  ('cloak_of_protection', '[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}],"when":{"attuned":true}},{"kind":"d20_bonus","test":{"roll":"save"},"add":[{"kind":"flat","value":1}],"when":{"attuned":true}}]'),
  ('staff_of_power', '[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}],"when":{"attuned":true}},{"kind":"d20_bonus","test":{"roll":"save"},"add":[{"kind":"flat","value":2}],"when":{"attuned":true}}]'),
  ('bracers_of_defense', '[{"kind":"ac_bonus","add":[{"kind":"flat","value":2}],"when":{"attuned":true,"armor":"none","shield":false}}]'),
  ('ioun_stone_protection', '[{"kind":"ac_bonus","add":[{"kind":"flat","value":1}],"when":{"attuned":true,"equipped":false}}]'),
  ('robe_of_the_archmagi', '[{"kind":"ac_base","label":"Robe of the Archmagi","base":15,"add":[{"kind":"ability","ability":"dex"}],"allows_shield":true,"when":{"armor":"none","attuned":true}}]');
update public.items i set mechanics = jsonb_build_object('passive', g.passive)
  from conv_gear g where pg_temp.item_key(i.conceptual_key, i.name) = g.key and i.mechanics = '{}'::jsonb;
update public.library_items i set mechanics = jsonb_build_object('passive', g.passive)
  from conv_gear g where pg_temp.item_key(i.conceptual_key, i.name) = g.key and i.mechanics = '{}'::jsonb;

-- The paper doll draws robes by a tag now, not by the name.
update public.items set tags = array_append(tags, 'robes')
 where item_type in ('wondrous_item', 'gear') and name ~* '\y(robes?|vestments?)\y' and not ('robes' = any(coalesce(tags, '{}')));
update public.library_items set tags = array_append(tags, 'robes')
 where item_type in ('wondrous_item', 'gear') and name ~* '\y(robes?|vestments?)\y' and not ('robes' = any(coalesce(tags, '{}')));

-- ── 5. Work in flight ───────────────────────────────────────────────────────────────────────────────────────────────
-- A document import waiting for review keeps the printed armour under the name the importer reads now.
update public.document_imports d
   set extracted = jsonb_set(d.extracted, '{items}', (
     select jsonb_agg(case when jsonb_typeof(e.item) = 'object' and e.item ? 'armor_class'
                           then (e.item - 'armor_class') || jsonb_build_object('armor_text', e.item -> 'armor_class') else e.item end order by e.ord)
       from jsonb_array_elements(d.extracted -> 'items') with ordinality as e(item, ord)))
 where jsonb_typeof(d.extracted -> 'items') = 'array' and jsonb_array_length(d.extracted -> 'items') > 0;

-- ── 6. Readers and writers ──────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  v_def text;
  v_before text;
begin
  -- What a player may see of an item. Its magic is withheld until every copy they hold is identified, and so is the copy of it
  -- an import keeps in `provenance`.
  v_def := pg_get_functiondef('public.get_player_visible_items(uuid)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def, E'    i.armor_class,\n', '');
  v_def := replace(v_def, E'    i.provenance,\n', E'    i.provenance - ''imported'',\n');
  v_def := replace(v_def, E'    i.content_updated_at\n  from items i',
    E'    i.content_updated_at,\n    i.armor,\n    case when v.item_id is not null and not v.all_identified then ''{}''::jsonb else i.mechanics end\n  from items i');
  if v_def = v_before or v_def ~ 'armor_class' or v_def !~ 'i\.mechanics' or v_def !~ 'imported' then
    raise exception 'get_player_visible_items was not as this migration expected it';
  end if;
  alter table public.items drop column armor_class;
  alter table public.library_items drop column armor_class;
  execute v_def;

  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'browse_items';
  v_before := v_def;
  v_def := replace(replace(replace(v_def, 'i.armor_class', 'i.armor'), 'l.armor_class', 'l.armor'), '''armor_class'', armor_class', '''armor'', armor');
  if v_def = v_before or v_def ~ 'armor_class' then
    raise exception 'browse_items was not as this migration expected it';
  end if;
  execute v_def;

  v_def := pg_get_functiondef('private.materialise_crafting_invention(uuid)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def, 'v_new ->> ''armor_class''',
    'case when jsonb_typeof(v_new -> ''armor'') = ''object'' then v_new -> ''armor'' end, case when jsonb_typeof(v_new -> ''passive'') = ''array'' and jsonb_array_length(v_new -> ''passive'') > 0 then jsonb_build_object(''passive'', v_new -> ''passive'') else ''{}''::jsonb end');
  v_def := regexp_replace(v_def, '\yarmor_class\y', 'armor, mechanics');
  if v_def = v_before or v_def ~ 'armor_class' or v_def !~ 'armor, mechanics' then
    raise exception 'materialise_crafting_invention was not as this migration expected it';
  end if;
  execute v_def;
end;
$$;

update public.ai_system_prompts
   set content = replace(content, '  "armor_class": "string or null",', E'  "armor": "object or null, see the armour and magic rules below",\n  "effects": "array of passive effect objects, see the armour and magic rules below",')
 where generator_type = 'item';
update public.ai_system_prompts
   set content = replace(content, '"armor_class": null', '"armor": null')
     || E'\n- "armor" is null, or {"kind":"body","category":"light|medium|heavy","base":N,"dex":"full" or "none" or a number} or {"kind":"shield","bonus":N}. The base is at most 18 and the item_type is "armor" or "shield" to match. A magic bonus goes in "mechanics" as ac_bonus, never in "armor".'
 where content like '%"armor_class": null, "properties"%';

drop table conv_armor;
drop table conv_gear;
drop function pg_temp.armor_bonus(text, text);
drop function pg_temp.bonus_mechanics(integer);
drop function pg_temp.body_armor(text, text);
drop function pg_temp.shield_armor(text, text);
drop function pg_temp.item_key(text, text);
