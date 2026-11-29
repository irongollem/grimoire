-- Removing a class undoes its levels, top down, from their records (#1306).
--
-- A level's record (`party_members.level_choices[n]`, keyed by the spent ordinal) holds everything that level gave
-- (#1309): its class and definition, `hp_gained`, the saving throws a first class added, its picks (`record`), skill
-- changes, weapon masteries, the tools and languages it granted, the spells it learned or its features added, and the
-- subclass and subclass option it chose. So taking a level back is reading its record back.
--
-- Levels are ordered (the maintainer): removing a class undoes every level from the top down to and including that
-- class's FIRST level, because later levels were taken on top of it. Wizard, Fighter, Wizard, Fighter, Wizard with the
-- Fighter removed undoes levels 5 to 2 and leaves Wizard 1. Every undone level becomes unspent, so the character keeps
-- its level and spends them again, in a new order, with each level's choices.
--
-- Old characters (the maintainer): undo applies what a record names, and refunds the level. A level with no record
-- stops the walk; the removed class's remaining levels are then refunded and its row deleted, with nothing else
-- touched. Anything a record does not name stays on the character for the DM.
--
-- The origin feat and starting equipment are creation's, not a level's, and no record names them, so undoing levels
-- never takes them back.
--
-- One Fact, One Place: no table or column. `private.undo_top_level` is the one place a level is undone in the database.

-- ── 1. Small list helpers, the SQL twins of storedPicks / transform / removeOne (levelUpChoices.ts) ──────────────
create function private.stored_picks(p_choices jsonb, p_key text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case jsonb_typeof(p_choices -> p_key)
           when 'string' then array[p_choices ->> p_key]
           when 'array' then coalesce((select array_agg(v #>> '{}') from jsonb_array_elements(p_choices -> p_key) v
                                        where jsonb_typeof(v) = 'string'), '{}')
           else '{}'::text[]
         end;
$$;

-- Removes one occurrence of p_value: the last when p_from_end, else the first.
create function private.remove_one(p_list text[], p_value text, p_from_end boolean)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_i integer := null;
  v_k integer;
begin
  if p_list is null then return '{}'; end if;
  if p_from_end then
    for v_k in reverse coalesce(array_length(p_list, 1), 0) .. 1 loop
      if p_list[v_k] = p_value then v_i := v_k; exit; end if;
    end loop;
  else
    v_i := array_position(p_list, p_value);
  end if;
  if v_i is null then return p_list; end if;
  return p_list[1 : v_i - 1] || p_list[v_i + 1 :];
end;
$$;

-- Swaps p_from[k] for p_to[k] in place (a replaced pick keeps its slot); surplus p_from is removed, surplus p_to
-- appended. Reverting a level calls it with the record's added and removed exchanged, surplus removed from the end.
create function private.transform_picks(p_list text[], p_from text[], p_to text[], p_from_end boolean)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_list text[] := coalesce(p_list, '{}');
  v_from text[] := coalesce(p_from, '{}');
  v_to text[] := coalesce(p_to, '{}');
  v_pairs integer := least(coalesce(array_length(v_from, 1), 0), coalesce(array_length(v_to, 1), 0));
  v_i integer;
  v_k integer;
begin
  for v_k in 1 .. v_pairs loop
    v_i := array_position(v_list, v_from[v_k]);
    if v_i is not null then v_list[v_i] := v_to[v_k]; else v_list := v_list || v_to[v_k]; end if;
  end loop;
  for v_k in v_pairs + 1 .. coalesce(array_length(v_from, 1), 0) loop
    v_list := private.remove_one(v_list, v_from[v_k], p_from_end);
  end loop;
  for v_k in v_pairs + 1 .. coalesce(array_length(v_to, 1), 0) loop
    v_list := v_list || v_to[v_k];
  end loop;
  return v_list;
end;
$$;

create function private.json_text_array(p jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce((select array_agg(v #>> '{}') from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) v), '{}');
$$;

-- The SQL twin of revertLevelChoices: class_choices with one level's picks, feats and swaps taken back.
create function private.revert_level_choices(p_choices jsonb, p_record jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_next jsonb := coalesce(p_choices, '{}');
  v_key text;
  v_delta jsonb;
  v_list text[];
  v_feat text;
  v_swaps jsonb;
begin
  for v_key, v_delta in select key, value from jsonb_each(coalesce(p_record -> 'choices', '{}')) loop
    -- Additions were appended, so surplus ones come off the end.
    v_list := private.transform_picks(private.stored_picks(v_next, v_key),
      private.json_text_array(v_delta -> 'added'), private.json_text_array(v_delta -> 'removed'), true);
    if coalesce(array_length(v_list, 1), 0) = 0 then v_next := v_next - v_key;
    else v_next := jsonb_set(v_next, array[v_key], to_jsonb(v_list)); end if;
  end loop;
  if jsonb_array_length(coalesce(p_record -> 'feats', '[]')) > 0 then
    v_list := private.stored_picks(v_next, 'feats');
    -- Appended last, so the newest occurrences are this level's.
    for v_feat in select jsonb_array_elements_text(p_record -> 'feats') loop
      v_list := private.remove_one(v_list, v_feat, true);
    end loop;
    if coalesce(array_length(v_list, 1), 0) = 0 then v_next := v_next - 'feats';
    else v_next := jsonb_set(v_next, '{feats}', to_jsonb(v_list)); end if;
  end if;
  if p_record ? 'swaps' and p_record -> 'swaps' <> '{}'::jsonb then
    v_swaps := coalesce(case when jsonb_typeof(v_next -> 'feature_swaps') = 'object' then v_next -> 'feature_swaps' end, '{}');
    select v_swaps - array_agg(k) into v_swaps from jsonb_object_keys(p_record -> 'swaps') k;
    if v_swaps = '{}'::jsonb then v_next := v_next - 'feature_swaps';
    else v_next := jsonb_set(v_next, '{feature_swaps}', v_swaps); end if;
  end if;
  return v_next;
end;
$$;

revoke execute on function private.stored_picks(jsonb, text), private.remove_one(text[], text, boolean),
  private.transform_picks(text[], text[], text[], boolean), private.json_text_array(jsonb),
  private.revert_level_choices(jsonb, jsonb) from public, anon, authenticated;

-- ── 2. Undo the top level ────────────────────────────────────────────────────
-- Takes back the level at the top of the character's spent levels, from its record, and returns true; returns false
-- (touching nothing) when that level has no record or its class row is gone, so a caller can stop walking. With
-- p_refund the level becomes unspent (a removal); without it the level is taken away (a de-level). The caller has
-- authorized and holds the member's row lock. Spell slots and class resources are caches the sheet rebuilds; the
-- caller clears them when no class is left.
create function private.undo_top_level(p_member_id uuid, p_refund boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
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
    current_hp = least(current_hp, v_new_max),
    class_choices = v_choices,
    skill_proficiencies = v_skills,
    weapon_masteries = v_masteries,
    tool_proficiencies = v_tools,
    languages = v_languages,
    saving_throw_proficiencies = v_saves,
    level_choices = level_choices - v_spent::text,
    proficiency_bonus = case when v_spent - 1 >= 1 then 2 + (v_spent - 2) / 4 else 2 end,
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
$$;

revoke execute on function private.undo_top_level(uuid, boolean) from public, anon, authenticated;

-- Undoes levels from the top down to and including p_floor (a spent ordinal), refunding each. Stops early at a level
-- with no record. Returns the spent ordinal it stopped above (p_floor - 1 when it reached the floor).
create function private.undo_levels_down_to(p_member_id uuid, p_floor integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_spent integer;
begin
  loop
    select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
    exit when v_spent < p_floor;
    exit when not private.undo_top_level(p_member_id, true);
  end loop;
  return v_spent;
end;
$$;

revoke execute on function private.undo_levels_down_to(uuid, integer) from public, anon, authenticated;

-- ── 3. Removing a class or subclass undoes its levels ───────────────────────
-- Restated whole from 20261129133358 with the class and subclass branches changed.
CREATE OR REPLACE FUNCTION public.remove_missing_character_content(p_review_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_review public.character_content_reviews%rowtype;
  v_pm public.party_members%rowtype;
  v_a record;
  v_pending integer;
  v_floor integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- The character is locked with the authorization inside the lock's own predicate, so a caller who may not act
  -- locks nothing and the decision is made on the row as it is locked. A missing review and one the caller may not
  -- act on are refused alike, so the answer says nothing about which ids exist.
  select * into v_review from public.character_content_reviews where id = p_review_id;
  if found then
    select * into v_pm from public.party_members pm
     where pm.id = v_review.party_member_id
       and coalesce(private.is_campaign_dm(v_review.campaign_id)
                    or pm.owner_user_id = v_uid
                    or (pm.owner_user_id is null and pm.user_id = v_uid), false)
       for update;
  end if;
  if v_review.id is null or v_pm.id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select * into v_review from public.character_content_reviews where id = p_review_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_a := private.assess_content(v_review.kind, v_review.ref, v_review.campaign_id, v_pm.owner_user_id);
  if v_a.approved or v_a.reason <> 'missing' then
    raise exception 'Only a choice that no longer exists can be removed this way';
  end if;

  case v_review.kind
    when 'species' then
      update public.party_members set species_id = null
       where id = v_review.party_member_id and species_id = v_review.ref;
    when 'spell' then
      delete from public.character_spells
       where party_member_id = v_review.party_member_id and spell_id = v_review.ref;
    when 'class' then
      -- Its levels come off from the top, down to and including this class's first level, each from its record and
      -- each refunded (private.undo_levels_down_to). The floor is the level that opened the class.
      v_floor := (select min(e.key::integer) from jsonb_each(v_pm.level_choices) e
                   where e.key ~ '^[0-9]+$'
                     and e.value ->> 'class_definition_id' = v_review.ref
                     and coalesce((e.value ->> 'is_new_class')::boolean, false));
      if v_floor is not null then
        perform private.undo_levels_down_to(v_review.party_member_id, v_floor);
      end if;
      -- What the records could not account for (an old character, a level with no record): the class's remaining
      -- levels are refunded and its row goes, with nothing else touched. Its class spells go first: a spell learned
      -- through a class that no longer exists has no source, and the spell triggers would raise on a class they
      -- cannot read. Capped at 20 for a character whose rows drifted.
      update public.party_members pm
         set unspent_levels = least(20, pm.unspent_levels + coalesce((
               select sum(cc.levels) from public.character_classes cc
                where cc.party_member_id = pm.id
                  and cc.class_definition_id = private.try_uuid(v_review.ref)), 0))
       where pm.id = v_review.party_member_id;
      delete from public.character_spells
       where party_member_id = v_review.party_member_id
         and source_class_id in (
           select cc.id from public.character_classes cc
            where cc.party_member_id = v_review.party_member_id
              and cc.class_definition_id = private.try_uuid(v_review.ref));
      delete from public.character_classes
       where party_member_id = v_review.party_member_id
         and class_definition_id = private.try_uuid(v_review.ref);
      -- With no class left, the derived caches have nothing to derive from; otherwise the sheet rebuilds them.
      if not exists (select 1 from public.character_classes where party_member_id = v_review.party_member_id) then
        update public.party_members set spell_slots = '[]'::jsonb, class_resources = '{}'::jsonb
         where id = v_review.party_member_id;
      end if;
    when 'subclass' then
      -- The levels from the one that chose this subclass come off the same way, so what its levels gave goes too.
      v_floor := (select min(e.key::integer) from jsonb_each(v_pm.level_choices) e
                   where e.key ~ '^[0-9]+$'
                     and e.value ? 'subclass'
                     and e.value ->> 'class_definition_id' in (
                       select cc.class_definition_id::text from public.character_classes cc
                        where cc.party_member_id = v_review.party_member_id
                          and cc.subclass_definition_id = private.try_uuid(v_review.ref)));
      if v_floor is not null then
        perform private.undo_levels_down_to(v_review.party_member_id, v_floor);
      end if;
      -- Whatever the records could not account for keeps its levels; the subclass itself goes.
      update public.character_classes
         set subclass_definition_id = null, subclass_name = null, subclass_variant = null
       where party_member_id = v_review.party_member_id
         and subclass_definition_id = private.try_uuid(v_review.ref);
    when 'feat' then
      update public.party_members pm set
        class_choices = private.class_choices_feat_mapped(pm.class_choices, v_review.ref, null),
        level_choices = private.level_choices_feat_mapped(pm.level_choices, v_review.ref, null)
       where pm.id = v_review.party_member_id;
    else
      -- A background is never missing: one somebody owns is cleared from the
      -- character by cleanup_background_references when its row goes, and a
      -- library background is not deleted in normal operation.
      raise exception 'Nothing to remove for this kind';
  end case;

  v_pending := private.review_party_member_content(v_review.party_member_id);
  perform private.seat_cleared_party_member(v_review.party_member_id);
  return v_pending;
end;
$function$;
