-- De-level takes back the subclass variant and the saving throws a level gave (#1309).
--
-- A level records the variant it chose (`level_choices[n].subclass_variant`, an affinity or a domain option), and the
-- client sends `clear_subclass_variant` when it takes that level back. Clearing a subclass clears its variant too: a
-- variant belongs to its subclass, and `character_classes_variant_needs_subclass` refuses one without it. Before this,
-- the variant outlived the level that chose it.
--
-- A first class gives its saving throws, recorded on that level (`level_choices[n].saves`); taking the level back
-- writes `saving_throw_proficiencies` without them, so the member update accepts that column too.
--
-- One Fact, One Place: no table or column; the function is restated whole from 20261129133358 with those changes.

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
    saving_throw_proficiencies = case when p_member_update ? 'saving_throw_proficiencies'
      then array(select jsonb_array_elements_text(p_member_update->'saving_throw_proficiencies')) else saving_throw_proficiencies end,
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
                             then null else subclass_definition_id end,
        subclass_variant = case when coalesce((p_class_op->>'clear_subclass')::boolean, false)
                                  or coalesce((p_class_op->>'clear_subclass_variant')::boolean, false)
                             then null else subclass_variant end
      where id = (p_class_op->>'id')::uuid and party_member_id = p_member_id;
    end if;
  end if;
end;
$function$;
