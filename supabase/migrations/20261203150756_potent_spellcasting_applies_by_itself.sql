-- Potent Spellcasting adds itself to every cantrip's damage, so its rider is `auto` (#1409).
--
-- One Fact, One Place: no table or column is added. Whether a rider applies by itself already lives in
-- class_features.mechanics -> riders[].auto ("applies by itself whenever what it states holds"). The feature adds a
-- modifier to the damage of a cantrip with no condition the table judges, so it is auto like Dueling's +2: the spell
-- damage picker starts it ticked, and the fight's server path adds it to an ally's cantrip as it does a raging
-- barbarian's +2. Same two official rows and the same guard as 20261203005807: the import baseline moves with the
-- value, and a row an admin has edited is left alone.
update public.class_features f
   set mechanics = v.mechanics,
       provenance = coalesce(f.provenance, '{}'::jsonb)
         || jsonb_build_object('imported', coalesce(f.provenance -> 'imported', '{}'::jsonb)
                                            || jsonb_build_object('mechanics', v.mechanics))
  from (values
    ('toh_cantrip-adept_potent-spellcasting', 'int'),
    ('toh_shadow-domain_potent-spellcasting', 'wis')
  ) as s(rec, ability),
  lateral (select jsonb_build_object('riders', jsonb_build_array(jsonb_build_object(
    'label', 'Potent Spellcasting (cantrips only)',
    'dice', jsonb_build_object('kind', 'flat', 'add', jsonb_build_array(jsonb_build_object('kind', 'ability', 'ability', s.ability))),
    'applies_to', 'cantrip',
    'once_per_turn', false,
    'auto', true
  ))) as mechanics) v
 where f.user_id is null
   and f.ruleset = '2014'
   and f.source_document_key = 'toh'
   and f.source_record_key = s.rec
   and f.mechanics = f.provenance -> 'imported' -> 'mechanics';
