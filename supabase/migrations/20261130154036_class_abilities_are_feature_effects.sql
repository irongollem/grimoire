-- #911 wave 2b: a class's special abilities are effects on its feature rows; `capabilities` goes.
--
-- Where does this fact live today? Twice. A class definition listed `capabilities` ('wild_shape',
-- 'jack_of_all_trades') on `system_classes` and `custom_classes`, and three triggers copied that list onto every
-- `character_classes` row. The feature that grants the ability (the Bard's Jack of All Trades, the Druid's Wild
-- Shape) is a `class_features` row in the definition's `features` map, so the fact "this class can do that, from
-- this level" was stored on the definition's flag AND, as prose, on the feature row.
-- Why can no existing table hold it? One can: the feature row's `mechanics.passive` (#911 wave 1) is exactly "an
-- effect that is always in effect", granted at the level the class table lists the feature. No new table or column.
-- What does it replace? The three `capabilities` columns, their CHECKs, the three triggers and the three functions
-- behind them, all dropped below. Their readers (Wild Shape's class-name fallback, the hard-coded level 2 of Jack of
-- All Trades, the class editor's tick boxes, the importer's `conceptCapabilities`, the fight roster's select) move
-- to the feature rows in the same change.
--
-- Data first. For every definition that held a capability, the feature row that grants it carries the effect:
--   jack_of_all_trades  ->  d20_bonus, unproficient checks, + half the proficiency bonus
--   wild_shape          ->  unlocks wild_shape
-- The row is found through the definition's own `features` map (its ids, any level). A name picks the row only
-- among the ids that map already lists, to tell Jack of All Trades from Song of Rest at the same level; nothing is
-- matched across the table. A definition whose map has no such row (a homebrew class that was merely ticked, the
-- 2024 Druid whose map is not filled in) gets a new `class_features` row, owned like the class (same user,
-- campaign and edition; an official definition's row carries the book's record identity so the importer fills it in
-- place), placed in its map at level 2: Jack of All Trades is a 2nd-level feature in both editions
-- (PHB 2014 / SRD 5.2 "Bard") and Wild Shape's rules start at level 2 (`wildShapeRules`: no uses below 2nd).
-- A row that already carries the effect is left alone, so the migration may run over a half-converted database.
--
-- An official row whose `mechanics` still equal what the import last wrote keeps tracking the import: its baseline
-- (`provenance.imported.mechanics`) moves with it, and the importer's catalogue now plans the same effect, so a
-- refresh writes it too. A row someone edited keeps its baseline and so is never overwritten by the importer.

-- SRD 5.2 limits Jack of All Trades to "a check that uses a skill proficiency you lack", so the 2024 effect carries
-- `skill_only` (a plain ability check and initiative do not match); PHB 2014 / SRD 5.1 is any ability check.
create function pg_temp.passive_effect(p_capability text, p_ruleset text) returns jsonb
language sql immutable as $$
  select case p_capability
    when 'jack_of_all_trades' then
      case when p_ruleset = '2024'
        then '{"kind":"d20_bonus","test":{"roll":"check","unproficient_only":true,"skill_only":true},"add":[{"kind":"proficiency","multiplier":0.5}]}'::jsonb
        else '{"kind":"d20_bonus","test":{"roll":"check","unproficient_only":true},"add":[{"kind":"proficiency","multiplier":0.5}]}'::jsonb
      end
    when 'wild_shape' then
      '{"kind":"unlocks","system":"wild_shape"}'::jsonb
  end;
$$;

create function pg_temp.ability_name(p_capability text) returns text
language sql immutable as $$
  select case p_capability when 'jack_of_all_trades' then 'Jack of All Trades' when 'wild_shape' then 'Wild Shape' end;
$$;

create function pg_temp.ability_text(p_capability text) returns text
language sql immutable as $$
  select case p_capability
    when 'jack_of_all_trades' then
      'You can add half your proficiency bonus, rounded down, to any ability check you make that does not already include your proficiency bonus.'
    when 'wild_shape' then
      'You can use your action to magically assume the shape of a beast that you have seen before.'
  end;
$$;

do $$
declare
  v_def record;
  v_cap text;
  v_feature_id uuid;
  v_effect jsonb;
  v_level_ids jsonb;
  v_new boolean;
  v_document text;
  v_record text;
  v_description text;
  v_found int := 0;
  v_created int := 0;
  v_updated int := 0;
begin
  for v_def in
    select 'system' as kind, sc.id, sc.class_name, sc.features, sc.capabilities,
           null::uuid as user_id, null::uuid as campaign_id, sc.ruleset
      from public.system_classes sc where sc.capabilities <> '{}'
    union all
    select 'custom', cu.id, cu.class_name, cu.features, cu.capabilities, cu.user_id, cu.campaign_id, cu.ruleset
      from public.custom_classes cu where cu.capabilities <> '{}'
  loop
    foreach v_cap in array v_def.capabilities loop
      v_effect := pg_temp.passive_effect(v_cap, v_def.ruleset);

      -- The row in this definition's own map that is the ability.
      select cf.id into v_feature_id
        from jsonb_each(v_def.features) as lvl(level, ids)
        cross join lateral jsonb_array_elements_text(lvl.ids) as m(feature_id)
        join public.class_features cf on cf.id::text = m.feature_id
       where lower(cf.name) = lower(pg_temp.ability_name(v_cap))
       order by lvl.level::int, cf.id
       limit 1;

      v_new := false;
      if v_feature_id is null then
        -- An official (system) definition's missing row is the book's own record: the importer matches rows on
        -- (document, record key, edition), so the row takes that identity and a later import fills it in place instead
        -- of adding a second "Wild Shape" beside it. A row already stored under that identity is adopted, not copied.
        if v_def.kind = 'system' then
          v_document := case when v_def.ruleset = '2024' then 'srd-2024' else 'srd-2014' end;
          v_record := case when v_def.ruleset = '2024' then 'srd-2024_' else 'srd_' end
            || case v_cap when 'jack_of_all_trades' then 'bard_jack-of-all-trades' else 'druid_wild-shape' end;
          select cf.id into v_feature_id from public.class_features cf
           where cf.user_id is null and cf.source_document_key = v_document
             and cf.source_record_key = v_record and cf.ruleset = v_def.ruleset
           order by cf.created_at, cf.id limit 1;
        else
          v_document := null;
          v_record := null;
        end if;

        if v_feature_id is null then
          v_new := true;
          v_description := jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object(
            'type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', pg_temp.ability_text(v_cap)))
          )))::text;
          insert into public.class_features (user_id, campaign_id, name, description, kind, ruleset, conceptual_key, mechanics,
                                             source_document_key, source_record_key, provenance)
          values (
            v_def.user_id, v_def.campaign_id, pg_temp.ability_name(v_cap), v_description,
            'feature', v_def.ruleset, v_cap, jsonb_build_object('passive', jsonb_build_array(v_effect)),
            v_document, v_record,
            -- The baseline lets the importer refresh these fields once it has the book's own text.
            case when v_document is null then '{}'::jsonb else jsonb_build_object('imported', jsonb_build_object(
              'name', pg_temp.ability_name(v_cap), 'description', v_description,
              'mechanics', jsonb_build_object('passive', jsonb_build_array(v_effect)))) end
          )
          returning id into v_feature_id;
          v_created := v_created + 1;
        end if;

        v_level_ids := coalesce(v_def.features -> '2', '[]'::jsonb) || to_jsonb(v_feature_id::text);
        if v_def.kind = 'system' then
          update public.system_classes set features = jsonb_set(features, '{2}', v_level_ids) where id = v_def.id;
        else
          update public.custom_classes set features = jsonb_set(features, '{2}', v_level_ids) where id = v_def.id;
        end if;
        -- A second capability on the same definition reads the map it just changed.
        v_def.features := jsonb_set(v_def.features, '{2}', v_level_ids);
      end if;

      if not v_new then
        v_found := v_found + 1;
        update public.class_features cf
           set mechanics = cf.mechanics || jsonb_build_object('passive',
                 coalesce(cf.mechanics -> 'passive', '[]'::jsonb) || jsonb_build_array(v_effect)),
               provenance = case
                 when cf.provenance #> '{imported,mechanics}' is not distinct from cf.mechanics
                 then jsonb_set(cf.provenance, '{imported,mechanics}',
                        cf.mechanics || jsonb_build_object('passive',
                          coalesce(cf.mechanics -> 'passive', '[]'::jsonb) || jsonb_build_array(v_effect)))
                 else cf.provenance end
         where cf.id = v_feature_id
           and not (coalesce(cf.mechanics -> 'passive', '[]'::jsonb) @> jsonb_build_array(v_effect));
        if found then v_updated := v_updated + 1; end if;
      end if;
      v_feature_id := null;
    end loop;
  end loop;
  raise notice 'class abilities: % rows found, % updated, % created', v_found, v_updated, v_created;
end;
$$;

-- Nothing is lost: every definition that held a capability now has a feature in its map carrying the effect.
do $$
declare
  v_lost int;
begin
  select count(*) into v_lost
    from (
      select sc.id, sc.features, c as capability, sc.ruleset from public.system_classes sc, unnest(sc.capabilities) c
      union all
      select cu.id, cu.features, c, cu.ruleset from public.custom_classes cu, unnest(cu.capabilities) c
    ) d
   where not exists (
     select 1
       from jsonb_each(d.features) as lvl(level, ids)
       cross join lateral jsonb_array_elements_text(lvl.ids) as m(feature_id)
       join public.class_features cf on cf.id::text = m.feature_id
      where cf.mechanics -> 'passive' @> jsonb_build_array(pg_temp.passive_effect(d.capability, d.ruleset))
   );
  if v_lost > 0 then
    raise exception '% class abilities did not land on a feature row', v_lost;
  end if;
end;
$$;

-- The flag, its copy on character rows and everything that kept them in step.
drop trigger character_classes_capabilities on public.character_classes;
drop trigger system_classes_capabilities_changed on public.system_classes;
drop trigger custom_classes_capabilities_changed on public.custom_classes;
drop function private.character_class_capabilities();
drop function private.class_definition_capabilities_changed();
drop function private.class_definition_capabilities(text, uuid);

alter table public.system_classes drop constraint system_classes_capabilities_known;
alter table public.custom_classes drop constraint custom_classes_capabilities_known;
alter table public.system_classes drop column capabilities;
alter table public.custom_classes drop column capabilities;
alter table public.character_classes drop column capabilities;
