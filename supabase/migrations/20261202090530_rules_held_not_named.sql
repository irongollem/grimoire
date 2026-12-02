-- #1305 wave 1: a rule acts because a character holds the feature that says so, never because of what a class,
-- subclass or feature is called.
--
-- Four new `unlocks` systems, carried on the features that grant them (the vocabulary is
-- `UNLOCK_SYSTEMS` in src/systems/dnd5e/engine/effects.types.ts, read by `holdsUnlock` on the client):
--   circle_forms          Circle of the Moon's Circle Forms (2014 level 2, 2024 level 3): the moon CR, temp hp, AC floor
--   combat_wild_shape     2014 Combat Wild Shape: Wild Shape as a bonus action, slot healing
--   elemental_wild_shape  2014 Elemental Wild Shape: the elemental forms
--   spellcasting          a class's Spellcasting or Pact Magic feature: its card opens the spells page
--
-- They replace `subclass_name ilike '%moon%'` (src/rules/wildshape.ts) and a feature-name match for
-- "spellcasting" that also caught Potent Spellcasting, a Cleric damage feature.
--
-- No column or table: the fact lives in `class_features.mechanics.passive`, where every other unlock lives.
--
-- The library has no Circle of the Moon (neither SRD carries it). The only Moon features in production are the
-- maintainer's own homebrew rows, named here by id; on any other database those ids match nothing. A DM's own
-- Moon-like subclass gets the rule by adding the effect in the feature editor, whatever the subclass is called.

-- `provenance.imported` is left as it is: the row then differs from what the import last wrote, which is what keeps a
-- re-import from writing its own mechanics (without the unlock) back over it (importBaseline.ts).
create or replace function pg_temp.unlock_row(p_id uuid, p_system text) returns void language sql as $$
  update public.class_features f
     set mechanics = next.mechanics
    from (select jsonb_set(coalesce(x.mechanics, '{}'::jsonb), '{passive}',
                 (case when jsonb_typeof(x.mechanics -> 'passive') = 'array' then x.mechanics -> 'passive' else '[]'::jsonb end)
                 || jsonb_build_array(jsonb_build_object('kind', 'unlocks', 'system', p_system))) as mechanics
            from public.class_features x where x.id = p_id) next
   where f.id = p_id
     and not coalesce(f.mechanics -> 'passive' @> jsonb_build_array(jsonb_build_object('kind', 'unlocks', 'system', p_system)), false);
$$;

-- Read once, here: the library's Spellcasting and Pact Magic features by their book names. From now on the
-- effect is the fact; the card never reads the name again.
do $$
begin
  perform pg_temp.unlock_row(f.id, 'spellcasting')
  from public.class_features f
 where f.user_id is null and f.kind = 'feature'
   and f.name in ('Spellcasting', 'Pact Magic', 'Spellcasting (Artificer)');

  perform pg_temp.unlock_row(v.id, v.system)
  from (values
    ('aefe85a4-45ed-4ded-8cbf-0116488c60c9'::uuid, 'circle_forms'),
    ('7b52f493-e3f2-49ec-b74b-605fe0fdbd1b'::uuid, 'combat_wild_shape'),
    ('b519bd38-0e80-45d3-836e-e77a5b525bef'::uuid, 'elemental_wild_shape')
  ) as v(id, system)
 where exists (select 1 from public.class_features f where f.id = v.id);
end $$;
