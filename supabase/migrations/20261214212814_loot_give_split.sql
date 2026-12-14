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
-- No new table and no new column, so no updated_at trigger, RLS or grant block is due.
-- The one new trigger (guard_coin_split) is on campaign_messages and only strips.
--
-- Every function below is SECURITY DEFINER with search_path '' and authorizes first, with
-- coalesce on every predicate (private.is_campaign_dm answers NULL for a caller who is not
-- a member of the campaign, and `not NULL` would fall through).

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
  v_claimer text;
  v_at text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_given boolean;
  v_moved boolean := false;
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
    v_claimer := v_member.name;
  elsif p_party_member_id is not null then
    raise exception 'Only a hero can be named for this' using errcode = '22023';
  else
    v_claimer := 'Party stash';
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
  v_meta := (p_metadata - 'roll' - 'thrown' - 'npc_id' - 'roll_mode' - 'split') || jsonb_build_object(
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
                      - 'is_identified' - 'is_container' - 'attuned_member_id') || jsonb_build_object(
      'item_name', v_pi.name,
      'item_id', v_pi.item_id,
      'library_item_id', v_pi.library_item_id,
      'base_library_item_id', v_pi.base_library_item_id,
      'quality', v_pi.quality,
      'is_identified', v_pi.is_identified,
      'is_container', v_pi.is_container
    );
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
    v_meta := (v_meta - 'item_id' - 'library_item_id' - 'base_library_item_id' - 'quality'
                      - 'is_identified' - 'is_container' - 'attuned_member_id') || jsonb_build_object(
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
  -- check is made here: an item id the DM could not have put in a pack by hand would
  -- otherwise make another member's private item readable by the whole table. A party row
  -- is in a pack already. A campaign's own item counts, so a co-DM can give it.
  if p_source_kind is distinct from 'party'
     and nullif(v_meta ->> 'item_id', '') is not null
     and not private.item_shown_to_campaign((v_meta ->> 'item_id')::uuid, p_campaign_id)
     and not exists (select 1 from public.items i
                      where i.id = (v_meta ->> 'item_id')::uuid and i.campaign_id = p_campaign_id)
  then
    raise exception 'That item has not been shown to this campaign' using errcode = '42501';
  end if;

  -- The row is on the table now: consume it in this transaction, so a failure below
  -- leaves the pack as it was. A party row handed to a hero or the stash is MOVED instead
  -- (give_inventory_item keeps its charges, notes and curse state) and the claimed line is
  -- written by hand, because delivering it as a drop as well would duplicate it.
  if p_source_kind = 'party' then
    if v_given then
      if v_pi.carried_by is not distinct from v_member.id then
        raise exception 'They already carry that' using errcode = '22023';
      end if;
      perform public.give_inventory_item(v_pi.id, v_member.id, p_quantity);
      v_moved := true;
    elsif p_quantity = v_pi.quantity then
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

  if v_moved then
    insert into public.campaign_messages (campaign_id, user_id, recipient_user_id, sender_name, message, type, metadata)
    values (p_campaign_id, v_uid, null, v_sender,
            'gave ' || (v_meta->>'item_name') || ' to ' || v_claimer, 'item_drop',
            v_meta || jsonb_build_object(
              'roll_mode', 'give',
              'quantity_remaining', 0,
              'claimed_by_user_id', v_uid::text,
              'claimed_by_name', v_claimer,
              'claimed_party_member_id', v_member.id,
              'claims', jsonb_build_array(jsonb_build_object(
                'user_id', v_uid::text, 'name', v_claimer, 'party_member_id', v_member.id,
                'qty', p_quantity, 'at', v_at))))
    returning * into v_row;
    return v_row;
  end if;

  -- 'roll' carries no roll_mode: stamp_need_or_greed adds the roll to a fresh DM drop when
  -- the rule is on (it kept `roll` because current_user is this function's owner, and we
  -- stripped any the client sent).
  if p_mode = 'free' then
    v_meta := v_meta || jsonb_build_object('roll_mode', 'free');
  elsif v_given then
    v_meta := v_meta || jsonb_build_object('roll_mode', 'give');
  end if;

  insert into public.campaign_messages (campaign_id, user_id, recipient_user_id, sender_name, message, type, metadata)
  values (p_campaign_id, v_uid, null, v_sender,
          case when v_given then 'gave ' || (v_meta->>'item_name') || ' to ' || v_claimer
               else 'dropped ' || (v_meta->>'item_name') end,
          'item_drop', v_meta)
  returning * into v_row;

  if v_given then
    perform public.claim_item_drop(v_row.id, v_claimer, v_member.id, null);
    select * into v_row from public.campaign_messages where id = v_row.id;
  end if;
  return v_row;
end;
$$;

comment on function public.give_item(uuid, text, uuid, integer, text, jsonb, text, uuid) is
  'The DM gives an item: free (grab it), roll (Need or Greed), stash or hero (already claimed). From nothing (conjured) or from a party / NPC pack row, which is consumed or moved in the same transaction (#1437).';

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

-- ── guard_coin_split ────────────────────────────────────────────────────────
-- A split card is written only by split_coins. A client insert of a currency_drop never
-- keeps a `split`, so a player cannot forge one (the same stance stamp_need_or_greed takes
-- on `roll`). Named guard_coin_split: BEFORE INSERT triggers run alphabetically, after
-- guard_server_rolled and before need_or_greed_stamp and zzz_items_shown, and none of
-- them reads `split`.
create function private.strip_coin_split() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.type = 'currency_drop' and new.metadata ? 'split'
     and current_user in ('authenticated', 'anon') then
    new.metadata := new.metadata - 'split';
  end if;
  return new;
end;
$$;

revoke execute on function private.strip_coin_split() from public, anon, authenticated;

create trigger guard_coin_split
  before insert on public.campaign_messages
  for each row execute function private.strip_coin_split();
