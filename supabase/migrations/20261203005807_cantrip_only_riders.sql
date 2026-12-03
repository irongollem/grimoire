-- Potent Spellcasting's rider is for cantrips only, so it targets `cantrip`, not `spell` (#1296, review of #1408).
--
-- One Fact, One Place: no table or column is added. A rider's target already lives in
-- class_features.mechanics -> riders[].applies_to; this rewrites the value on the two official rows
-- whose feature adds a modifier to "any cleric/wizard cantrip". With `spell` the bonus would also be
-- offered on a levelled spell. The catalogue (src/rules/features/catalogue/open5e2014/{cleric,wizard}.ts)
-- says the same, and the import baseline (provenance.imported.mechanics) moves with the value, as
-- 20261013065039 does, so a later admin import still sees the row as unedited. Only rows that still
-- hold the import's value are touched: an admin's own edit stays.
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
    'once_per_turn', false
  ))) as mechanics) v
 where f.user_id is null
   and f.ruleset = '2014'
   and f.source_document_key = 'toh'
   and f.source_record_key = s.rec
   and f.mechanics = f.provenance -> 'imported' -> 'mechanics';
