-- #1292 PR 2c, decision 3: a caller names no member id.
--
-- `get_player_handouts(p_campaign_id, p_party_member_id)` and `get_player_npc_memories(p_npc_id, p_party_member_id)`
-- took the character to read as from the caller, and allowed a DM to name any member of the campaign. They take the
-- same play-as argument as every other player read now (`p_play_as_member_id`, default null) and resolve it through
-- `private.reader_of`: the caller's seat, or (for the campaign's DM) the character played. A player that names a
-- character, their own included, is refused with 42501 by `reader_of`, as on every other read. The old argument
-- is gone, and so is the function-local test that compared it with the seat.
--
-- What stays: a stranger is refused first (42501 for handouts, the one message of `get_player_npc_memories`, which also
-- covers a missing NPC so a caller learns nothing of campaigns they are not in), and a member with no seat who is not
-- the DM is refused, as before; a DM who plays no one reads nothing.
-- No table or column is created.


drop function public.get_player_handouts(uuid, uuid);

CREATE FUNCTION public.get_player_handouts(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, title text, doc_type text, campaign_id uuid, kind text, theme text, updated_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_reader uuid;
begin
  if not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- The caller's seat, or the character the campaign's DM plays (a non-DM that names one is refused by reader_of).
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  if v_reader is null then
    -- A DM who plays no one reads as nobody; a member with no seat is refused, as before.
    if not coalesce(private.is_campaign_dm(p_campaign_id), false) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    return;
  end if;

  return query
    select d.id, d.title, d.doc_type, d.campaign_id, d.kind, d.theme, d.updated_at, d.created_at
      from public.scriptorium_documents d
     where d.campaign_id = p_campaign_id
       and private.in_audience(false, d.player_visible_to, v_reader)
     order by d.updated_at desc;
end;
$function$;

revoke execute on function public.get_player_handouts(uuid, uuid) from public, anon;
grant execute on function public.get_player_handouts(uuid, uuid) to authenticated, service_role;

drop function public.get_player_npc_memories(uuid, uuid);

CREATE FUNCTION public.get_player_npc_memories(p_npc_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, npc_id uuid, kind text, body text, session_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_campaign uuid;
  v_reader uuid;
begin
  -- The NPC's campaign decides who may ask. One message for a missing NPC and a foreign one, so a caller learns
  -- nothing about campaigns they are not in.
  select n.campaign_id into v_campaign from public.npcs n where n.id = p_npc_id;
  if auth.uid() is null
     or v_campaign is null
     or not (coalesce(private.is_campaign_dm(v_campaign), false) or coalesce(private.is_campaign_member(v_campaign), false)) then
    raise exception 'Not authorized';
  end if;
  -- The caller's seat, or the character the campaign's DM plays (a non-DM that names one is refused by reader_of).
  v_reader := private.reader_of(v_campaign, p_play_as_member_id);
  if v_reader is null then
    -- A DM who plays no one reads as nobody; a member with no seat is refused, as before.
    if not coalesce(private.is_campaign_dm(v_campaign), false) then
      raise exception 'Not authorized';
    end if;
    return;
  end if;

  return query
    select m.id, m.npc_id, m.kind, m.body, m.session_id, m.created_at
      from public.npc_memories m
     where m.npc_id = p_npc_id
       and m.campaign_id = v_campaign
       and private.in_audience(false, m.player_visible_to, v_reader)
     order by m.created_at;
end;
$function$;

revoke execute on function public.get_player_npc_memories(uuid, uuid) from public, anon;
grant execute on function public.get_player_npc_memories(uuid, uuid) to authenticated, service_role;
