-- A character's level is its class rows plus the levels it holds unspent (#1291, wave 2).
--
-- One Fact, One Place (CLAUDE.md):
--   1. Where the fact lives: levels spent are `character_classes.levels`, one row per class. `party_members.level`
--      repeated their sum with nothing keeping the two equal (the client wrote it on create, level-up and de-level).
--   2. What is new: `party_members.unspent_levels`, the levels a character holds and has not given to a class (a
--      classless character's, a removed class's, and with #1298 a level the DM hands out). It is a column on the
--      row it describes, not a row in character_classes: the maintainer chose the column after a design review
--      (29 Nov 2026, on the issue), because a classless row would have made every reader of class rows skip it.
--   3. What it replaces: `party_members.level` goes. The level is derived by `public.level(party_members)`, which
--      PostgREST serves as a computed field, so a query that selects `level` keeps working and nothing stores it.
--
-- Semantics (the maintainer, 29 Nov 2026):
--   * Levelling up spends one unspent level if there is one, else adds a level (until #1298 gates it). Every class
--     starts at level one, the first included: a classless character spends what it holds one level at a time.
--   * De-level takes the level away (a correction, not a refund).
--   * A removed class's levels become unspent. Undoing what they gave is #1306.
--   * The memorial keeps the level as a snapshot (character_memorials.level).
--
-- One push: few users, so the moment an older open client errors on `level` during the deploy is accepted.

-- ── 1. Unspent levels, from what `level` held beyond the class rows ──────────
alter table public.party_members
  add column unspent_levels integer not null default 0
  constraint party_members_unspent_levels_check check (unspent_levels between 0 and 20);

comment on column public.party_members.unspent_levels is
  'Levels the character holds and has not given to a class. Its level is the sum of its character_classes rows plus this (public.level).';

-- A character whose `level` was above the sum of its class rows keeps the difference unspent (a classless character
-- all of it). One whose `level` was below the sum takes the sum: the sheet has shown the class rows since #1284.
update public.party_members pm
   set unspent_levels = least(20, pm.level - coalesce(s.spent, 0))
  from (select pm2.id, (select sum(cc.levels) from public.character_classes cc where cc.party_member_id = pm2.id) as spent
          from public.party_members pm2) s
 where s.id = pm.id
   and pm.level > coalesce(s.spent, 0);

alter table public.party_members drop column level;

-- ── 2. The level, derived ────────────────────────────────────────────────────
-- A computed field: `select=id,name,level` on party_members returns it. Invoker: it reads the class rows through
-- their own select policy, which admits whoever may read the character.
create function public."level"(p public.party_members)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select p.unspent_levels + coalesce((select sum(cc.levels) from public.character_classes cc where cc.party_member_id = p.id), 0)::integer;
$$;

comment on function public."level"(public.party_members) is
  'A character''s level: its class rows plus its unspent levels. Served by PostgREST as the computed field `level`.';

revoke execute on function public."level"(public.party_members) from public, anon;
grant execute on function public."level"(public.party_members) to authenticated, service_role;

-- ── 3. Level-up spends an unspent level, or adds one ─────────────────────────
-- Restated whole from the applied definition with the level taken out of the client's hands.
CREATE OR REPLACE FUNCTION public.apply_level_up(p_member_id uuid, p_member_update jsonb, p_class_op jsonb DEFAULT NULL::jsonb, p_spell_rows jsonb DEFAULT '[]'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_source_class_id uuid;
  v_class_name text;
  v_old_class_level integer;
  v_new_class_level integer;
  v_spent integer;
  v_required_spells integer;
  v_required_cantrips integer;
  v_submitted_spells integer;
  v_submitted_cantrips integer;
  v_definition_id uuid;
  v_definition_kind text;
  v_member public.party_members%rowtype;
  v_bad_feat text;
begin
  select * into v_member from public.party_members
  where id = p_member_id
    and (owner_user_id = v_uid or (owner_user_id is null and user_id = v_uid) or private.is_campaign_dm(campaign_id))
  for update;
  if not found then
    raise exception 'apply_level_up: not authorized for member %', p_member_id using errcode = '42501';
  end if;
  -- The level is not the client's to say. A level the character holds unspent is
  -- spent here; with none, a level is added (level at will, until #1298 has the
  -- DM hand levels out). Either way one class gains exactly one level below.
  if p_member_update is null then
    raise exception 'apply_level_up: a member update is required';
  end if;
  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  -- Judged on the level after this pass, held or not: spending a held level leaves the total where it was, adding one
  -- raises it by one. So a row already past 20 (which guard_level_cap refuses, but older data may hold) is stopped
  -- here with this error instead of passing to the commit-time cap.
  if v_spent + greatest(v_member.unspent_levels, 1) > 20 then
    raise exception 'apply_level_up: a character cannot pass level 20';
  end if;
  if p_class_op is null then
    raise exception 'apply_level_up: a source class operation is required';
  end if;

  -- Every feat the level adds must be a feat of the character's edition that
  -- its owner or its table may use. Which ones were added is the new list
  -- minus the old, counted, so a repeatable feat taken again is checked too.
  -- This keeps the level-up honest; it is not the access boundary (whoever may
  -- call this may also write class_choices directly). The approval review is:
  -- it benches a character holding a feat its table has not approved.
  if p_member_update ? 'class_choices' then
    select added.id into v_bad_feat
      from (
        select n.id from jsonb_array_elements_text(
          case when jsonb_typeof(p_member_update -> 'class_choices' -> 'feats') = 'array'
               then p_member_update -> 'class_choices' -> 'feats' else '[]'::jsonb end) with ordinality n(id, ord)
        except all
        select o.id from jsonb_array_elements_text(
          case when jsonb_typeof(v_member.class_choices -> 'feats') = 'array'
               then v_member.class_choices -> 'feats' else '[]'::jsonb end) with ordinality o(id, ord)
      ) added
     where not exists (
       select 1 from public.class_features f
        where f.id = private.try_uuid(added.id)
          and f.kind = 'feat'
          and (f.ruleset is null or f.ruleset = v_member.ruleset)
          and (f.user_id is null
               or f.user_id = coalesce(v_member.owner_user_id, v_member.user_id)
               or (v_member.campaign_id is not null and private.is_table_dm(v_member.campaign_id, f.user_id)
                   and (f.campaign_id is null or f.campaign_id = v_member.campaign_id))))
     limit 1;
    if v_bad_feat is not null then
      raise exception 'apply_level_up: % is not a feat this character can take', v_bad_feat using errcode = '22023';
    end if;
  end if;

  if p_class_op->>'op' = 'add' then
    v_class_name := nullif(p_class_op->>'class_name', '');
    v_definition_id := nullif(p_class_op->>'class_definition_id', '')::uuid;
    v_definition_kind := nullif(p_class_op->>'class_definition_kind', '');
    v_new_class_level := (p_class_op->>'levels')::integer;
    -- Every class starts at one, the first included: a classless character spends
    -- the levels it holds one at a time (Fighter 1, then 2), each with its choices.
    if v_new_class_level <> 1 then
      raise exception 'apply_level_up: a new class starts at level one';
    end if;
  elsif p_class_op->>'op' = 'update' then
    v_source_class_id := (p_class_op->>'id')::uuid;
    select class_name, levels, class_definition_id, class_definition_kind
      into v_class_name, v_old_class_level, v_definition_id, v_definition_kind
    from public.character_classes where id = v_source_class_id and party_member_id = p_member_id;
    if not found then raise exception 'apply_level_up: source class not found'; end if;
    v_new_class_level := (p_class_op->>'levels')::integer;
    if v_new_class_level <> v_old_class_level + 1 then
      raise exception 'apply_level_up: class level must increase by exactly one';
    end if;
  else
    raise exception 'apply_level_up: invalid class operation';
  end if;
  if v_class_name is null then raise exception 'apply_level_up: class name is required'; end if;

  select spell_count, cantrip_count into v_required_spells, v_required_cantrips
  from public.required_level_up_spell_choices(
    p_member_id, v_class_name, v_new_class_level, v_definition_kind, v_definition_id,
    -- The subclass this level leaves the row with: one chosen now counts already
    -- (an Eldritch Knight learns its first spells at the level it is chosen).
    case when p_class_op ? 'subclass_name'
      then nullif(p_class_op->>'subclass_definition_id', '')::uuid
      else (select cc.subclass_definition_id from public.character_classes cc
             where cc.id = v_source_class_id and cc.party_member_id = p_member_id) end
  );
  select
    count(distinct r->>'spell_id') filter (where public.character_spell_level(r->>'spell_id') > 0),
    count(distinct r->>'spell_id') filter (where public.character_spell_level(r->>'spell_id') = 0)
  into v_submitted_spells, v_submitted_cantrips
  from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
  where coalesce(r->>'source_type', 'class') = 'class'
    and not coalesce((r->>'always_prepared')::boolean, false);
  if v_submitted_spells <> v_required_spells or v_submitted_cantrips <> v_required_cantrips then
    raise exception 'apply_level_up: % level % requires % spell and % cantrip choices (received % and %)',
      v_class_name, v_new_class_level, v_required_spells, v_required_cantrips,
      v_submitted_spells, v_submitted_cantrips;
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
    where coalesce(r->>'source_type', 'class') = 'class'
      and nullif(r->>'source_class_id', '') is not null
      and (v_source_class_id is null or (r->>'source_class_id')::uuid <> v_source_class_id)
  ) then
    raise exception 'apply_level_up: spell choices must use the class being leveled';
  end if;
  if v_source_class_id is not null and exists (
    select 1 from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
    join public.character_spells existing
      on existing.party_member_id = p_member_id
      and existing.source_class_id = v_source_class_id
      and existing.source_type = 'class'
      and existing.spell_id = r->>'spell_id'
    where coalesce(r->>'source_type', 'class') = 'class'
      and not coalesce((r->>'always_prepared')::boolean, false)
  ) then
    raise exception 'apply_level_up: a required choice must be new for the source class';
  end if;

  update public.party_members set
    unspent_levels = greatest(unspent_levels - 1, 0),
    proficiency_bonus = case when p_member_update ? 'proficiency_bonus' then (p_member_update->>'proficiency_bonus')::int else proficiency_bonus end,
    max_hp = case when p_member_update ? 'max_hp' then (p_member_update->>'max_hp')::int else max_hp end,
    current_hp = case when p_member_update ? 'current_hp' then (p_member_update->>'current_hp')::int else current_hp end,
    hit_dice_remaining = case when p_member_update ? 'hit_dice_remaining' then (p_member_update->>'hit_dice_remaining')::int else hit_dice_remaining end,
    str = case when p_member_update ? 'str' then (p_member_update->>'str')::int else str end,
    dex = case when p_member_update ? 'dex' then (p_member_update->>'dex')::int else dex end,
    con = case when p_member_update ? 'con' then (p_member_update->>'con')::int else con end,
    "int" = case when p_member_update ? 'int' then (p_member_update->>'int')::int else "int" end,
    wis = case when p_member_update ? 'wis' then (p_member_update->>'wis')::int else wis end,
    cha = case when p_member_update ? 'cha' then (p_member_update->>'cha')::int else cha end,
    spell_slots = case when p_member_update ? 'spell_slots' then p_member_update->'spell_slots' else spell_slots end,
    class_resources = case when p_member_update ? 'class_resources' then p_member_update->'class_resources' else class_resources end,
    class_choices = case when p_member_update ? 'class_choices' then p_member_update->'class_choices' else class_choices end,
    level_choices = case when p_member_update ? 'level_choices' then p_member_update->'level_choices' else level_choices end,
    skill_proficiencies = case when p_member_update ? 'skill_proficiencies' then p_member_update->'skill_proficiencies' else skill_proficiencies end,
    weapon_masteries = case when p_member_update ? 'weapon_masteries'
      then array(select jsonb_array_elements_text(p_member_update->'weapon_masteries')) else weapon_masteries end,
    tool_proficiencies = case when p_member_update ? 'tool_proficiencies'
      then array(select jsonb_array_elements_text(p_member_update->'tool_proficiencies')) else tool_proficiencies end,
    languages = case when p_member_update ? 'languages'
      then array(select jsonb_array_elements_text(p_member_update->'languages')) else languages end
  where id = p_member_id;

  if p_class_op->>'op' = 'add' then
    insert into public.character_classes
      (party_member_id, class_name, class_definition_id, class_definition_kind,
       subclass_name, subclass_definition_id, subclass_variant, levels, is_primary, hit_dice_used, sort_order)
    values (p_member_id, v_class_name, v_definition_id, v_definition_kind,
      p_class_op->>'subclass_name', nullif(p_class_op->>'subclass_definition_id', '')::uuid,
      nullif(p_class_op->>'subclass_variant', ''), v_new_class_level,
      coalesce((p_class_op->>'is_primary')::boolean, false),
      coalesce((p_class_op->>'hit_dice_used')::int, 0), coalesce((p_class_op->>'sort_order')::int, 0))
    returning id into v_source_class_id;
  else
    update public.character_classes set levels = v_new_class_level,
      subclass_name = case when p_class_op ? 'subclass_name' then p_class_op->>'subclass_name' else subclass_name end,
      subclass_definition_id = case when p_class_op ? 'subclass_name'
        then nullif(p_class_op->>'subclass_definition_id', '')::uuid else subclass_definition_id end,
      subclass_variant = case when p_class_op ? 'subclass_variant'
        then nullif(p_class_op->>'subclass_variant', '') else subclass_variant end
    where id = v_source_class_id;
  end if;

  insert into public.character_spells
    (party_member_id, spell_id, is_known, is_prepared, always_prepared,
     source_class_id, source_type, source_label, uses_per_day, uses_remaining, resets_on, casting_ability)
  select p_member_id, r->>'spell_id', coalesce((r->>'is_known')::boolean, true),
    coalesce((r->>'is_prepared')::boolean, false), coalesce((r->>'always_prepared')::boolean, false),
    case when coalesce(r->>'source_type', 'class') = 'class'
      then coalesce(nullif(r->>'source_class_id', '')::uuid, v_source_class_id) else null end,
    coalesce(r->>'source_type', 'class'), r->>'source_label',
    nullif(r->>'uses_per_day', '')::int, nullif(r->>'uses_remaining', '')::int, nullif(r->>'resets_on', ''), nullif(r->>'casting_ability', '')
  from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
  on conflict do nothing;
end;
$function$;

-- ── 4. De-level no longer writes a level ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.apply_de_level(p_member_id uuid, p_member_update jsonb, p_class_op jsonb DEFAULT NULL::jsonb, p_spell_ids text[] DEFAULT '{}'::text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := (select auth.uid());
begin
  -- The character's owner, its creator while nobody owns it, or the DM of its table.
  if not exists (
    select 1 from party_members
    where id = p_member_id
      and (
        owner_user_id = v_uid
        or (owner_user_id is null and user_id = v_uid)
        or (campaign_id is not null and private.is_campaign_dm(campaign_id))
      )
  ) then
    raise exception 'apply_de_level: not authorized for member %', p_member_id
      using errcode = '42501';
  end if;

  -- What a level gave, de-level takes back: its picks live in class_choices,
  -- its Expertise in skill_proficiencies, its Weapon Mastery in weapon_masteries.
  -- Taking away only removes, so nothing here needs the feat check level-up has.
  update party_members set
    proficiency_bonus  = case when p_member_update ? 'proficiency_bonus'  then (p_member_update->>'proficiency_bonus')::int  else proficiency_bonus end,
    max_hp             = case when p_member_update ? 'max_hp'             then (p_member_update->>'max_hp')::int             else max_hp end,
    current_hp         = case when p_member_update ? 'current_hp'         then (p_member_update->>'current_hp')::int         else current_hp end,
    hit_dice_remaining = case when p_member_update ? 'hit_dice_remaining' then (p_member_update->>'hit_dice_remaining')::int else hit_dice_remaining end,
    str                = case when p_member_update ? 'str'                then (p_member_update->>'str')::int                else str end,
    dex                = case when p_member_update ? 'dex'                then (p_member_update->>'dex')::int                else dex end,
    con                = case when p_member_update ? 'con'                then (p_member_update->>'con')::int                else con end,
    "int"              = case when p_member_update ? 'int'                then (p_member_update->>'int')::int                else "int" end,
    wis                = case when p_member_update ? 'wis'                then (p_member_update->>'wis')::int                else wis end,
    cha                = case when p_member_update ? 'cha'                then (p_member_update->>'cha')::int                else cha end,
    spell_slots        = case when p_member_update ? 'spell_slots'        then p_member_update->'spell_slots'                else spell_slots end,
    class_resources    = case when p_member_update ? 'class_resources'    then p_member_update->'class_resources'            else class_resources end,
    class_choices      = case when p_member_update ? 'class_choices'      then p_member_update->'class_choices'              else class_choices end,
    level_choices      = case when p_member_update ? 'level_choices'      then p_member_update->'level_choices'              else level_choices end,
    skill_proficiencies = case when p_member_update ? 'skill_proficiencies' then p_member_update->'skill_proficiencies'      else skill_proficiencies end,
    weapon_masteries   = case when p_member_update ? 'weapon_masteries'
      then array(select jsonb_array_elements_text(p_member_update->'weapon_masteries')) else weapon_masteries end,
    tool_proficiencies = case when p_member_update ? 'tool_proficiencies'
      then array(select jsonb_array_elements_text(p_member_update->'tool_proficiencies')) else tool_proficiencies end,
    languages = case when p_member_update ? 'languages'
      then array(select jsonb_array_elements_text(p_member_update->'languages')) else languages end
  where id = p_member_id;

  if array_length(p_spell_ids, 1) is not null then
    delete from character_spells
    where party_member_id = p_member_id and spell_id = any(p_spell_ids);
  end if;

  if p_class_op is not null then
    if p_class_op->>'op' = 'delete' then
      delete from character_classes
      where id = (p_class_op->>'id')::uuid and party_member_id = p_member_id;
      if p_class_op ? 'promote_id' then
        update character_classes set is_primary = true
        where id = (p_class_op->>'promote_id')::uuid and party_member_id = p_member_id;
      end if;
    elsif p_class_op->>'op' = 'update' then
      -- A subclass is its definition: the name and the id clear together, or
      -- character_classes_subclass_pair_check refuses the whole de-level.
      update character_classes set
        levels        = (p_class_op->>'levels')::int,
        subclass_name = case when coalesce((p_class_op->>'clear_subclass')::boolean, false)
                             then null else subclass_name end,
        subclass_definition_id = case when coalesce((p_class_op->>'clear_subclass')::boolean, false)
                             then null else subclass_definition_id end
      where id = (p_class_op->>'id')::uuid and party_member_id = p_member_id;
    end if;
  end if;
end;
$function$;

-- ── 5. A removed class's levels become unspent ───────────────────────────────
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
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- Authorized on an unlocked read and locked after, so a caller who may not act holds no lock on another's row.
  select * into v_review from public.character_content_reviews where id = p_review_id;
  if not found then
    raise exception 'Nothing is waiting under that id';
  end if;

  select * into v_pm from public.party_members where id = v_review.party_member_id;
  if not coalesce(
    private.is_campaign_dm(v_review.campaign_id)
    or v_pm.owner_user_id = v_uid
    or (v_pm.owner_user_id is null and v_pm.user_id = v_uid),
    false
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select * into v_review from public.character_content_reviews where id = p_review_id for update;
  if not found then
    raise exception 'Nothing is waiting under that id';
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
      -- The levels it held become unspent, so the character keeps its level and
      -- spends them again. What those levels gave (HP, ability scores, feats) is
      -- not taken back yet: #1306. Capped at 20 for a character whose rows drifted.
      update public.party_members pm
         set unspent_levels = least(20, pm.unspent_levels + coalesce((
               select sum(cc.levels) from public.character_classes cc
                where cc.party_member_id = pm.id
                  and cc.class_definition_id = private.try_uuid(v_review.ref)), 0))
       where pm.id = v_review.party_member_id;
      -- The class row goes: a class is its definition, and this one has none
      -- left. The character keeps its level and is without a class until it
      -- takes one. Its class spells go first: a spell learned through a class
      -- that no longer exists has no source, and the foreign key's SET NULL on
      -- the row's delete would make the spell triggers raise on a class they
      -- cannot read, leaving a flag that could be neither approved nor removed.
      delete from public.character_spells
       where party_member_id = v_review.party_member_id
         and source_class_id in (
           select cc.id from public.character_classes cc
            where cc.party_member_id = v_review.party_member_id
              and cc.class_definition_id = private.try_uuid(v_review.ref));
      delete from public.character_classes
       where party_member_id = v_review.party_member_id
         and class_definition_id = private.try_uuid(v_review.ref);
    when 'subclass' then
      update public.character_classes
         set subclass_definition_id = null, subclass_name = null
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

-- ── 6. The memorial snapshots the derived level ──────────────────────────────
CREATE OR REPLACE FUNCTION public.set_character_down(p_party_member_id uuid, p_kind text, p_game_date text, p_real_date date, p_account text, p_last_blow text, p_last_words text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid      uuid := auth.uid();
  v_pm       public.party_members%rowtype;
  v_is_dm    boolean;
  v_is_owner boolean;
  v_prior    public.character_memorials%rowtype;
  v_has      boolean;
  v_id       uuid;
begin
  select * into v_pm from public.party_members where id = p_party_member_id;
  if v_uid is null or not found or v_pm.campaign_id is null then
    raise exception 'Access denied';
  end if;
  v_is_dm := coalesce(private.is_campaign_dm(v_pm.campaign_id), false);
  v_is_owner := coalesce(v_pm.owner_user_id = v_uid, false);
  if not (v_is_dm or v_is_owner) then
    raise exception 'Access denied';
  end if;
  -- NULL-safe: "p_kind not in (...)" answers NULL for a NULL kind and would let it through.
  if p_kind is null or p_kind not in ('fallen', 'retired') then
    raise exception 'Unknown kind';
  end if;
  if p_kind = 'fallen' and not v_is_dm then
    raise exception 'Only the DM marks a character fallen';
  end if;
  if (p_account is not null or p_last_blow is not null) and not v_is_dm then
    raise exception 'Only the DM writes the account';
  end if;
  if p_last_words is not null and not v_is_owner then
    raise exception 'Only the player writes the last words';
  end if;

  select * into v_prior from public.character_memorials
   where party_member_id = p_party_member_id for update;
  v_has := found;
  if v_has and v_prior.restored_at is null then
    raise exception 'Already in the Hall of the Fallen';
  end if;

  insert into public.character_memorials as m (
    party_member_id, campaign_id, owner_user_id, marked_by, kind, restored_at,
    game_date, real_date, account, last_blow, last_words, survived_by,
    player_name, character_name, portrait_url, portrait_focal_point,
    species_name, class_name, level, campaign_name
  )
  select
    v_pm.id, v_pm.campaign_id, v_pm.owner_user_id, v_uid, p_kind, null,
    nullif(btrim(p_game_date), ''), coalesce(p_real_date, current_date),
    nullif(btrim(p_account), ''), nullif(btrim(p_last_blow), ''), nullif(btrim(p_last_words), ''),
    case when p_kind = 'fallen' then array(
      select o.name from public.party_members o
       where o.campaign_id = v_pm.campaign_id and o.id <> v_pm.id
         and not exists (select 1 from public.character_memorials x
                          where x.party_member_id = o.id and x.restored_at is null)
       order by o.sort_order, o.name)
    else '{}'::text[] end,
    -- The player as the table knew them at this moment: their seat name, else
    -- their username, else the name a DM typed for a DM-run character.
    coalesce(
      (select nullif(btrim(cm.display_name), '') from public.campaign_members cm
        where cm.campaign_id = v_pm.campaign_id and cm.user_id = v_pm.owner_user_id),
      (select nullif(btrim(p.username), '') from public.profiles p where p.user_id = v_pm.owner_user_id),
      nullif(btrim(v_pm.player_name), '')),
    v_pm.name, v_pm.portrait_url, v_pm.portrait_focal_point,
    coalesce(
      (select s.name from public.species s where s.id::text = v_pm.species_id),
      (select ls.name from public.library_species ls where ls.id::text = v_pm.species_id)),
    -- The class as the table knew it: every class the character held, the first-chosen one first. Read from the
    -- class rows, the only place a class lives (#1291).
    (select case
              when count(*) = 0 then null
              when count(*) = 1 then min(cc.class_name)
              else string_agg(cc.class_name || ' ' || cc.levels, ' / '
                              order by cc.is_primary desc, cc.sort_order, cc.created_at, cc.id)
            end
       from public.character_classes cc where cc.party_member_id = v_pm.id),
    v_pm.unspent_levels + coalesce((select sum(cc.levels) from public.character_classes cc where cc.party_member_id = v_pm.id), 0),
    (select c.name from public.campaigns c where c.id = v_pm.campaign_id)
  on conflict (party_member_id) do update set
    campaign_id          = excluded.campaign_id,
    owner_user_id        = excluded.owner_user_id,
    marked_by            = excluded.marked_by,
    kind                 = excluded.kind,
    restored_at          = null,
    game_date            = excluded.game_date,
    real_date            = excluded.real_date,
    -- A field the caller did not send keeps what was written before the undo.
    account              = case when p_account is null then m.account else excluded.account end,
    last_blow            = case when p_last_blow is null then m.last_blow else excluded.last_blow end,
    last_words           = case when p_last_words is null then m.last_words else excluded.last_words end,
    survived_by          = excluded.survived_by,
    player_name          = excluded.player_name,
    character_name       = excluded.character_name,
    portrait_url         = excluded.portrait_url,
    portrait_focal_point = excluded.portrait_focal_point,
    species_name         = excluded.species_name,
    class_name           = excluded.class_name,
    level                = excluded.level,
    campaign_name        = excluded.campaign_name
  returning id into v_id;

  -- A character that fell before in another campaign: those mourners' rows
  -- belong to the old table.
  delete from public.memorial_mourners
   where memorial_id = v_id and campaign_id <> v_pm.campaign_id;

  -- Everyone at the table now is a mourner; the owner too, whatever their seat.
  insert into public.memorial_mourners (memorial_id, user_id, campaign_id)
  select v_id, u.user_id, v_pm.campaign_id
    from (select cm.user_id from public.campaign_members cm where cm.campaign_id = v_pm.campaign_id
          union
          select v_pm.owner_user_id where v_pm.owner_user_id is not null) u
  on conflict (memorial_id, user_id) do nothing;

  -- Each fall is announced afresh (the death notice reads tolled_at); the one
  -- who recorded it has already seen it.
  update public.memorial_mourners
     set tolled_at = case when user_id = v_uid then now() else null end
   where memorial_id = v_id;
end;
$function$;

-- ── 7. No character passes level 20 ──────────────────────────────────────────
-- `party_members.level` carried a 1..20 check; the derived level needs its own, and the sum spans two tables, so a
-- constraint trigger on each checks it at commit. Only the ceiling: a character is inserted before its first class
-- row in a separate request, so a moment at level 0 is legal. Deferred, so an RPC that moves a level from one table
-- to the other is judged on where it ends.
create function private.guard_level_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pm uuid;
  v_level integer;
begin
  -- Two statements, not a CASE: PL/pgSQL resolves every field a CASE names, and a party_members row has no
  -- party_member_id.
  if tg_table_name = 'party_members' then
    v_pm := new.id;
  else
    v_pm := new.party_member_id;
  end if;
  select pm.unspent_levels + coalesce((select sum(cc.levels) from public.character_classes cc where cc.party_member_id = pm.id), 0)
    into v_level
    from public.party_members pm where pm.id = v_pm;
  if v_level > 20 then
    raise exception 'A character cannot pass level 20 (this one would be level %)', v_level using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke execute on function private.guard_level_cap() from public, anon, authenticated;

create constraint trigger party_members_level_cap
  after insert or update of unspent_levels on public.party_members
  deferrable initially deferred
  for each row execute procedure private.guard_level_cap();

create constraint trigger character_classes_level_cap
  after insert or update of levels, party_member_id on public.character_classes
  deferrable initially deferred
  for each row execute procedure private.guard_level_cap();
