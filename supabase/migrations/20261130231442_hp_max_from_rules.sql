-- #911 wave 6c: what raises a character's hit point maximum is data the engine adds.
--
-- Where does this fact live today? `party_members.max_hp` holds the hit dice and Constitution of each level and nothing else (read in
--   production before this: the characters with one of these features hold no bonus). The bonus is only in the prose of five
--   official rows.
-- Why can no existing table hold it? It does: the rows' own `mechanics.passive`. No new table and no new column.
-- What does it replace? Nothing stored. The stored maximum stays what the levels gave, so a level can still be taken back exactly.
--
-- The amounts follow the level: every level of the character for a species trait, every level of the class for Draconic Resilience
-- (its "+3 at level 3, then 1 a level" is the Sorcerer level). A row that is not there is skipped and reported; one that already
-- raises the maximum is left alone. `undo_top_level` keeps the part of the current hit points above the stored maximum.

create temp table hp_new (feature_id uuid, effects jsonb);

insert into hp_new
select cf.id, '[{"kind":"hp_max","add":[{"kind":"level","of":"class"}]}]'::jsonb
  from (values
  ('1ac8b33e-33d3-4e5b-a251-d6cc72db3aab'::uuid, 'Draconic Resilience'),
  ('38956c6f-a00b-4493-99d8-2831f4458714'::uuid, 'Draconic Resilience')
) as v(id, name) join public.class_features cf on cf.id = v.id and cf.name = v.name and cf.user_id is null;

with wanted(species_id, subrace, trait) as (values
  ('srd_srd_2024_dwarf', '', 'Dwarven Toughness'),
  ('srd_srd_dwarf', 'Hill Dwarf', 'Dwarven Toughness'),
  ('srd_toh_darakhul', 'Dwarf Heritage', 'Dwarven Stoutness')
), maps as (
  select ls.id as species_id, ''::text as subrace, ls.features as features from public.library_species ls
  union all
  select ls.id, s ->> 'name', s -> 'features'
  from public.library_species ls,
       jsonb_array_elements(case when jsonb_typeof(ls.subraces) = 'array' then ls.subraces else '[]'::jsonb end) s
), listed as (
  select m.species_id, m.subrace, f.value as feature_id
  from maps m, jsonb_each(case when jsonb_typeof(m.features) = 'object' then m.features else '{}'::jsonb end) l,
       jsonb_array_elements_text(l.value) f
)
insert into hp_new
select cf.id, '[{"kind":"hp_max","add":[{"kind":"level","of":"character"}]}]'::jsonb
from wanted w
join listed l on l.species_id = w.species_id and l.subrace = w.subrace
join public.class_features cf on cf.id::text = l.feature_id and cf.name = w.trait and cf.kind = 'species_trait' and cf.user_id is null;

do $$
declare v_n integer;
begin
  select count(*) into v_n from hp_new;
  raise notice 'hp_max_from_rules: % of 5 rows found', v_n;
end $$;

update public.class_features cf
   set mechanics = coalesce(cf.mechanics, '{}'::jsonb)
                   || jsonb_build_object('passive', coalesce(cf.mechanics -> 'passive', '[]'::jsonb) || n.effects)
  from hp_new n
 where n.feature_id = cf.id
   and not coalesce(cf.mechanics -> 'passive' @> '[{"kind":"hp_max"}]', false);

drop table hp_new;

create or replace function private.undo_top_level(p_member_id uuid, p_refund boolean) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
declare
  v_pm public.party_members%rowtype;
  v_spent integer;
  v_entry jsonb;
  v_record jsonb;
  v_row public.character_classes%rowtype;
  v_choices jsonb;
  v_skills jsonb;
  v_key text;
  v_change jsonb;
  v_masteries text[];
  v_tools text[];
  v_languages text[];
  v_saves text[];
  v_new_max integer;
  v_learned text[];
  v_kept text[];
  v_next_primary uuid;
begin
  select * into v_pm from public.party_members where id = p_member_id;
  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  if v_spent = 0 then return false; end if;
  v_entry := v_pm.level_choices -> v_spent::text;
  if v_entry is null or jsonb_typeof(v_entry) <> 'object' then return false; end if;
  select * into v_row from public.character_classes
   where party_member_id = p_member_id and class_definition_id = private.try_uuid(v_entry ->> 'class_definition_id')
   limit 1;
  if not found then return false; end if;
  v_record := coalesce(v_entry -> 'record', '{}');

  -- What the level picked.
  v_choices := private.revert_level_choices(v_pm.class_choices, v_record);

  -- Its skill changes go back to what they were.
  v_skills := coalesce(v_pm.skill_proficiencies, '{}');
  for v_key, v_change in select key, value from jsonb_each(coalesce(v_entry -> 'skills', '{}')) loop
    if v_change -> 'from' is null or jsonb_typeof(v_change -> 'from') = 'null' then v_skills := v_skills - v_key;
    else v_skills := jsonb_set(v_skills, array[v_key], v_change -> 'from'); end if;
  end loop;

  -- Weapon masteries: what it added goes, what it removed comes back.
  v_masteries := array(select m from unnest(coalesce(v_pm.weapon_masteries, '{}')) m
                         where m <> all (private.json_text_array(v_entry -> 'masteries' -> 'added')));
  v_masteries := v_masteries || array(select m from unnest(private.json_text_array(v_entry -> 'masteries' -> 'removed')) m
                                        where m <> all (v_masteries));

  -- Tools, languages and saving throws it granted.
  v_tools := array(select t from unnest(coalesce(v_pm.tool_proficiencies, '{}')) t
                    where t <> all (private.json_text_array(v_entry -> 'new_class_profs')
                                    || private.json_text_array(v_entry -> 'granted_profs' -> 'tools')));
  v_languages := array(select l from unnest(coalesce(v_pm.languages, '{}')) l
                        where l <> all (private.json_text_array(v_entry -> 'granted_profs' -> 'languages')));
  v_saves := array(select s from unnest(coalesce(v_pm.saving_throw_proficiencies, '{}')) s
                    where s <> all (private.json_text_array(v_entry -> 'saves')));

  v_new_max := greatest(1, v_pm.max_hp - coalesce((v_entry ->> 'hp_gained')::integer, 0));

  -- Spells the level learned or its features added, unless an earlier level also lists them. Only the copies a level
  -- writes: this class's own, or a feat's taken at a level. A species', an item's or another source's copy of the same
  -- spell is a separate row (the key is member, spell and source) and is never a level's to take.
  v_learned := private.json_text_array(v_entry -> 'spells_learned') || private.json_text_array(v_entry -> 'cantrips_learned')
            || private.json_text_array(v_entry -> 'feature_spells');
  select coalesce(array_agg(s), '{}') into v_kept
    from jsonb_each(v_pm.level_choices) e,
         unnest(private.json_text_array(e.value -> 'spells_learned') || private.json_text_array(e.value -> 'cantrips_learned')
                || private.json_text_array(e.value -> 'feature_spells')) s
   where e.key ~ '^[0-9]+$' and e.key::integer < v_spent;
  delete from public.character_spells
   where party_member_id = p_member_id and spell_id = any (v_learned) and spell_id <> all (v_kept)
     and (source_type = 'feat' or (source_type = 'class' and source_class_id = v_row.id));

  update public.party_members set
    str = str - coalesce((v_record -> 'abilityIncreases' ->> 'str')::integer, 0),
    dex = dex - coalesce((v_record -> 'abilityIncreases' ->> 'dex')::integer, 0),
    con = con - coalesce((v_record -> 'abilityIncreases' ->> 'con')::integer, 0),
    "int" = "int" - coalesce((v_record -> 'abilityIncreases' ->> 'int')::integer, 0),
    wis = wis - coalesce((v_record -> 'abilityIncreases' ->> 'wis')::integer, 0),
    cha = cha - coalesce((v_record -> 'abilityIncreases' ->> 'cha')::integer, 0),
    max_hp = v_new_max,
    -- What its rules give (Dwarven Toughness) stands above the stored maximum: that part is not the undone level's to take.
    current_hp = least(current_hp, v_new_max + greatest(current_hp - v_pm.max_hp, 0)),
    class_choices = v_choices,
    skill_proficiencies = v_skills,
    weapon_masteries = v_masteries,
    tool_proficiencies = v_tools,
    languages = v_languages,
    saving_throw_proficiencies = v_saves,
    level_choices = level_choices - v_spent::text,
    hit_dice_remaining = least(v_spent - 1, greatest(0, coalesce(hit_dice_remaining, v_spent) - 1)),
    -- Capped at 20, so a character whose rows drifted past it can still have a class removed.
    unspent_levels = least(20, unspent_levels + case when p_refund then 1 else 0 end)
  where id = p_member_id;

  -- The class row loses the level; an emptied class goes, and a new primary is named if it was the primary.
  if v_row.levels <= 1 then
    if v_row.is_primary then
      select id into v_next_primary from public.character_classes
       where party_member_id = p_member_id and id <> v_row.id order by sort_order, created_at limit 1;
    end if;
    delete from public.character_spells where party_member_id = p_member_id and source_class_id = v_row.id;
    delete from public.character_classes where id = v_row.id;
    if v_next_primary is not null then
      update public.character_classes set is_primary = true where id = v_next_primary;
    end if;
  else
    update public.character_classes set
      levels = levels - 1,
      subclass_name = case when v_entry ? 'subclass' then null else subclass_name end,
      subclass_definition_id = case when v_entry ? 'subclass' then null else subclass_definition_id end,
      subclass_variant = case when v_entry ? 'subclass' or v_entry ? 'subclass_variant' then null else subclass_variant end
    where id = v_row.id;
  end if;
  return true;
end;
$_$;
