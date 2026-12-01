-- Hit dice are spent per class (#1292, #1323 step three).
--
-- `party_members.hit_dice_remaining` was one count for the whole character, beside `character_classes.hit_dice_used`, which every row
-- carries and nothing has ever read or written. One count cannot say which die is left: a Fighter / Wizard rolled the first class's die
-- for all of them. The per-class count is the one the rules have (PHB 2014 p. 164, PHB 2024 p. 43), so it is the one that stays.
--
-- 1. Where does this fact live today? In both columns, of which only the character's was live.
-- 2. Why can no existing table hold it? One does: `character_classes`.
-- 3. What does it replace? `party_members.hit_dice_remaining`, dropped here, and its writers (creation, level-up, de-level, the rest
--    dialog). What is left is levels minus used.
--
-- A rest spends and returns them in the database, with the edition's rule: a 2024 long rest gives every die back, where the dialog gave
-- half in both editions.

-- The one count becomes a count per class: the primary class's dice are the first spent, the rest spill over to the other classes, so
-- nobody gets a spent die back.
update public.character_classes cc
   set hit_dice_used = least(cc.levels, greatest(0, s.spent - s.earlier))
  from (select o.id,
               sum(o.levels) over (partition by o.party_member_id) - pm.hit_dice_remaining as spent,
               coalesce(sum(o.levels) over (partition by o.party_member_id order by o.is_primary desc, o.levels desc, o.id
                                            rows between unbounded preceding and 1 preceding), 0) as earlier
          from public.character_classes o
          join public.party_members pm on pm.id = o.party_member_id) s
 where cc.id = s.id and s.spent > s.earlier;

alter table public.party_members drop column hit_dice_remaining;

comment on column public.character_classes.hit_dice_used is 'Hit dice of this class spent since they last came back. What is left is levels minus this.';


create or replace function private.guard_caretaker_party_member_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
declare
  v_new     jsonb;
  v_old     jsonb;
  v_changed text[];
begin
  if current_user not in ('authenticated', 'anon') or not private.plays_for_another(old.id) then
    return new;
  end if;

  v_new := to_jsonb(new);
  v_old := to_jsonb(old);
  select array_agg(k order by k) into v_changed
    from jsonb_object_keys(v_new) k
   where v_new -> k is distinct from v_old -> k
     and k <> all (array[
       'current_hp', 'temp_hp', 'current_initiative', 'conditions', 'inspiration',
       'death_save_successes', 'death_save_failures', 'coins',
       'spell_slots_used', 'temporary_spell_slots', 'resources_used', 'class_choices',
       'concentration', 'wildshape_state', 'wildshapes_used',
       'disguise_species_id', 'disguise_subrace', 'updated_at'
     ]);
  if v_changed is not null then
    raise exception 'A character you are looking after stays as its player built it (%)',
      array_to_string(v_changed, ', ')
      using errcode = '42501';
  end if;

  if new.class_choices is distinct from old.class_choices and exists (
    select 1
      from (select jsonb_object_keys(coalesce(new.class_choices, '{}'::jsonb)) as k
            union
            select jsonb_object_keys(coalesce(old.class_choices, '{}'::jsonb))) keys
     where new.class_choices -> keys.k is distinct from old.class_choices -> keys.k
       and keys.k !~ '_active$'
       and keys.k <> 'innate_sorcery_expires_at'
  ) then
    raise exception 'A character you are looking after keeps the choices its player made'
      using errcode = '42501';
  end if;

  return new;
end;
$_$;

create or replace function public.apply_level_up(p_member_id uuid, p_member_update jsonb, p_class_op jsonb DEFAULT NULL::jsonb, p_spell_rows jsonb DEFAULT '[]'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    max_hp = case when p_member_update ? 'max_hp' then (p_member_update->>'max_hp')::int else max_hp end,
    current_hp = case when p_member_update ? 'current_hp' then (p_member_update->>'current_hp')::int else current_hp end,
    str = case when p_member_update ? 'str' then (p_member_update->>'str')::int else str end,
    dex = case when p_member_update ? 'dex' then (p_member_update->>'dex')::int else dex end,
    con = case when p_member_update ? 'con' then (p_member_update->>'con')::int else con end,
    "int" = case when p_member_update ? 'int' then (p_member_update->>'int')::int else "int" end,
    wis = case when p_member_update ? 'wis' then (p_member_update->>'wis')::int else wis end,
    cha = case when p_member_update ? 'cha' then (p_member_update->>'cha')::int else cha end,
    class_choices = case when p_member_update ? 'class_choices' then p_member_update->'class_choices' else class_choices end,
    level_choices = case when p_member_update ? 'level_choices' then p_member_update->'level_choices' else level_choices end,
    skill_proficiencies = case when p_member_update ? 'skill_proficiencies' then p_member_update->'skill_proficiencies' else skill_proficiencies end,
    saving_throw_proficiencies = case when p_member_update ? 'saving_throw_proficiencies'
      then array(select jsonb_array_elements_text(p_member_update->'saving_throw_proficiencies')) else saving_throw_proficiencies end,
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
       subclass_name, subclass_definition_id, subclass_variant, levels, is_primary, sort_order)
    values (p_member_id, v_class_name, v_definition_id, v_definition_kind,
      p_class_op->>'subclass_name', nullif(p_class_op->>'subclass_definition_id', '')::uuid,
      nullif(p_class_op->>'subclass_variant', ''), v_new_class_level,
      coalesce((p_class_op->>'is_primary')::boolean, false),
      coalesce((p_class_op->>'sort_order')::int, 0))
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
$$;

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
      hit_dice_used = least(hit_dice_used, levels - 1),
      subclass_name = case when v_entry ? 'subclass' then null else subclass_name end,
      subclass_definition_id = case when v_entry ? 'subclass' then null else subclass_definition_id end,
      subclass_variant = case when v_entry ? 'subclass' or v_entry ? 'subclass_variant' then null else subclass_variant end
    where id = v_row.id;
  end if;
  return true;
end;
$_$;

drop function public.take_spellcasting_rest(uuid, text);
create function public.take_spellcasting_rest(p_party_member_id uuid, p_rest text, p_hit_dice jsonb default '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_member public.party_members%rowtype;
  v_resources jsonb := '{}'::jsonb;
  v_hit_dice integer;
  v_choices jsonb;
  v_ruleset text;
  v_sorcerer_level integer;
begin
  if p_rest not in ('short', 'long') then raise exception 'Invalid rest type'; end if;
  select * into v_member from public.party_members where id = p_party_member_id for update;
  if not found then raise exception 'Party member not found'; end if;
  if not coalesce((v_member.owner_user_id = (select auth.uid()) or (v_member.owner_user_id is null and v_member.user_id = (select auth.uid()))
    or private.is_campaign_dm(v_member.campaign_id)
    or exists (select 1 from public.campaign_members cm
      where cm.user_id = (select auth.uid()) and cm.party_member_id = v_member.id)), false)
  then raise exception 'Access denied'; end if;

  -- A long rest gives every slot back and ends the ones that were made; a short rest gives Pact Magic's back.
  if p_rest = 'long' then
    v_member.spell_slots_used := '{}'::jsonb;
    v_member.temporary_spell_slots := '{}'::jsonb;
  else
    v_member.spell_slots_used := coalesce((select jsonb_object_agg(u.key, u.value) from jsonb_each(v_member.spell_slots_used) u
                                            where u.key not like 'pact:%'), '{}'::jsonb);
  end if;

  -- A long rest gives every use back. A short rest gives a short-rest pool's back, and a long-rest pool its `short_rest_regain`
  -- (2024 Rage, Channel Divinity, Second Wind). The owner writes the column, so a value that is not a number counts as none.
  if p_rest = 'short' then
    select coalesce(jsonb_object_agg(r.key, jsonb_set(r.value, '{used}', to_jsonb(r.left_spent))), '{}'::jsonb) into v_resources
      from (select e.key, e.value, private.slot_count(e.value -> 'used') - private.slot_count(e.value -> 'short_rest_regain') as left_spent
              from jsonb_each(v_member.resources_used) e
             where e.value ->> 'rest' is distinct from 'short') r
     where r.left_spent > 0;
  end if;

  v_ruleset := private.party_member_ruleset(v_member.id);
  if p_rest = 'short' then
    -- The dice rolled, by class row: {"<class row id>": 2}.
    if jsonb_typeof(p_hit_dice) is distinct from 'object' or exists (
      select 1 from jsonb_each(p_hit_dice) d
       where not exists (select 1 from public.character_classes cc
                          where cc.party_member_id = p_party_member_id and cc.id::text = d.key
                            and jsonb_typeof(d.value) = 'number' and (d.value #>> '{}')::numeric between 0 and cc.levels - cc.hit_dice_used)
    ) then raise exception 'Not that many hit dice left' using errcode = '22023'; end if;
    update public.character_classes cc set hit_dice_used = cc.hit_dice_used + private.slot_count(p_hit_dice -> cc.id::text)
     where cc.party_member_id = p_party_member_id and p_hit_dice ? cc.id::text;
  elsif v_ruleset = '2024' then
    update public.character_classes set hit_dice_used = 0 where party_member_id = p_party_member_id and hit_dice_used > 0;
  else
    -- 2014: half the character's hit dice, at least one, the largest dice first.
    select greatest(1, sum(cc.levels) / 2)::integer into v_hit_dice from public.character_classes cc where cc.party_member_id = p_party_member_id;
    update public.character_classes cc set hit_dice_used = cc.hit_dice_used - back.n
      from (select o.id, least(o.hit_dice_used, greatest(0, v_hit_dice - (sum(o.hit_dice_used) over (order by d.hit_die desc nulls last, o.sort_order, o.id) - o.hit_dice_used))) as n
              from public.character_classes o
              left join lateral (select c.hit_die from public.system_classes c where o.class_definition_kind = 'system' and c.id = o.class_definition_id
                            union all
                            select c.hit_die from public.custom_classes c where o.class_definition_kind = 'custom' and c.id = o.class_definition_id) d on true
             where o.party_member_id = p_party_member_id) back
     where back.id = cc.id and back.n > 0;
  end if;

  v_choices := coalesce(v_member.class_choices, '{}'::jsonb);
  v_sorcerer_level := public.sorcerer_level(v_member);
  if v_ruleset = '2024' and v_sorcerer_level >= 5 then
    if p_rest = 'short' and coalesce((v_choices ->> 'sorcerous_restoration_used')::boolean, false) is not true then
      v_choices := jsonb_set(v_choices, '{sorcerous_restoration_available}', 'true'::jsonb, true);
    elsif p_rest = 'long' then
      v_choices := jsonb_set(jsonb_set(v_choices, '{sorcerous_restoration_available}', 'false'::jsonb, true),
        '{sorcerous_restoration_used}', 'false'::jsonb, true);
    end if;
  end if;

  -- Declarative state reset: `_turn`-suffixed keys are turn-scoped and never
  -- survive a long rest; a toggle (`<key>_active`: Rage, Innate Sorcery) lasts
  -- at most minutes, so no rest of an hour or more leaves one on; everything
  -- else resets per class_choice_rest_resets.
  select coalesce(jsonb_object_agg(kv.key,
    case when r.reset_action = 'set_false' or kv.key like '%\_active' escape '\'
         then 'false'::jsonb else kv.value end), '{}'::jsonb)
  into v_choices
  from jsonb_each(v_choices) kv
  left join public.class_choice_rest_resets r
    on r.choice_key = kv.key
   and (r.rest = p_rest or (p_rest = 'long' and r.rest = 'short'))
  where coalesce(r.reset_action, '') <> 'remove'
    and not (p_rest = 'long' and kv.key like '%\_turn' escape '\');

  update public.party_members set
    spell_slots_used = v_member.spell_slots_used,
    temporary_spell_slots = v_member.temporary_spell_slots,
    resources_used = v_resources,
    class_choices = v_choices
  where id = p_party_member_id;

  update public.character_spells set uses_remaining = uses_per_day
  where party_member_id = p_party_member_id and source_type <> 'class' and uses_per_day is not null
    and (resets_on = 'short_rest' or (p_rest = 'long' and resets_on = 'long_rest'));

  if p_rest = 'long' then
    -- Every rest surface opens the edition-defined preparation window as part
    -- of this transaction; it cannot be skipped by a second client request.
    perform public.open_spell_change_windows(p_party_member_id, 'long_rest');
  end if;

  return jsonb_build_object('spell_slots', public.spell_slots(v_member), 'resources_used', v_resources, 'class_choices', v_choices);
end;
$$;
revoke execute on function public.take_spellcasting_rest(uuid, text, jsonb) from public, anon;
grant execute on function public.take_spellcasting_rest(uuid, text, jsonb) to authenticated, service_role;
