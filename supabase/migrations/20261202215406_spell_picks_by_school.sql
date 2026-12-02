-- #1296: a class feature's spell pick can name no list (any class's list) and limit itself to schools, as a feat's pick
-- can ("a 1st-level divination or enchantment spell"), and the server's check of an always-prepared pick agrees.
--
-- 1. Where does this fact live today? `class_features.mechanics.choices[].pick` (`lists`, and now `schools`); the client
--    offers spells by it (levelUpChoices.ts spellOptions). The server's check, `validate_character_spell_source`, read
--    only `lists` through `private.feature_spell_picks`, so a pick with no lists refused every spell and schools were
--    never checked.
-- 2. Why no new column or table: the picks are read from the same jsonb; the function returns one row per pick (it pooled
--    them per spell level, which with schools would admit a spell no single pick allows) with two more facts each,
--    whether it takes any list and which schools it allows.
-- 3. What does it replace? The lists-only check, here.

drop function private.feature_spell_picks(uuid);
create function private.feature_spell_picks(p_class_row uuid) returns table(spell_level integer, lists text[], picks integer, any_list boolean, schools text[])
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
  with class_row as (
    select * from public.character_classes where id = p_class_row
  ),
  -- Every (feature, class level that grants it) the row has reached.
  granted as (
    select g.feature_id, g.at_level from private.class_row_features(p_class_row) g
  ),
  spell_choices as (
    select feature.id as feature_id, granted.at_level, choice.ordinality as choice_index, choice.value as choice
      from granted
      join public.class_features feature on feature.id = granted.feature_id and feature.kind = 'feature'
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(feature.mechanics -> 'choices') = 'array'
             then feature.mechanics -> 'choices' else '[]'::jsonb end) with ordinality choice(value, ordinality)
     where choice.value -> 'pick' ->> 'kind' = 'spell'
       and jsonb_typeof(choice.value -> 'pick' -> 'level') = 'number'
       and jsonb_typeof(choice.value -> 'pick' -> 'lists') = 'array'
  ),
  -- per_grant: `amount` at every level that grants the feature.
  -- known: the total at the row's level, once per choice (valueAtLevel).
  counted as (
    select (choice -> 'pick' ->> 'level')::integer as spell_level,
           choice -> 'pick' -> 'lists' as lists,
           choice -> 'pick' -> 'schools' as schools,
           case when jsonb_typeof(choice -> 'count' -> 'amount') = 'number'
                then (choice -> 'count' ->> 'amount')::integer else 0 end as picks
      from spell_choices
     where choice -> 'count' ->> 'kind' = 'per_grant'
    union all
    select distinct on (feature_id, choice_index)
           (choice -> 'pick' ->> 'level')::integer,
           choice -> 'pick' -> 'lists',
           choice -> 'pick' -> 'schools',
           coalesce((
             select case when jsonb_typeof(known.total) = 'number' then (known.total #>> '{}')::integer else 0 end
               from jsonb_each(case when jsonb_typeof(choice -> 'count' -> 'values') = 'object'
                                    then choice -> 'count' -> 'values' else '{}'::jsonb end) known(lvl, total), class_row
              where case when known.lvl ~ '^[0-9]{1,3}$' then known.lvl::integer <= class_row.levels else false end
              order by known.lvl::integer desc limit 1), 0)
      from spell_choices
     where choice -> 'count' ->> 'kind' = 'known'
  )
  -- One row per pick, each with its own lists and schools. Pooled per spell level, two picks would admit a spell neither
  -- does: "wizard list, divination" and "any list, enchantment" pooled say "any list, divination or enchantment", and a
  -- cleric divination spell passes. The count check sums `picks` per level over these rows as it did over the pool.
  select counted.spell_level,
         array(select distinct lower(list.name) from jsonb_array_elements_text(counted.lists) list(name)),
         greatest(counted.picks, 0),
         -- A pick with no lists takes a spell from any class's list (#1296).
         jsonb_array_length(counted.lists) = 0,
         -- A pick without schools takes any school (null); else only the schools it names.
         case when jsonb_typeof(counted.schools) = 'array'
              then array(select distinct lower(school.name) from jsonb_array_elements_text(counted.schools) school(name)) end
    from counted;
$_$;

comment on function private.feature_spell_picks(uuid) is 'The always-prepared spell picks a class row''s class and subclass features grant by its level, one row per pick: its spell level, its lists (lower-cased), how many, whether it takes any class''s list, and the schools it allows (null: any). A spell must fit one pick; validate_character_spell_limits sums the picks per level (#1027, #1296).';
revoke all on function private.feature_spell_picks(uuid) from public;

create or replace function public.validate_character_spell_source() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_class public.character_classes%rowtype;
  v_member public.party_members%rowtype;
  v_policy public.class_spellcasting_policies%rowtype;
  v_spell_level integer;
  v_spell_classes text[];
  v_spell_school text;
  v_spell_slots jsonb;
  v_cantrips_known integer[];
  v_row jsonb;
  v_max_spell_level integer := 0;
  v_index integer;
  v_subclass jsonb;
  v_enforce boolean := current_setting('grimoire.spell_limits', true) is distinct from 'suspended';
begin
  if new.source_type <> 'class' then
    if new.source_class_id is not null then raise exception 'Non-class spell grants cannot reference a source class'; end if;
    return new;
  end if;
  if new.source_class_id is null then raise exception 'Class spells require a source class'; end if;
  select * into v_class from public.character_classes
    where id = new.source_class_id and party_member_id = new.party_member_id;
  if not found then raise exception 'Spell source class does not belong to this character'; end if;
  select * into strict v_member from public.party_members where id = new.party_member_id;
  v_subclass := private.subclass_casting(v_class.party_member_id, v_class.class_name, v_class.class_definition_kind,
      v_class.class_definition_id, v_class.subclass_definition_id);

  select level, classes, school into v_spell_level, v_spell_classes, v_spell_school from public.library_spells where id = new.spell_id;
  if not found then select level, classes, school into v_spell_level, v_spell_classes, v_spell_school from public.spells where id::text = new.spell_id; end if;
  if not found then raise exception 'Spell does not exist'; end if;
  -- An always-prepared row skips the class list and every count, so it has to
  -- be one the server gave (a subclass grant) or one a class feature's spell
  -- pick admits. A copy or a conversion (limits suspended) carries rows as they
  -- stand, including ones written before this check existed.
  -- Only a new claim is checked: an insert, or an update that changes the spell,
  -- its class or the flag. Toggling anything else on a row that predates the
  -- check must not fail on it (#1027 review).
  if new.always_prepared and not new.granted_by_subclass and v_enforce
     and (tg_op = 'INSERT' or old.always_prepared is distinct from new.always_prepared
          or old.spell_id is distinct from new.spell_id
          or old.source_class_id is distinct from new.source_class_id)
     and not exists (
       select 1 from private.feature_spell_picks(new.source_class_id) pick
       where pick.spell_level = v_spell_level
         and (pick.any_list
              or exists (select 1 from unnest(coalesce(v_spell_classes, '{}'::text[])) spell_class
                         where lower(spell_class) = any (pick.lists)))
         and (pick.schools is null or lower(v_spell_school) = any (pick.schools))
     ) then
    raise exception 'No feature of this % lets it take % as an always-prepared spell', v_class.class_name, new.spell_id
      using errcode = '42501';
  end if;
  if not new.always_prepared
     and not (v_class.class_name = any(coalesce(v_spell_classes, '{}'::text[])))
     and not (v_subclass is not null and (v_subclass ->> 'list') = any(coalesce(v_spell_classes, '{}'::text[])))
     and not (
       v_class.subclass_definition_id is not null
       and exists (
         select 1
         from public.custom_subclasses subclass,
              lateral (
                select case when jsonb_typeof(subclass.expanded_spells) = 'object'
                            then subclass.expanded_spells else '{}'::jsonb end as tiers
                union all
                select case when v_class.subclass_variant is not null
                                 and jsonb_typeof(subclass.expanded_spell_variants) = 'object'
                                 and jsonb_typeof(subclass.expanded_spell_variants -> v_class.subclass_variant) = 'object'
                            then subclass.expanded_spell_variants -> v_class.subclass_variant else '{}'::jsonb end
              ) lists,
              jsonb_each(lists.tiers) tier(spell_level, ids),
              jsonb_array_elements_text(case when jsonb_typeof(tier.ids) = 'array'
                                             then tier.ids else '[]'::jsonb end) listed(spell_id)
         where subclass.id = v_class.subclass_definition_id and listed.spell_id = new.spell_id
       )
     ) then
    raise exception '% is not on the % spell list', new.spell_id, v_class.class_name;
  end if;

  if v_class.class_definition_kind = 'system' then
    select policy.* into v_policy from public.class_spellcasting_policies policy
    where policy.ruleset = private.party_member_ruleset(v_member.id) and policy.class_name = v_class.class_name;
  end if;
  if v_policy.ruleset is not null then
    if v_spell_level = 0 and v_policy.cantrip_limit is null and not new.always_prepared then
      raise exception '% does not have a cantrip progression', v_class.class_name;
    end if;
    v_max_spell_level := v_policy.max_spell_level[least(v_class.levels, 20)];
  else
    if v_class.class_definition_kind = 'system' then
      select spell_slots, cantrips_known into v_spell_slots, v_cantrips_known
      from public.system_classes where class_name = v_class.class_name
        and id = v_class.class_definition_id limit 1;
    else
      select spell_slots, cantrips_known into v_spell_slots, v_cantrips_known
      from public.custom_classes where id = v_class.class_definition_id;
    end if;
    -- A class that does not cast takes its subclass's casting (a third caster):
    -- the same test as the other three functions (subclass_casting is null
    -- unless the class casts nothing), never "the class has no slot table".
    if v_subclass is not null then
      v_spell_slots := v_subclass -> 'spell_slots';
      v_cantrips_known := private.jsonb_int_array(v_subclass -> 'cantrips_known');
    end if;
    if v_spell_slots is null then raise exception '% is not configured as a spellcasting class', v_class.class_name; end if;
    if v_spell_level = 0 then
      if v_cantrips_known is null and not new.always_prepared then raise exception '% does not have a cantrip progression', v_class.class_name; end if;
      return new;
    end if;
    v_row := v_spell_slots -> (least(v_class.levels, 20) - 1);
    if v_row is null or jsonb_typeof(v_row) <> 'array' then
      raise exception 'Missing spell-slot progression for % level %', v_class.class_name, v_class.levels;
    end if;
    if jsonb_array_length(v_row) > 0 then
      for v_index in 0..least(jsonb_array_length(v_row), 9) - 1 loop
        if coalesce((v_row ->> v_index)::integer, 0) > 0 then v_max_spell_level := v_index + 1; end if;
      end loop;
    end if;
  end if;
  if v_spell_level > 0 and v_spell_level > v_max_spell_level then
    raise exception 'A level-% % cannot acquire a level-% spell', v_class.levels, v_class.class_name, v_spell_level;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_character_spell_source() from public;
grant all on function public.validate_character_spell_source() to service_role;
