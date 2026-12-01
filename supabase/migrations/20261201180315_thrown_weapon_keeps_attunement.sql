-- A thrown weapon comes back attuned to the character who threw it (#1372).
--
-- A throw takes the weapon off the thrower's row and leaves a chat drop; claiming it makes a new row, unattuned, so a magic weapon lost
-- its bonus until it was attuned again. The drop says who was attuned (`attuned_member_id` in its metadata, beside `is_identified`),
-- and only that character gets the attunement back. No column and no table: it is a fact of the throw, for as long as the drop lies there.
-- A delivered row also no longer merges into a stack whose attunement differs. Claiming a drop had its own copy of the delivery, so it goes
-- through deliver_item_drop as a grab does, and joins a stack of the same thing as a grab's units do.

create or replace function private.deliver_item_drop(p_campaign_id uuid, p_user_id uuid, p_meta jsonb, p_party_member_id uuid, p_qty integer) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_item_id uuid := nullif(p_meta->>'item_id', '')::uuid;
  v_library_item_id text := nullif(p_meta->>'library_item_id', '');
  v_base text := nullif(p_meta->>'base_library_item_id', '');
  -- A weapon that left someone's pack says whether they knew it; any other drop is known only when it is mundane.
  v_identified boolean := coalesce((p_meta->>'is_identified')::boolean, (p_meta->>'item_rarity') = 'mundane', false);
  v_container boolean := coalesce((p_meta->>'is_container')::boolean, false);
  -- An unknown word reads as standard rather than failing; the check constraint would
  -- refuse anything else anyway.
  v_quality text := case when p_meta->>'quality' in ('ruined', 'poor', 'standard', 'fine', 'masterwork')
                         then p_meta->>'quality' else 'standard' end;
  -- Throwing a weapon does not end attunement, so the character who was attuned to it still is when they pick it up.
  v_attuned boolean := coalesce(p_party_member_id::text = p_meta->>'attuned_member_id', false);
  v_existing uuid;
begin
  if v_item_id is not null or v_library_item_id is not null then
    select id into v_existing from public.party_inventory
    where campaign_id = p_campaign_id
      and item_id is not distinct from v_item_id
      and library_item_id is not distinct from v_library_item_id
      and base_library_item_id is not distinct from v_base
      and carried_by is not distinct from p_party_member_id
      and container_id is null
      and location in ('backpack', 'belt')
      and quality = v_quality
      and not is_equipped
      and is_identified = v_identified
      and is_attuned = v_attuned
      and is_container = v_container
    limit 1;
  end if;

  if v_existing is not null then
    update public.party_inventory
    set quantity = quantity + p_qty
    where id = v_existing;
  else
    insert into public.party_inventory
      (campaign_id, user_id, item_id, library_item_id, base_library_item_id, name, quantity, carried_by, location,
       is_container, is_identified, is_attuned, quality)
    values (
      p_campaign_id, p_user_id, v_item_id, v_library_item_id, v_base,
      p_meta->>'item_name', p_qty, p_party_member_id, 'backpack',
      v_container, v_identified, v_attuned, v_quality
    );
  end if;
end;
$$;

create or replace function public.claim_item_drop(p_message_id uuid, p_claimer_name text, p_party_member_id uuid DEFAULT NULL::uuid, p_npc_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_msg  public.campaign_messages;
  v_meta jsonb;
  v_qty  integer;
begin
  select * into v_msg from public.campaign_messages
  where id = p_message_id and type = 'item_drop'
  for update;

  if v_msg is null then raise exception 'Drop not found'; end if;
  if not private.is_campaign_member(v_msg.campaign_id) then
    raise exception 'Not a campaign member';
  end if;

  v_meta := coalesce(v_msg.metadata, '{}'::jsonb);
  if private.loot_roll_open(v_meta) then
    raise exception 'This drop is being rolled for';
  end if;
  v_qty := coalesce((v_meta->>'quantity_remaining')::int, (v_meta->>'quantity')::int, 1);
  if v_meta->>'claimed_by_user_id' is not null or v_qty <= 0 then
    raise exception 'Already claimed';
  end if;

  v_meta := v_meta || jsonb_build_object(
    'claimed_by_user_id',      auth.uid()::text,
    'claimed_by_name',         p_claimer_name,
    'claimed_party_member_id', p_party_member_id,
    'npc_id',                  p_npc_id,
    'quantity_remaining',      0
  );
  -- A stacked drop names its takers in `claims`; a claim takes the rest, so it
  -- records itself there as a grab does.
  if v_meta ? 'claims' then
    v_meta := v_meta || jsonb_build_object('claims', coalesce(v_meta->'claims', '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'user_id', auth.uid()::text,
        'name', p_claimer_name,
        'party_member_id', p_party_member_id,
        'qty', v_qty,
        'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )));
  end if;
  update public.campaign_messages set metadata = v_meta where id = p_message_id;

  if p_npc_id is not null then
    -- Giving a drop to an NPC is the DM's move: NPC inventory is the DM's to
    -- write (npc_inventory_insert), and a player who could do it here could
    -- also take a drop away from the party (found in #964's pre-push audit).
    if not coalesce(private.is_campaign_dm(v_msg.campaign_id), false) then
      raise exception 'Only the DM can give a drop to an NPC';
    end if;
    insert into public.npc_inventory (campaign_id, user_id, npc_id, item_id, library_item_id, base_library_item_id, name, quantity, notes)
    values (
      v_msg.campaign_id, auth.uid(), p_npc_id,
      nullif(v_meta->>'item_id', '')::uuid,
      nullif(v_meta->>'library_item_id', ''),
      nullif(v_meta->>'base_library_item_id', ''),
      v_meta->>'item_name',
      v_qty,
      null
    );
  else
    -- A player delivers only to their OWN character (owned or linked); the DM may
    -- give to any character of the campaign. A null member is a stash claim (any
    -- campaign member may stash).
    if p_party_member_id is not null then
      if not exists (
        select 1 from public.party_members pm
        where pm.id = p_party_member_id
          and pm.campaign_id = v_msg.campaign_id
          and (
            pm.owner_user_id = auth.uid()
            or exists (
              select 1 from public.campaign_members cm
              where cm.campaign_id = v_msg.campaign_id
                and cm.user_id = auth.uid()
                and cm.party_member_id = p_party_member_id
            )
            or coalesce(private.is_campaign_dm(v_msg.campaign_id), false)
          )
      ) then
        raise exception 'Cannot claim an item to a member you do not control';
      end if;
    end if;

    perform private.deliver_item_drop(v_msg.campaign_id, auth.uid(), v_meta, p_party_member_id, v_qty);
  end if;

  return v_meta;
end;
$$;
