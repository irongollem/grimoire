-- Loot: one give_item, a split-the-purse card, and the acknowledgement of that card (#1437).
--
-- One Fact, One Place, answered up front:
--   1. Where does this fact live today? A claim is already recorded in
--      campaign_messages.metadata (item_drop and currency_drop: claimed_by_*,
--      claims[], quantity_remaining). A purse is party_members.coins. A pack row is
--      party_inventory / npc_inventory. Nothing here is a new fact.
--   2. Why can no existing table hold it? Nothing new needs holding. The split card is a
--      currency_drop message whose metadata carries `split` (share, remainder, members,
--      acks); the acknowledgement list is part of that card, so it lives on the message.
--   3. What does it replace? give_item_drop (a drop given to one hero) is dropped here;
--      give_item covers it and its only client caller is rewritten in the same change.
--
-- A drop taken out of a pack is that pack row on its way to another one, so what only the
-- row knew (charges, a revealed curse, attunement, the players' notes, what was inside a
-- container) travels in the drop's metadata; the row is consumed, so nothing is stored
-- twice. Only the server writes those keys (guard_server_drop_keys).
--
-- No new table and no new column, so no updated_at trigger, RLS or grant block is due.
-- The one new trigger (guard_server_drop_keys) is on campaign_messages and only strips.
--
-- The new functions below are SECURITY DEFINER with search_path '' and authorize first, with
-- coalesce on every predicate, so that an absent row refuses.

-- ── give_item ───────────────────────────────────────────────────────────────
drop function if exists public.give_item_drop(uuid, uuid, text, text, jsonb);

create function public.give_item(
  p_campaign_id uuid,
  p_mode text,
  p_party_member_id uuid,
  p_quantity integer,
  p_sender_name text,
  p_metadata jsonb,
  p_source_kind text default null,
  p_source_id uuid default null
) returns public.campaign_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sender text := coalesce(nullif(btrim(p_sender_name), ''), 'Dungeon Master');
  v_member public.party_members;
  v_pi public.party_inventory;
  v_ni public.npc_inventory;
  v_meta jsonb;
  v_contents jsonb;
  v_given boolean;
  v_row public.campaign_messages;
begin
  -- Giving is the DM's move. coalesce: a NULL here must refuse, never fall through.
  if not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Only the DM can give a drop' using errcode = '42501';
  end if;

  if p_mode is null or p_mode not in ('free', 'roll', 'stash', 'hero') then
    raise exception 'Unknown way to give a drop' using errcode = '22023';
  end if;
  v_given := p_mode in ('stash', 'hero');

  if p_mode = 'hero' then
    select * into v_member from public.party_members pm
     where pm.id = p_party_member_id and pm.campaign_id = p_campaign_id;
    if v_member.id is null then
      raise exception 'That character is not in this campaign' using errcode = '22023';
    end if;
    if exists (select 1 from public.character_memorials cm
                where cm.party_member_id = v_member.id and cm.restored_at is null) then
      raise exception 'That character is no longer in the party' using errcode = '22023';
    end if;
  elsif p_party_member_id is not null then
    raise exception 'Only a hero can be named for this' using errcode = '22023';
  end if;

  if p_mode = 'roll' and not exists (
    select 1 from public.campaign_rules cr
     where cr.campaign_id = p_campaign_id and cr.rule_key = 'need_or_greed' and cr.enabled
  ) then
    raise exception 'Need or Greed is off' using errcode = '22023';
  end if;

  if p_quantity is null or p_quantity < 1 then
    raise exception 'Give at least one' using errcode = '22023';
  end if;
  if jsonb_typeof(p_metadata) is distinct from 'object' then
    raise exception 'A drop needs an item name' using errcode = '22023';
  end if;

  -- Fresh and unclaimed whatever the client sent; never a roll (this is a definer, so the
  -- trigger does not strip one for us). The roll mode is ours to set.
  v_meta := (p_metadata - 'roll' - 'thrown' - 'npc_id' - 'roll_mode' - 'split' - 'attuned_member_id'
                        - 'current_charges' - 'curse_revealed' - 'notes' - 'contents' - 'contents_from') || jsonb_build_object(
    'quantity', p_quantity,
    'quantity_remaining', p_quantity,
    'claims', '[]'::jsonb,
    'claimed_by_user_id', null,
    'claimed_by_name', null,
    'claimed_party_member_id', null
  );

  if p_source_kind is null then
    if nullif(btrim(v_meta->>'item_name'), '') is null then
      raise exception 'A drop needs an item name' using errcode = '22023';
    end if;
  elsif p_source_id is null then
    raise exception 'Name the item to give' using errcode = '22023';
  elsif p_source_kind = 'party' then
    select * into v_pi from public.party_inventory pi
     where pi.id = p_source_id and pi.campaign_id = p_campaign_id
       for update;
    if v_pi.id is null then
      raise exception 'That item is not in this campaign' using errcode = '22023';
    end if;
    if p_quantity > v_pi.quantity then
      raise exception 'Give between 1 and % of these', v_pi.quantity using errcode = '22023';
    end if;
    if v_pi.is_container and p_quantity < v_pi.quantity then
      raise exception 'A container is given whole' using errcode = '22023';
    end if;
    -- Identity comes from the row, never from the client.
    v_meta := (v_meta - 'item_id' - 'library_item_id' - 'base_library_item_id' - 'quality'
                      - 'is_identified' - 'is_container') || jsonb_build_object(
      'item_name', v_pi.name,
      'item_id', v_pi.item_id,
      'library_item_id', v_pi.library_item_id,
      'base_library_item_id', v_pi.base_library_item_id,
      'quality', v_pi.quality,
      'is_identified', v_pi.is_identified,
      'is_container', v_pi.is_container
    );
    -- What the delivery needs to rebuild the row. The notes are the pack's, which the
    -- players already read; attunement is kept only if the same character gets it back.
    v_meta := v_meta || jsonb_strip_nulls(jsonb_build_object(
      'current_charges', v_pi.current_charges,
      'curse_revealed', nullif(v_pi.curse_revealed, false),
      'notes', v_pi.notes,
      'attuned_member_id', case when v_pi.is_attuned then v_pi.carried_by end));
  elsif p_source_kind = 'npc' then
    select * into v_ni from public.npc_inventory ni
     where ni.id = p_source_id and ni.campaign_id = p_campaign_id
       for update;
    if v_ni.id is null then
      raise exception 'That item is not in this campaign' using errcode = '22023';
    end if;
    if p_quantity > v_ni.quantity then
      raise exception 'Give between 1 and % of these', v_ni.quantity using errcode = '22023';
    end if;
    -- npc_inventory.notes are the DM's private notes: they stay behind, never in a drop.
    v_meta := (v_meta - 'item_id' - 'library_item_id' - 'base_library_item_id' - 'quality'
                      - 'is_identified' - 'is_container') || jsonb_build_object(
      'item_name', v_ni.name,
      'item_id', v_ni.item_id,
      'library_item_id', v_ni.library_item_id,
      'base_library_item_id', v_ni.base_library_item_id,
      'is_container', false
    );
  else
    raise exception 'Unknown place to give from' using errcode = '22023';
  end if;

  -- A definer skips the "shown to this campaign" triggers on messages and packs, so the
  -- check is made here, over every id the message would count as shown (item_id and
  -- rolled_atoms): an id the DM could not have put in a pack by hand would otherwise make
  -- another member's private item readable by the whole table. A party row's own item is
  -- in a pack already. A campaign's own item counts, so a co-DM can give it.
  if exists (
    select 1 from private.message_item_ids(v_meta) x(id)
     where not private.item_shown_to_campaign(x.id, p_campaign_id)
       and not exists (select 1 from public.items i where i.id = x.id and i.campaign_id = p_campaign_id)
  ) then
    raise exception 'That item has not been shown to this campaign' using errcode = '42501';
  end if;

  -- The pack row leaves in this transaction, so a failure below leaves the pack as it was.
  -- Handed to a hero or the stash it goes quietly, as it always has: nothing is posted, the
  -- pack shows it arriving. A party row is then MOVED (give_inventory_item keeps its
  -- charges, notes, curse state and contents).
  if p_source_kind = 'party' then
    if v_given then
      if v_pi.carried_by is not distinct from v_member.id then
        raise exception 'They already carry that' using errcode = '22023';
      end if;
      perform public.give_inventory_item(v_pi.id, v_member.id, p_quantity);
      return null;
    end if;
    if v_pi.is_container then
      -- Remember what travels with it, then set everything inside loose in the carrier's
      -- pack: if nobody takes the drop, the contents are still there.
      select jsonb_agg(pi.id) into v_contents from public.party_inventory pi
       where pi.container_id = v_pi.id and pi.carried_by is not distinct from v_pi.carried_by;
      update public.party_inventory
         set container_id = null, location = 'backpack', slot = null, is_equipped = false, is_attuned = false
       where container_id = v_pi.id;
      if v_contents is not null then
        v_meta := v_meta || jsonb_build_object('contents', v_contents, 'contents_from', v_pi.carried_by);
      end if;
    end if;
    if p_quantity = v_pi.quantity then
      delete from public.party_inventory where id = v_pi.id;
    else
      update public.party_inventory set quantity = quantity - p_quantity where id = v_pi.id;
    end if;
  elsif p_source_kind = 'npc' then
    if p_quantity = v_ni.quantity then
      delete from public.npc_inventory where id = v_ni.id;
    else
      update public.npc_inventory set quantity = quantity - p_quantity where id = v_ni.id;
    end if;
  end if;

  if v_given then
    perform private.deliver_item_drop(p_campaign_id, v_uid, v_meta, v_member.id, p_quantity);
    return null;
  end if;

  -- 'roll' carries no roll_mode: stamp_need_or_greed adds the roll to a fresh DM drop when
  -- the rule is on (it kept `roll` because current_user is this function's owner, and we
  -- stripped any the client sent).
  if p_mode = 'free' then
    v_meta := v_meta || jsonb_build_object('roll_mode', 'free');
  end if;

  insert into public.campaign_messages (campaign_id, user_id, recipient_user_id, sender_name, message, type, metadata)
  values (p_campaign_id, v_uid, null, v_sender, 'dropped ' || (v_meta->>'item_name'), 'item_drop', v_meta)
  returning * into v_row;
  return v_row;
end;
$$;

comment on function public.give_item(uuid, text, uuid, integer, text, jsonb, text, uuid) is
  'The DM gives an item: free (grab it) or roll (Need or Greed) post a drop and return it; stash or hero deliver it quietly and return nothing. From nothing (conjured) or from a party / NPC pack row, which is consumed or moved in the same transaction (#1437).';

revoke all on function public.give_item(uuid, text, uuid, integer, text, jsonb, text, uuid) from public, anon;
grant execute on function public.give_item(uuid, text, uuid, integer, text, jsonb, text, uuid) to authenticated, service_role;

-- ── split_coins ─────────────────────────────────────────────────────────────
create function public.split_coins(
  p_campaign_id uuid,
  p_coins jsonb,
  p_label text,
  p_sender_name text
) returns public.campaign_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_currency jsonb;
  v_ids uuid[];
  v_members jsonb;
  v_n integer;
  v_share jsonb;
  v_remainder jsonb;
  v_given jsonb;
  v_row public.campaign_messages;
begin
  if not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Only the DM can split coins' using errcode = '42501';
  end if;

  v_currency := private.campaign_currency(p_campaign_id);
  if not coalesce(private.valid_coins(p_coins), false)
     or not coalesce(private.coins_known(p_coins, v_currency), false) then
    raise exception 'Invalid coins' using errcode = '22023';
  end if;

  -- Same recipients as give_coins: the living party. Locked in id order so two splits (or
  -- a split and a give) cannot deadlock.
  with locked as (
    select pm.id, pm.name from public.party_members pm
     where pm.campaign_id = p_campaign_id
       and not exists (select 1 from public.character_memorials cm
                        where cm.party_member_id = pm.id and cm.restored_at is null)
     order by pm.id
       for update
  )
  select array_agg(id order by id),
         jsonb_agg(jsonb_build_object('party_member_id', id, 'name', name) order by id)
    into v_ids, v_members
    from locked;
  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n = 0 then
    raise exception 'There is no one in the party to split with' using errcode = '22023';
  end if;

  select coalesce(jsonb_object_agg(e.key, (e.value #>> '{}')::bigint / v_n)
                    filter (where (e.value #>> '{}')::bigint / v_n > 0), '{}'::jsonb),
         coalesce(jsonb_object_agg(e.key, (e.value #>> '{}')::bigint % v_n)
                    filter (where (e.value #>> '{}')::bigint % v_n > 0), '{}'::jsonb),
         coalesce(jsonb_object_agg(e.key, ((e.value #>> '{}')::bigint / v_n) * v_n)
                    filter (where (e.value #>> '{}')::bigint / v_n > 0), '{}'::jsonb)
    into v_share, v_remainder, v_given
    from jsonb_each(p_coins) e;
  if v_share = '{}'::jsonb then
    raise exception 'Nothing to give each of them' using errcode = '22023';
  end if;

  update public.party_members
     set coins = private.coins_add(coins, v_share)
   where id = any (v_ids);

  insert into public.campaign_messages (campaign_id, user_id, recipient_user_id, sender_name, message, type, metadata)
  values (
    p_campaign_id, v_uid, null, coalesce(nullif(btrim(p_sender_name), ''), 'Dungeon Master'),
    'split ' || private.coins_text(v_given, v_currency) || ' between the party: '
      || private.coins_text(v_share, v_currency) || ' each',
    'currency_drop',
    jsonb_build_object(
      'label', nullif(btrim(p_label), ''),
      'coins', v_given,
      -- Claimed in the same breath, so claim_currency_drop answers 'Already claimed'.
      'claimed_by_user_id', v_uid::text,
      'claimed_by_name', coalesce(nullif(btrim(p_sender_name), ''), 'Dungeon Master'),
      'claimed_party_member_id', null,
      'split', jsonb_build_object(
        'share', v_share,
        'remainder', v_remainder,
        'members', v_members,
        'acks', '[]'::jsonb)))
  returning * into v_row;
  return v_row;
end;
$$;

comment on function public.split_coins(uuid, jsonb, text, text) is
  'The DM splits coins evenly between the living party in one transaction and posts one card; what does not divide stays with the DM (#1437).';

revoke all on function public.split_coins(uuid, jsonb, text, text) from public, anon;
grant execute on function public.split_coins(uuid, jsonb, text, text) to authenticated, service_role;

-- ── give_coins_drop ─────────────────────────────────────────────────────────
create function public.give_coins_drop(
  p_campaign_id uuid,
  p_party_member_id uuid,
  p_coins jsonb,
  p_label text,
  p_sender_name text
) returns public.campaign_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_member public.party_members;
  v_row public.campaign_messages;
begin
  if not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Only the DM can give coins' using errcode = '42501';
  end if;

  select * into v_member from public.party_members pm
   where pm.id = p_party_member_id and pm.campaign_id = p_campaign_id;
  if v_member.id is null then
    raise exception 'That character is not in this campaign' using errcode = '22023';
  end if;
  if exists (select 1 from public.character_memorials cm
              where cm.party_member_id = v_member.id and cm.restored_at is null) then
    raise exception 'That character is no longer in the party' using errcode = '22023';
  end if;

  if not coalesce(private.valid_coins(p_coins), false)
     or not coalesce(private.coins_known(p_coins, private.campaign_currency(p_campaign_id)), false)
     or private.coins_add(p_coins, '{}'::jsonb) = '{}'::jsonb then
    raise exception 'Give at least one coin' using errcode = '22023';
  end if;

  insert into public.campaign_messages (campaign_id, user_id, recipient_user_id, sender_name, message, type, metadata)
  values (
    p_campaign_id, v_uid, null, coalesce(nullif(btrim(p_sender_name), ''), 'Dungeon Master'),
    'gave ' || private.coins_text(p_coins, private.campaign_currency(p_campaign_id)) || ' to ' || v_member.name,
    'currency_drop',
    jsonb_build_object('label', nullif(btrim(p_label), ''), 'coins', p_coins))
  returning * into v_row;

  -- Claimed to the hero in the same transaction: the purse is credited by the one
  -- function that credits a claimed drop.
  perform public.claim_currency_drop(v_row.id, v_member.name, v_member.id);
  select * into v_row from public.campaign_messages where id = v_row.id;
  return v_row;
end;
$$;

comment on function public.give_coins_drop(uuid, uuid, jsonb, text, text) is
  'The DM gives coins to one hero: a currency drop posted already claimed, the purse credited in the same transaction (#1437).';

revoke all on function public.give_coins_drop(uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.give_coins_drop(uuid, uuid, jsonb, text, text) to authenticated, service_role;

-- ── ack_coin_split ──────────────────────────────────────────────────────────
create function public.ack_coin_split(p_message_id uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.campaign_messages;
  v_mine text[];
  v_acks jsonb;
  v_meta jsonb;
begin
  if v_uid is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_msg from public.campaign_messages m
   where m.id = p_message_id and m.type = 'currency_drop' and m.metadata ? 'split'
     for update;
  if v_msg.id is null then
    raise exception 'Split not found' using errcode = '22023';
  end if;
  if not coalesce(private.is_campaign_member(v_msg.campaign_id), false) then
    raise exception 'Not a campaign member' using errcode = '42501';
  end if;

  -- The listed characters this caller plays or owns.
  select coalesce(array_agg(m.value ->> 'party_member_id'), '{}'::text[])
    into v_mine
    from jsonb_array_elements(coalesce(v_msg.metadata -> 'split' -> 'members', '[]'::jsonb)) m
   where exists (
     select 1 from public.party_members pm
      where pm.id = (m.value ->> 'party_member_id')::uuid
        and pm.campaign_id = v_msg.campaign_id
        and (
          pm.owner_user_id = v_uid
          or exists (
            select 1 from public.campaign_members cm
             where cm.campaign_id = v_msg.campaign_id
               and cm.user_id = v_uid
               and cm.party_member_id = pm.id
          )
        )
   );

  -- The DM may look and acknowledge nothing; anyone else must be one of the recipients.
  if coalesce(array_length(v_mine, 1), 0) = 0
     and not coalesce(private.is_campaign_dm(v_msg.campaign_id), false) then
    raise exception 'You are not part of this split' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x), '[]'::jsonb)
    into v_acks
    from (
      select jsonb_array_elements_text(coalesce(v_msg.metadata -> 'split' -> 'acks', '[]'::jsonb)) as x
      union
      select unnest(v_mine)
    ) u;

  v_meta := jsonb_set(v_msg.metadata, '{split,acks}', v_acks);
  update public.campaign_messages set metadata = v_meta where id = v_msg.id;
  return v_meta;
end;
$$;

comment on function public.ack_coin_split(uuid) is
  'A recipient of a split coin card marks their character as having seen it; idempotent (#1437).';

revoke all on function public.ack_coin_split(uuid) from public, anon;
grant execute on function public.ack_coin_split(uuid) to authenticated, service_role;

-- ── deliver_item_drop ───────────────────────────────────────────────────────
-- As before (#1112), and now it rebuilds what a pack row knew: charges, a revealed curse,
-- the players' notes and a container's contents. A row carrying any of those is never
-- poured into another stack, and nothing is poured onto a row that has them.
create or replace function private.deliver_item_drop(p_campaign_id uuid, p_user_id uuid, p_meta jsonb, p_party_member_id uuid, p_qty integer)
returns void
language plpgsql
set search_path = ''
as $$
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
  v_charges integer := (p_meta->>'current_charges')::integer;
  v_cursed boolean := coalesce((p_meta->>'curse_revealed')::boolean, false);
  v_notes text := p_meta->>'notes';
  v_contents uuid[] := array(select e::uuid from jsonb_array_elements_text(coalesce(p_meta->'contents', '[]'::jsonb)) e);
  v_from uuid := nullif(p_meta->>'contents_from', '')::uuid;
  v_inside uuid[];
  v_existing uuid;
  v_new uuid;
begin
  if (v_item_id is not null or v_library_item_id is not null)
     and v_charges is null and not v_cursed and v_notes is null and cardinality(v_contents) = 0 then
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
      and current_charges is null
      and not curse_revealed
    limit 1;
  end if;

  if v_existing is not null then
    update public.party_inventory
    set quantity = quantity + p_qty
    where id = v_existing;
    return;
  end if;

  insert into public.party_inventory
    (campaign_id, user_id, item_id, library_item_id, base_library_item_id, name, quantity, carried_by, location,
     is_container, is_identified, is_attuned, quality, current_charges, curse_revealed, notes)
  values (
    p_campaign_id, p_user_id, v_item_id, v_library_item_id, v_base,
    p_meta->>'item_name', p_qty, p_party_member_id, 'backpack',
    v_container, v_identified, v_attuned, v_quality, v_charges, v_cursed, v_notes
  )
  returning id into v_new;

  -- Only what is still where it was left, loose in the backpack: a thing moved, equipped or
  -- attuned since is not pulled back. The first taker of a stack of containers gets what was inside.
  select array_agg(pi.id) into v_inside from public.party_inventory pi
   where pi.id = any (v_contents) and pi.campaign_id = p_campaign_id
     and pi.container_id is null and pi.carried_by is not distinct from v_from
     and pi.location = 'backpack' and not pi.is_equipped and not pi.is_attuned;
  if v_inside is null then
    return;
  end if;
  update public.party_inventory
     set container_id = v_new, location = 'container', carried_by = p_party_member_id,
         slot = null, is_equipped = false, is_attuned = false
   where id = any (v_inside);
  -- A bag inside the bag keeps what it holds.
  with recursive deeper as (
    select pi.id from public.party_inventory pi
     where pi.container_id = any (v_inside) and pi.carried_by is not distinct from v_from
    union
    select pi.id from public.party_inventory pi join deeper d on pi.container_id = d.id
     where pi.carried_by is not distinct from v_from
  )
  update public.party_inventory
     set carried_by = p_party_member_id, slot = null, is_equipped = false, is_attuned = false
   where id in (select id from deeper);
end;
$$;

-- ── guard_server_drop_keys ──────────────────────────────────────────────────
-- A split card is written only by split_coins, and what a pack row knew only by give_item.
-- A client insert keeps neither, so a player cannot forge a split, hand themselves a
-- revealed curse or charges, or name other rows as a drop's "contents" and pull them into
-- their own pack (the same stance stamp_need_or_greed takes on `roll`). Named
-- guard_server_drop_keys: BEFORE INSERT triggers run alphabetically, after
-- guard_server_rolled and before need_or_greed_stamp and zzz_items_shown, and none of
-- them reads these keys.
create function private.strip_server_drop_keys() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.metadata is not null and current_user in ('authenticated', 'anon') then
    if new.type = 'currency_drop' then
      new.metadata := new.metadata - 'split';
    elsif new.type = 'item_drop' then
      new.metadata := new.metadata - 'current_charges' - 'curse_revealed' - 'notes' - 'contents' - 'contents_from';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function private.strip_server_drop_keys() from public, anon, authenticated;

create trigger guard_server_drop_keys
  before insert on public.campaign_messages
  for each row execute function private.strip_server_drop_keys();

-- ── grab_item_drop: as it was, refusing a grab of nothing ───────────────────
create or replace function public.grab_item_drop(p_message_id uuid, p_qty integer, p_claimer_user_id uuid, p_claimer_name text, p_party_member_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_meta jsonb;
  v_campaign_id uuid;
  v_qty_orig int;
  v_qty_rem int;
  v_to_grab int;
  v_new_claim jsonb;
  v_new_meta jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- Retained because deployed clients still send it. It is deliberately ignored:
  -- the authenticated JWT remains the only source of claimant identity.
  perform p_claimer_user_id;

  select metadata, campaign_id into v_meta, v_campaign_id
  from public.campaign_messages
  where id = p_message_id and type = 'item_drop'
  for update;

  if v_meta is null then raise exception 'message not found'; end if;
  if not private.is_campaign_member(v_campaign_id) then
    raise exception 'Not a campaign member';
  end if;
  if private.loot_roll_open(v_meta) then
    raise exception 'This drop is being rolled for';
  end if;

  if p_party_member_id is not null then
    if not exists (
      select 1 from public.party_members pm
      where pm.id = p_party_member_id
        and pm.campaign_id = v_campaign_id
        and (
          pm.owner_user_id = auth.uid()
          or exists (
            select 1 from public.campaign_members cm
            where cm.campaign_id = v_campaign_id
              and cm.user_id = auth.uid()
              and cm.party_member_id = p_party_member_id
          )
        )
    ) then
      raise exception 'Cannot grab an item to a member you do not control';
    end if;
  end if;

  v_qty_orig := coalesce((v_meta->>'quantity')::int, 1);
  v_qty_rem := coalesce((v_meta->>'quantity_remaining')::int, v_qty_orig);

  if v_qty_rem <= 0 then raise exception 'stack exhausted'; end if;
  -- Below zero means all of it; zero would deliver an empty row, a container's contents with it.
  if p_qty = 0 then raise exception 'Grab at least one'; end if;

  if p_qty < 0 or p_qty >= v_qty_rem then
    v_to_grab := v_qty_rem;
  else
    v_to_grab := p_qty;
  end if;

  v_new_claim := jsonb_build_object(
    'user_id', auth.uid(),
    'name', p_claimer_name,
    'party_member_id', p_party_member_id,
    'qty', v_to_grab,
    'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );

  v_new_meta := v_meta
    || jsonb_build_object('quantity_remaining', v_qty_rem - v_to_grab)
    || jsonb_build_object(
      'claims', coalesce(v_meta->'claims', '[]'::jsonb) || jsonb_build_array(v_new_claim)
    );

  update public.campaign_messages set metadata = v_new_meta where id = p_message_id;

  perform private.deliver_item_drop(v_campaign_id, auth.uid(), v_meta, p_party_member_id, v_to_grab);

  return jsonb_build_object(
    'qty_grabbed', v_to_grab,
    'quantity_remaining', v_qty_rem - v_to_grab
  );
end;
$$;
