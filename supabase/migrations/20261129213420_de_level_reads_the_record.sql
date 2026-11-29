-- De-level takes the top level back from its record, in the database (#1306).
--
-- The browser used to work out what a de-level undoes and send absolute values (max HP, scores, class_choices,
-- skills, the class row's new level) for `apply_de_level` to write, trusting them, from a copy that could be minutes
-- old. The level's record (#1309) says exactly what the level gave, and `private.undo_top_level` (20261129213419)
-- reads it back under the character's row lock, as removing a class already does. So de-level is that undo without
-- the refund: the level is taken away (a correction, not a refund). One undo, not a browser copy and a database copy.
--
-- The browser sends only what it alone derives from the rules engine: the spell slots and class resource pools the
-- character has once the level is gone (`p_caches`: `spell_slots`, an array; `class_resources`, an object). Those
-- were worked out for the top level the browser saw, so it names that level (`p_expected_spent`, the levels spent on
-- classes) and a character that has moved on since (another tab levelled it, or took a level back) is refused rather
-- than given caches for a level it no longer has. A character's last class level is not de-levelled here, and a top
-- level with no record is refused (it cannot be undone exactly; the DM edits that character by hand).
--
-- One Fact, One Place: no table or column. The old four-argument function is dropped (no legacy).

drop function public.apply_de_level(uuid, jsonb, jsonb, text[]);

create function public.apply_de_level(p_member_id uuid, p_expected_spent integer, p_caches jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_spent integer;
begin
  -- The character's owner, its creator while nobody owns it, or the DM of its table. Locked while its level comes off.
  perform 1 from public.party_members
   where id = p_member_id
     and (owner_user_id = v_uid
          or (owner_user_id is null and user_id = v_uid)
          or (campaign_id is not null and coalesce(private.is_campaign_dm(campaign_id), false)))
   for update;
  if not found then
    raise exception 'apply_de_level: not authorized for member %', p_member_id using errcode = '42501';
  end if;

  if (p_caches ? 'spell_slots' and jsonb_typeof(p_caches -> 'spell_slots') <> 'array')
     or (p_caches ? 'class_resources' and jsonb_typeof(p_caches -> 'class_resources') <> 'object') then
    raise exception 'apply_de_level: spell_slots must be an array and class_resources an object' using errcode = '22023';
  end if;
  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  if v_spent is distinct from p_expected_spent then
    raise exception 'This character changed since the page was opened. Reload it and try again.' using errcode = '40001';
  end if;
  if v_spent <= 1 then
    raise exception 'apply_de_level: a character''s last class level is not taken back here' using errcode = '22023';
  end if;

  if not private.undo_top_level(p_member_id, false) then
    raise exception 'apply_de_level: level % has no record to take back', v_spent using errcode = '22023';
  end if;

  update public.party_members set
    spell_slots = case when p_caches ? 'spell_slots' then p_caches -> 'spell_slots' else spell_slots end,
    class_resources = case when p_caches ? 'class_resources' then p_caches -> 'class_resources' else class_resources end
  where id = p_member_id;
end;
$$;

revoke execute on function public.apply_de_level(uuid, integer, jsonb) from public, anon;
grant execute on function public.apply_de_level(uuid, integer, jsonb) to authenticated, service_role;
