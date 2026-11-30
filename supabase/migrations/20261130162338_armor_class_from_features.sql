-- #911 wave 5a: a character's armour class comes from the effects of the features it holds; `ac_formula` goes.
--
-- Where does this fact live today? In three places. The app's rules knew Unarmored Defense, Draconic Resilience and the
-- Defense style by class or style NAME; `party_members.ac_formula` held a hand-set calculation ('mage_armor',
-- 'natural:12+con', 'unarmored:dex+con') for what the names missed; and a species' natural armour sat on its trait row as
-- an effect (wave 3a) that no character's armour class read.
-- Why can no existing table hold it? One can: the feature row's `mechanics.passive` holds the rule, as every other passive
-- effect since wave 1. A passing spell is a condition on the character, like any other. A bespoke number on one character
-- is a homebrew feature granted to that character, listed in `class_choices.granted_features` beside `feats`: no new table
-- and no new column.
-- What does it replace? `party_members.ac_formula`, dropped below with its readers, and the name matches in the rules.
--
-- Conversions, each lossless:
--   * Official rows gain their effect, found by source record key, never by name.
--   * The library's Shellfolk, Lizardfolk and Loxodon traits get the rule their text states (a tortle's shell cannot be
--     combined with armour, a hide applies only without it), replacing wave 3a's plain base.
--   * A natural armour "base" below 10 with nothing added can never win against 10 + Dex: it was a bonus (Bisque's Glazed Skin, +1 while not
--     wearing armour), so it becomes one.
--   * 2014 fighting styles are stored by key, not by display name.
--   * `mage_armor` becomes the Mage Armor condition; any other formula becomes a feature of its own, unless the
--     character's species or class already gives exactly that.

-- ── 1. Official feature rows ─────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  v record;
  v_rows integer;
begin
  for v in
    select * from (values
      ('srd_barbarian_unarmored-defense',
       '{"kind":"ac_base","label":"Unarmored Defense","base":10,"add":[{"kind":"ability","ability":"dex"},{"kind":"ability","ability":"con"}],"allows_shield":true,"when":{"armor":"none"}}'::jsonb),
      ('srd-2024_barbarian_unarmored-defense',
       '{"kind":"ac_base","label":"Unarmored Defense","base":10,"add":[{"kind":"ability","ability":"dex"},{"kind":"ability","ability":"con"}],"allows_shield":true,"when":{"armor":"none"}}'),
      ('srd_monk_unarmored-defense',
       '{"kind":"ac_base","label":"Unarmored Defense","base":10,"add":[{"kind":"ability","ability":"dex"},{"kind":"ability","ability":"wis"}],"allows_shield":false,"when":{"armor":"none"}}'),
      ('srd-2024_monk_unarmored-defense',
       '{"kind":"ac_base","label":"Unarmored Defense","base":10,"add":[{"kind":"ability","ability":"dex"},{"kind":"ability","ability":"wis"}],"allows_shield":false,"when":{"armor":"none"}}'),
      ('srd_draconic-bloodline_draconic-resilience',
       '{"kind":"ac_base","label":"Draconic Resilience","base":13,"add":[{"kind":"ability","ability":"dex"}],"allows_shield":true,"when":{"armor":"none"}}'),
      ('srd-2024_sorcerer_draconic-sorcery_draconic-resilience',
       '{"kind":"ac_base","label":"Draconic Resilience","base":10,"add":[{"kind":"ability","ability":"dex"},{"kind":"ability","ability":"cha"}],"allows_shield":true,"when":{"armor":"none"}}'),
      ('srd-2024_defense',
       '{"kind":"ac_bonus","add":[{"kind":"flat","value":1}],"when":{"armor":"any"}}')
    ) as t(record_key, effect)
  loop
    -- A row that already carries the effect is left alone. The importer's baseline moves with a row it still tracks, so a
    -- refresh writes the same effect (the catalogue plans it too); a row someone edited keeps its baseline.
    update public.class_features cf
       set mechanics = cf.mechanics || jsonb_build_object('passive',
             coalesce(cf.mechanics -> 'passive', '[]'::jsonb) || jsonb_build_array(v.effect)),
           provenance = case
             when cf.provenance #> '{imported,mechanics}' is not distinct from cf.mechanics
             then jsonb_set(cf.provenance, '{imported,mechanics}', cf.mechanics || jsonb_build_object('passive',
                    coalesce(cf.mechanics -> 'passive', '[]'::jsonb) || jsonb_build_array(v.effect)))
             else cf.provenance end
     where cf.user_id is null
       and cf.source_record_key = v.record_key
       and not (coalesce(cf.mechanics -> 'passive', '[]'::jsonb) @> jsonb_build_array(v.effect));
    get diagnostics v_rows = row_count;
    raise notice 'armour class: % rows for %', v_rows, v.record_key;
  end loop;
end;
$$;

-- ── 2. Baked-in armour: the library's species traits ────────────────────────────────────────────────────────────────
-- The trait rows are reached through the species' own map; the trait is told apart by the name the library itself gave it
-- (this is the one place a name is read, once). The whole rule is replaced: wave 3a could only write a bare base.
with converted as (
update public.class_features cf
   set mechanics = cf.mechanics || t.mechanics
  from (values
      ('Shellfolk', 'Carapace',
       '{"passive":[{"kind":"ac_base","label":"Carapace","base":17,"add":[],"allows_shield":true},{"kind":"armor_restriction","forbids":["light","medium","heavy"]}]}'::jsonb),
      ('Shellfolk', 'Draw In',
       '{"activation":"action","toggle":{"key":"draw_in","label":"Draw In","ends_on":"short_rest"},"passive":[{"kind":"ac_bonus","add":[{"kind":"flat","value":4}],"when":{"toggle":"draw_in"}},{"kind":"d20_mode","test":{"roll":"save","abilities":["str","con"]},"mode":"advantage","when":{"toggle":"draw_in"}},{"kind":"d20_mode","test":{"roll":"save","abilities":["dex"]},"mode":"disadvantage","when":{"toggle":"draw_in"}},{"kind":"speed","mode":"all","op":"cap","value":[{"kind":"flat","value":0}],"when":{"toggle":"draw_in"}},{"kind":"condition","name":"Prone","when":{"toggle":"draw_in"}}]}'),
      ('Lizardfolk', 'Scaled Hide',
       '{"passive":[{"kind":"ac_base","label":"Scaled Hide","base":13,"add":[{"kind":"ability","ability":"dex"}],"allows_shield":true,"when":{"armor":"none"}}]}'),
      ('Loxodon', 'Thick Hide',
       '{"passive":[{"kind":"ac_base","label":"Thick Hide","base":12,"add":[{"kind":"ability","ability":"con"}],"allows_shield":true,"when":{"armor":"none"}}]}')
    ) as t(species, trait, mechanics)
  join public.library_species ls on ls.name = t.species
 where cf.user_id is null
   and cf.kind = 'species_trait'
   and cf.name = t.trait
   and exists (
     select 1 from jsonb_each(ls.features) as lvl(level, ids), jsonb_array_elements_text(lvl.ids) as m(id)
      where m.id = cf.id::text)
returning t.trait)
select set_config('grimoire.baked_traits', (select coalesce(string_agg(distinct trait, ', '), 'none') from converted), true);
do $$ begin raise notice 'baked-in armour written on: %', current_setting('grimoire.baked_traits'); end; $$;

-- ── 3. A base below 10 was a bonus ──────────────────────────────────────────────────────────────────────────────────
update public.class_features cf
   set mechanics = jsonb_set(cf.mechanics, '{passive}', (
     select jsonb_agg(
              case when e.effect ->> 'kind' = 'ac_base' and (e.effect ->> 'base') ~ '^\d$' and coalesce(e.effect -> 'add', '[]'::jsonb) = '[]'::jsonb
                   then jsonb_build_object('kind', 'ac_bonus', 'when', '{"armor":"none"}'::jsonb,
                          'add', jsonb_build_array(jsonb_build_object('kind', 'flat', 'value', (e.effect ->> 'base')::integer)))
                   else e.effect end
              order by e.ord)
       from jsonb_array_elements(cf.mechanics -> 'passive') with ordinality as e(effect, ord)))
 where cf.kind = 'species_trait'
   and jsonb_typeof(cf.mechanics -> 'passive') = 'array'
   and exists (
     select 1 from jsonb_array_elements(cf.mechanics -> 'passive') as e(effect)
      where e.effect ->> 'kind' = 'ac_base' and (e.effect ->> 'base') ~ '^\d$' and coalesce(e.effect -> 'add', '[]'::jsonb) = '[]'::jsonb);

-- ── 4. Fighting styles by key ───────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.style_keys(p_value jsonb) returns jsonb
language sql immutable as $$
  select case jsonb_typeof(p_value)
    when 'string' then case when trim(p_value #>> '{}') = '' then '[]'::jsonb else jsonb_build_array(regexp_replace(lower(trim(p_value #>> '{}')), '\s+', '-', 'g')) end
    when 'array' then (select coalesce(jsonb_agg(regexp_replace(lower(trim(v)), '\s+', '-', 'g') order by ord), '[]'::jsonb)
                         from jsonb_array_elements_text(p_value) with ordinality as x(v, ord))
    else p_value end;
$$;

-- What a character points at does not change here, so its content is not reviewed again.
alter table public.party_members disable trigger party_members_review_content_update;

update public.party_members
   set class_choices = jsonb_set(class_choices, '{fighting_style}', pg_temp.style_keys(class_choices -> 'fighting_style'))
 where jsonb_typeof(class_choices) = 'object' and class_choices ? 'fighting_style';

-- A level's record names the styles it added and removed.
update public.party_members pm
   set level_choices = (
     select jsonb_object_agg(l.lvl, case
              when jsonb_typeof(l.entry #> '{record,choices,fighting_style}') = 'object' then
                jsonb_set(l.entry, '{record,choices,fighting_style}', (
                  select jsonb_object_agg(c.side, pg_temp.style_keys(c.names))
                    from jsonb_each(l.entry #> '{record,choices,fighting_style}') as c(side, names)))
              else l.entry end)
       from jsonb_each(pm.level_choices) as l(lvl, entry))
 where jsonb_typeof(pm.level_choices) = 'object'
   and exists (select 1 from jsonb_each(pm.level_choices) as l(lvl, entry)
                where jsonb_typeof(l.entry #> '{record,choices,fighting_style}') = 'object');

-- ── 5. Hand-set formulas ────────────────────────────────────────────────────────────────────────────────────────────
-- Mage Armor is a passing spell: a condition on the character, as any spell's effect is.
update public.party_members
   set conditions = coalesce(conditions, '[]'::jsonb) || '[{"name":"Mage Armor"}]'::jsonb
 where ac_formula = 'mage_armor'
   and not (coalesce(conditions, '[]'::jsonb) @> '[{"name":"Mage Armor"}]'::jsonb);

-- The effect a formula states; null for one that is not a formula. Natural armour competes with worn armour, as it always
-- did; an unarmoured calculation holds only without it.
create function pg_temp.formula_effect(p_formula text) returns jsonb
language plpgsql immutable as $$
declare
  m text[];
begin
  if p_formula in ('unarmored:dex+con', 'unarmored:dex+wis') then
    return jsonb_build_object('kind', 'ac_base', 'label', 'Unarmored Defense', 'base', 10,
      'add', jsonb_build_array(jsonb_build_object('kind', 'ability', 'ability', 'dex'),
                               jsonb_build_object('kind', 'ability', 'ability', right(p_formula, 3))),
      'allows_shield', p_formula = 'unarmored:dex+con', 'when', '{"armor":"none"}'::jsonb);
  end if;
  m := regexp_match(p_formula, '^natural:(\d+)(?:\+(dex|con))?$');
  if m is null then
    return null;
  end if;
  return jsonb_build_object('kind', 'ac_base', 'label', 'Natural Armor', 'base', m[1]::integer,
    'add', case when m[2] is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('kind', 'ability', 'ability', m[2])) end,
    'allows_shield', true);
end;
$$;

do $$
declare
  v_pm record;
  v_effect jsonb;
  v_id uuid;
  v_made integer := 0;
  v_covered integer := 0;
begin
  if exists (select 1 from public.party_members pm
              where pm.ac_formula is not null and pm.ac_formula <> 'mage_armor' and pg_temp.formula_effect(pm.ac_formula) is null) then
    raise exception 'A character has an ac_formula this migration cannot read';
  end if;

  for v_pm in
    select pm.id, pm.name, coalesce(pm.owner_user_id, pm.user_id) as owner_id, pm.campaign_id, pm.ruleset, pm.ac_formula, pm.species_id, pm.subrace, c.user_id as dm_id
      from public.party_members pm
      left join public.campaigns c on c.id = pm.campaign_id
     where pm.ac_formula is not null and pm.ac_formula <> 'mage_armor'
  loop
    v_effect := pg_temp.formula_effect(v_pm.ac_formula);

    -- The species' own rows already give exactly this base: nothing bespoke to keep.
    if exists (
      select 1
        from (select sp.features, sp.subraces from public.species sp where sp.id::text = v_pm.species_id
              union all
              select ls.features, ls.subraces from public.library_species ls where ls.id = v_pm.species_id) s
        cross join lateral (
          select lvl.ids from jsonb_each(s.features) as lvl(level, ids)
          union all
          select lvl.ids
            from jsonb_array_elements(case when jsonb_typeof(s.subraces) = 'array' then s.subraces else '[]'::jsonb end) as sub(entry),
                 jsonb_each(case when jsonb_typeof(sub.entry -> 'features') = 'object' then sub.entry -> 'features' else '{}'::jsonb end) as lvl(level, ids)
           where sub.entry ->> 'name' = v_pm.subrace) maps
        cross join lateral jsonb_array_elements_text(maps.ids) as m(id)
        join public.class_features cf on cf.id::text = m.id
        cross join lateral jsonb_array_elements(coalesce(cf.mechanics -> 'passive', '[]'::jsonb)) as e(effect)
       where e.effect ->> 'kind' = 'ac_base'
         and e.effect -> 'base' = v_effect -> 'base'
         and e.effect -> 'add' = v_effect -> 'add') then
      v_covered := v_covered + 1;
      continue;
    end if;

    -- Or a class the character has levels in gives it (a Barbarian's Unarmored Defense, whatever edition the row is of).
    if exists (
      select 1
        from public.character_classes cc
        cross join lateral (values (public.class_feature_map(cc)), (public.subclass_feature_map(cc))) as maps(features)
        cross join lateral jsonb_each(case when jsonb_typeof(maps.features) = 'object' then maps.features else '{}'::jsonb end) as lvl(level, ids)
        cross join lateral jsonb_array_elements_text(case when jsonb_typeof(lvl.ids) = 'array' then lvl.ids else '[]'::jsonb end) as m(id)
        join public.class_features cf on cf.id::text = m.id
        cross join lateral jsonb_array_elements(coalesce(cf.mechanics -> 'passive', '[]'::jsonb)) as e(effect)
       where cc.party_member_id = v_pm.id
         and lvl.level ~ '^\d+$' and lvl.level::integer <= cc.levels
         and e.effect ->> 'kind' = 'ac_base'
         and e.effect -> 'base' = v_effect -> 'base'
         and e.effect -> 'add' = v_effect -> 'add') then
      v_covered := v_covered + 1;
      continue;
    end if;

    -- Owned by the table's DM, whose content the whole table reads; by the character's owner where it has no table.
    insert into public.class_features (user_id, campaign_id, name, description, kind, ruleset, mechanics)
    values (
      coalesce(v_pm.dm_id, v_pm.owner_id), v_pm.campaign_id, v_effect ->> 'label',
      jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'content',
        jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'An armour class of this character''s own.')))))::text,
      'feature', v_pm.ruleset, jsonb_build_object('passive', jsonb_build_array(v_effect)))
    returning id into v_id;

    update public.party_members
       set class_choices = coalesce(class_choices, '{}'::jsonb) || jsonb_build_object('granted_features',
             coalesce(class_choices -> 'granted_features', '[]'::jsonb) || to_jsonb(v_id::text))
     where id = v_pm.id;
    v_made := v_made + 1;
  end loop;
  raise notice 'ac_formula: % became a feature, % already given by the species or a class', v_made, v_covered;
end;
$$;

alter table public.party_members enable trigger party_members_review_content_update;

alter table public.party_members drop column ac_formula;

-- ── 6. What reads a character's picks learns the extra features ─────────────────────────────────────────────────────
-- A granted feature is reviewed by the table exactly as a feat is: it is content the character brings.
create or replace function private.class_choices_feat_mapped(p_class_choices jsonb, p_old text, p_new text)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case
    when jsonb_typeof(p_class_choices) <> 'object' then p_class_choices
    else (
      case when p_class_choices ->> 'origin_feat_id' = p_old
           then case when p_new is null
                     then p_class_choices - 'origin_feat_id' - 'origin_feat_variant'
                     else jsonb_set(p_class_choices, '{origin_feat_id}', to_jsonb(p_new)) end
           else p_class_choices end
    ) || case when jsonb_typeof(p_class_choices -> 'feats') = 'array'
              then jsonb_build_object('feats', private.text_array_mapped(p_class_choices -> 'feats', p_old, p_new))
              else '{}'::jsonb end
      || case when jsonb_typeof(p_class_choices -> 'granted_features') = 'array'
              then jsonb_build_object('granted_features', private.text_array_mapped(p_class_choices -> 'granted_features', p_old, p_new))
              else '{}'::jsonb end
  end;
$$;

create or replace function private.party_member_content_refs(p_party_member_id uuid)
 returns table(kind text, ref text)
 language sql
 stable
 set search_path to ''
as $function$
  select 'species', pm.species_id
    from public.party_members pm
   where pm.id = p_party_member_id and pm.species_id is not null
  union
  select 'background', pm.background_id::text
    from public.party_members pm
   where pm.id = p_party_member_id and pm.background_id is not null
  union
  select 'class',
         case when cc.class_definition_kind = 'system'
              then 'system:' || cc.class_name
              else cc.class_definition_id::text end
    from public.character_classes cc
   where cc.party_member_id = p_party_member_id
  union
  select 'subclass', cc.subclass_definition_id::text
    from public.character_classes cc
   where cc.party_member_id = p_party_member_id and cc.subclass_definition_id is not null
  union
  select 'spell', cs.spell_id
    from public.character_spells cs
   where cs.party_member_id = p_party_member_id
  union
  -- Every feat the character holds is in `feats` (level-up, creation and the origin feat all append to it, #976), and
  -- every feature given to this one character is in `granted_features` (#911 wave 5a).
  select 'feat', pick.id
    from public.party_members pm
    cross join lateral (values (pm.class_choices -> 'feats'), (pm.class_choices -> 'granted_features')) as list(ids)
    cross join lateral jsonb_array_elements_text(
           case when jsonb_typeof(list.ids) = 'array' then list.ids else '[]'::jsonb end) as pick(id)
   -- A JSON null in the list is not a choice. Left in, it came out as a NULL
   -- ref, which made every comparison in the review's final delete NULL and so
   -- kept approvals for choices the character no longer had.
   where pm.id = p_party_member_id and pick.id is not null;
$function$;

-- An official feature that is not a feat (a class's, a species' trait) is not something a character may simply have because
-- the table owns the book: a feat is chosen by rule, this was only given. It waits for the DM, per character, whatever the
-- book, so a blocked species' shell cannot be put on a character without anyone being asked. A DM's own row stays approved.
alter table public.character_content_reviews drop constraint character_content_reviews_reason_check;
alter table public.character_content_reviews add constraint character_content_reviews_reason_check
  check (reason in ('source', 'blocked', 'homebrew', 'foreign', 'missing', 'granted'));

do $$
declare
  v_def text;
  v_before text;
begin
  v_def := pg_get_functiondef('private.assess_content(text, text, uuid, uuid)'::regprocedure);
  v_before := v_def;
  v_def := replace(v_def,
    '    if v_source in (''grimoire-system'', ''grimoire-2024-compatibility'') then',
    '    if p_kind = ''feat'' and not exists (select 1 from public.class_features f where f.id = v_uuid and f.kind = ''feat'') then
      approved := false;
      reason := ''granted'';
      return;
    end if;
    if v_source in (''grimoire-system'', ''grimoire-2024-compatibility'') then');
  if v_def = v_before then
    raise exception 'assess_content: the official branch was not where this migration expected it';
  end if;
  execute v_def;
end;
$$;

drop trigger party_members_review_content_update on public.party_members;
create trigger party_members_review_content_update
  after update on public.party_members
  for each row when (
    new.campaign_id is distinct from old.campaign_id
    or new.owner_user_id is distinct from old.owner_user_id
    or new.species_id is distinct from old.species_id
    or new.background_id is distinct from old.background_id
    or (new.class_choices -> 'feats') is distinct from (old.class_choices -> 'feats')
    or (new.class_choices -> 'granted_features') is distinct from (old.class_choices -> 'granted_features')
    or new.level_choices is distinct from old.level_choices)
  execute procedure public.review_content_of_party_member();

drop function pg_temp.style_keys(jsonb);
drop function pg_temp.formula_effect(text);
