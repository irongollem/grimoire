-- The level-up wizard asks the server how many spells and cantrips a level takes (#1287).
--
-- apply_level_up refuses a level whose picks do not match `required_level_up_spell_choices`. The wizard worked the
-- same two numbers out for itself, from its own copy of `system_classes` (cached for the life of the tab, and on
-- disk beyond it) and, for 2024, from a table restated in TypeScript. When 20261127195331 corrected the 2014 Cleric's
-- cantrips, every open tab still held the old row: the wizard asked for no cantrip at level 4, the server wanted one,
-- and the player met "apply_level_up: Cleric level 4 requires 0 spell and 1 cantrip choices (received 0 and 0)" with
-- no step to pick one in. One fact, one place: the wizard now reads the count from the function that enforces it.
--
-- One Fact, One Place (CLAUDE.md): no table and no column. A read over what already exists.
--
-- `required_level_up_spell_choices` stays as it is (not client-callable, no caller check: apply_level_up and the
-- service role call it). This wrapper is what a client calls, and it authorizes first, with apply_level_up's own
-- rule: the character's owner, its creator while nobody owns it, or the campaign's DM.

create function public.level_up_spell_requirements(
  p_member_id uuid,
  p_class_name text,
  p_new_class_level integer,
  p_definition_kind text default null,
  p_definition_id uuid default null,
  p_subclass_definition_id uuid default null
)
returns table (spell_count integer, cantrip_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not exists (
    select 1 from public.party_members pm
     where pm.id = p_member_id
       and (pm.owner_user_id = v_uid
            or (pm.owner_user_id is null and pm.user_id = v_uid)
            or (pm.campaign_id is not null and private.is_campaign_dm(pm.campaign_id)))
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
    select r.spell_count, r.cantrip_count
      from public.required_level_up_spell_choices(
        p_member_id, p_class_name, p_new_class_level, p_definition_kind, p_definition_id, p_subclass_definition_id) r;
end;
$$;

revoke execute on function public.level_up_spell_requirements(uuid, text, integer, text, uuid, uuid) from public, anon;
grant execute on function public.level_up_spell_requirements(uuid, text, integer, text, uuid, uuid) to authenticated, service_role;
