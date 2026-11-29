-- Nothing is handed to a character who has been set down (#1289).
--
-- A fallen or retired character is a `character_memorials` row with no `restored_at` (20261006222003). Both hand-over
-- functions checked only that the recipient was in the giver's campaign, so coins and items could be given to a
-- dead character: the pickers listed them, and a direct call would work whatever the pickers showed. Each function
-- is restated whole from the applied definition (give_coins from 20261101161919, give_inventory_item from
-- 20261027002130) with one check added after the campaign check. The party stash (a null recipient) is untouched,
-- and a set-down character may still give: that is how their pack is shared out.

CREATE OR REPLACE FUNCTION public.give_coins(p_from_member_id uuid, p_to_member_id uuid, p_coins jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_from public.party_members%rowtype;
  v_to_campaign uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_from from public.party_members where id = p_from_member_id;
  if not found or v_from.campaign_id is null
     or not private.can_write_pack(v_from.campaign_id, v_from.id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform 1 from public.party_members
   where id in (p_from_member_id, p_to_member_id)
   order by id
     for update;
  select * into v_from from public.party_members where id = p_from_member_id;
  if not found or v_from.campaign_id is null
     or not private.can_write_pack(v_from.campaign_id, v_from.id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_to_member_id = p_from_member_id then
    raise exception 'Give the coins to someone else' using errcode = '22023';
  end if;
  select pm.campaign_id into v_to_campaign from public.party_members pm where pm.id = p_to_member_id;
  if v_to_campaign is distinct from v_from.campaign_id then
    raise exception 'That character is not in this campaign' using errcode = '22023';
  end if;
  if exists (select 1 from public.character_memorials cm
              where cm.party_member_id = p_to_member_id and cm.restored_at is null) then
    raise exception 'That character is no longer in the party' using errcode = '22023';
  end if;

  if not private.valid_coins(p_coins)
     or private.coins_add(p_coins, '{}'::jsonb) = '{}'::jsonb then
    raise exception 'Give at least one coin' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each(p_coins) c
     where (c.value #>> '{}')::bigint > coalesce((v_from.coins->>c.key)::bigint, 0)
  ) then
    raise exception 'Not that many coins in the purse' using errcode = '22023';
  end if;

  update public.party_members
     set coins = private.coins_add(coins, (
       select jsonb_object_agg(c.key, -((c.value #>> '{}')::bigint)) from jsonb_each(p_coins) c))
   where id = p_from_member_id;
  update public.party_members
     set coins = private.coins_add(coins, p_coins)
   where id = p_to_member_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.give_inventory_item(p_item_id uuid, p_to_member_id uuid, p_quantity integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_row public.party_inventory%rowtype;
  v_to_campaign uuid;
  v_new_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  -- Authorized before anything is locked, so a caller cannot hold a lock on a row they
  -- have no business with; then locked and judged again, since it may have moved since.
  select * into v_row from public.party_inventory where id = p_item_id;
  if not found or not private.can_write_pack(v_row.campaign_id, v_row.carried_by) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select * into v_row from public.party_inventory where id = p_item_id for update;
  if not found or not private.can_write_pack(v_row.campaign_id, v_row.carried_by) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_to_member_id is not null then
    select pm.campaign_id into v_to_campaign from public.party_members pm where pm.id = p_to_member_id;
    if v_to_campaign is distinct from v_row.campaign_id then
      raise exception 'That character is not in this campaign' using errcode = '22023';
    end if;
    if exists (select 1 from public.character_memorials cm
                where cm.party_member_id = p_to_member_id and cm.restored_at is null) then
      raise exception 'That character is no longer in the party' using errcode = '22023';
    end if;
  end if;

  if p_quantity is not null and (p_quantity < 1 or p_quantity > v_row.quantity) then
    raise exception 'Give between 1 and % of these', v_row.quantity using errcode = '22023';
  end if;

  if v_row.carried_by is not distinct from p_to_member_id then
    return v_row.id;
  end if;

  -- Part of a stack: the rest stays put, a new row carries the given part.
  if p_quantity is not null and p_quantity < v_row.quantity then
    if v_row.is_container then
      raise exception 'A container is given whole' using errcode = '22023';
    end if;
    update public.party_inventory set quantity = quantity - p_quantity where id = v_row.id;
    insert into public.party_inventory (
      campaign_id, user_id, item_id, library_item_id, name, quantity, carried_by,
      location, notes, current_charges, is_identified, curse_revealed, quality
    ) values (
      v_row.campaign_id, v_uid, v_row.item_id, v_row.library_item_id, v_row.name, p_quantity, p_to_member_id,
      'backpack', v_row.notes, v_row.current_charges, v_row.is_identified, v_row.curse_revealed, v_row.quality
    )
    returning id into v_new_id;
    return v_new_id;
  end if;

  update public.party_inventory
     set carried_by = p_to_member_id,
         location = 'backpack',
         container_id = null,
         slot = null,
         is_equipped = false,
         is_attuned = false
   where id = v_row.id;

  -- Only what is in the container AND in the same pack goes with it: a row someone else
  -- carries (pointed into this bag by its own carrier) stays theirs.
  if v_row.is_container then
    with recursive inside as (
      select pi.id from public.party_inventory pi
       where pi.container_id = v_row.id and pi.carried_by is not distinct from v_row.carried_by
      union
      select pi.id from public.party_inventory pi join inside on pi.container_id = inside.id
       where pi.carried_by is not distinct from v_row.carried_by
    )
    update public.party_inventory
       set carried_by = p_to_member_id,
           slot = null,
           is_equipped = false,
           is_attuned = false
     where id in (select id from inside);
  end if;

  return v_row.id;
end;
$function$;
