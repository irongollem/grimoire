-- #1328: arguments a caller leaves empty on purpose get `default null`, so the generated client types call them
-- optional instead of a required string. Postgres reads an omitted defaulted argument as null, exactly what the
-- callers sent before, so no function's behaviour changes; the client now omits the key (`?? undefined`).
--
-- One fact, one place: no table or column is created. Every body below is the current definition (supabase/schema/),
-- unchanged but for its signature.
--
-- A defaulted argument must come after every argument without one. Where the nullable ones already sit last, the
-- function is replaced in place (adding a default is allowed). `save_level_milestone` and `resolve_downtime_draw` had
-- them in the middle, so they are dropped and created with the nullable arguments moved to the end: PostgREST and
-- supabase-js always call by name, and the pgTAP calls that were positional are rewritten by name in this change.

CREATE OR REPLACE FUNCTION public.set_character_down(p_party_member_id uuid, p_kind text, p_game_date text DEFAULT NULL, p_real_date date DEFAULT NULL, p_account text DEFAULT NULL, p_last_blow text DEFAULT NULL, p_last_words text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
$$;

CREATE OR REPLACE FUNCTION public.edit_memorial_account(p_party_member_id uuid, p_game_date text DEFAULT NULL, p_real_date date DEFAULT NULL, p_account text DEFAULT NULL, p_last_blow text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_campaign uuid;
begin
  select campaign_id into v_campaign from public.character_memorials where party_member_id = p_party_member_id;
  if auth.uid() is null or v_campaign is null or not coalesce(private.is_campaign_dm(v_campaign), false) then
    raise exception 'Access denied';
  end if;
  update public.character_memorials
     set game_date = nullif(btrim(p_game_date), ''),
         real_date = coalesce(p_real_date, real_date),
         account   = nullif(btrim(p_account), ''),
         last_blow = nullif(btrim(p_last_blow), '')
   where party_member_id = p_party_member_id;
end;
$$;

CREATE OR REPLACE FUNCTION public.write_last_words(p_party_member_id uuid, p_last_words text DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_owner uuid;
  v_found boolean;
begin
  select owner_user_id into v_owner from public.character_memorials where party_member_id = p_party_member_id;
  v_found := found;
  if auth.uid() is null or not v_found or not coalesce(v_owner = auth.uid(), false) then
    raise exception 'Access denied';
  end if;
  update public.character_memorials
     set last_words = nullif(btrim(p_last_words), '')
   where party_member_id = p_party_member_id;
end;
$$;

CREATE OR REPLACE FUNCTION public.claim_vendor_offer(p_message_id uuid, p_payer_name text, p_party_member_id uuid DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_msg  public.campaign_messages;
  v_meta jsonb;
  v_currency jsonb;
begin
  select * into v_msg from public.campaign_messages
  where id = p_message_id and type = 'vendor_offer'
  for update;

  if v_msg is null then raise exception 'Offer not found'; end if;
  if not private.is_campaign_member(v_msg.campaign_id) then
    raise exception 'Not a campaign member';
  end if;

  if p_party_member_id is null then
    if not private.is_campaign_dm(v_msg.campaign_id) then
      raise exception 'Only the DM can buy without a character';
    end if;
  elsif not exists (
    select 1 from public.party_members pm
     where pm.id = p_party_member_id and pm.owner_user_id = auth.uid()
       and pm.campaign_id = v_msg.campaign_id
  ) then
    raise exception 'Cannot spend from a character you do not own';
  end if;

  -- Any member may post a message of any type, and paying now debits a purse,
  -- so only an offer a DM of this campaign posted can be paid. A player's
  -- look-alike offer would take the coins and deliver nothing.
  if not exists (
    select 1 from public.campaign_members cm
     where cm.campaign_id = v_msg.campaign_id and cm.user_id = v_msg.user_id and cm.role = 'dm'
  ) and not exists (
    select 1 from public.campaigns c where c.id = v_msg.campaign_id and c.user_id = v_msg.user_id
  ) then
    raise exception 'Only a DM''s offer can be paid';
  end if;

  v_meta := coalesce(v_msg.metadata, '{}'::jsonb);
  if v_meta->>'paid_by_user_id' is not null then
    raise exception 'Already paid';
  end if;
  v_currency := private.campaign_currency(v_msg.campaign_id);
  if not private.valid_coins(coalesce(v_meta->'price', '{}'::jsonb))
     or not private.coins_known(v_meta->'price', v_currency) then
    raise exception 'Invalid offer price';
  end if;

  if p_party_member_id is not null then
    perform 1 from public.party_members where id = p_party_member_id for update;
    update public.party_members
       set coins = private.pay_coins(coins, private.coins_value(v_meta->'price', v_currency), v_currency)
     where id = p_party_member_id;
  end if;

  v_meta := v_meta || jsonb_build_object(
    'paid_by_user_id',      auth.uid()::text,
    'paid_by_name',         p_payer_name,
    'paid_party_member_id', p_party_member_id
  );
  update public.campaign_messages set metadata = v_meta where id = p_message_id;
  return v_meta;
end;
$$;

CREATE OR REPLACE FUNCTION public.claim_currency_drop(p_message_id uuid, p_claimer_name text, p_party_member_id uuid DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_msg  public.campaign_messages;
  v_meta jsonb;
begin
  select * into v_msg from public.campaign_messages
  where id = p_message_id and type = 'currency_drop'
  for update;

  if v_msg is null then raise exception 'Drop not found'; end if;
  if not private.is_campaign_member(v_msg.campaign_id) then
    raise exception 'Not a campaign member';
  end if;

  v_meta := coalesce(v_msg.metadata, '{}'::jsonb);
  if v_meta->>'claimed_by_user_id' is not null then
    raise exception 'Already claimed';
  end if;
  -- Drops are member-authored messages, so the coins are checked rather than
  -- trusted: whole and non-negative, so a claim can never debit a purse.
  -- Known keys too: a coin the campaign does not have is worthless today and
  -- would become real money the day the DM adds a coin by that key.
  if not private.valid_coins(coalesce(v_meta->'coins', '{}'::jsonb))
     or not private.coins_known(v_meta->'coins', private.campaign_currency(v_msg.campaign_id)) then
    raise exception 'Invalid drop';
  end if;

  v_meta := v_meta || jsonb_build_object(
    'claimed_by_user_id',      auth.uid()::text,
    'claimed_by_name',         p_claimer_name,
    'claimed_party_member_id', p_party_member_id
  );
  update public.campaign_messages set metadata = v_meta where id = p_message_id;

  -- Credit a player's own linked/owned member, or any member when the DM gives it,
  -- atomically. A null member is a DM claim: no purse to credit.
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
      raise exception 'Cannot claim currency to a member you do not control';
    end if;

    update public.party_members
       set coins = private.coins_add(coins, v_meta->'coins')
     where id = p_party_member_id;
  end if;

  return v_meta;
end;
$$;

CREATE OR REPLACE FUNCTION public.claim_player_offer(p_message_id uuid, p_buyer_name text, p_party_member_id uuid DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid         uuid := auth.uid();
  v_msg         public.campaign_messages;
  v_meta        jsonb;
  v_price       jsonb;
  v_currency    jsonb;
  v_seller_pmid uuid;
  v_inv_id      uuid;
  v_seller      public.party_members;
  v_buyer       public.party_members;
begin
  select * into v_msg from public.campaign_messages
  where id = p_message_id and type = 'player_offer'
  for update;

  if v_msg is null then raise exception 'Offer not found'; end if;
  if not private.is_campaign_member(v_msg.campaign_id) then
    raise exception 'Not a campaign member';
  end if;

  v_meta := coalesce(v_msg.metadata, '{}'::jsonb);
  if v_meta->>'sold_to_user_id' is not null then
    raise exception 'Already sold';
  end if;

  -- A negative price would debit the seller and credit the buyer.
  v_price := coalesce(v_meta->'price', '{}'::jsonb);
  v_currency := private.campaign_currency(v_msg.campaign_id);
  if not private.valid_coins(v_price) or not private.coins_known(v_price, v_currency) then
    raise exception 'Invalid offer price';
  end if;
  v_seller_pmid := (v_meta->>'seller_party_member_id')::uuid;
  v_inv_id      := (v_meta->>'inventory_item_id')::uuid;

  select * into v_seller from public.party_members where id = v_seller_pmid for update;
  if v_seller is null then raise exception 'Seller not found'; end if;

  if v_seller.campaign_id is distinct from v_msg.campaign_id then
    raise exception 'Seller is not in this campaign';
  end if;
  if not coalesce((
    v_seller.owner_user_id = v_msg.user_id
    or exists (
      select 1 from public.campaign_members cm
      where cm.campaign_id = v_msg.campaign_id
        and cm.user_id = v_msg.user_id
        and (cm.party_member_id = v_seller_pmid or cm.role = 'dm')
    )
  ), false) then
    raise exception 'Seller is not controlled by the offer author';
  end if;
  if not exists (
    select 1 from public.party_inventory pi
    where pi.id = v_inv_id
      and pi.campaign_id = v_msg.campaign_id
      and pi.carried_by = v_seller_pmid
  ) then
    raise exception 'Item is not carried by the seller';
  end if;
  if p_party_member_id is not null then
    select * into v_buyer from public.party_members where id = p_party_member_id;
    if found then
      if v_buyer.owner_user_id is distinct from v_uid then
        raise exception 'Cannot spend from a character you do not own';
      end if;
      if p_party_member_id = v_seller_pmid then
        raise exception 'Cannot buy from yourself';
      end if;
      if v_buyer.campaign_id is distinct from v_msg.campaign_id then
        raise exception 'Buyer is not in this campaign';
      end if;
    end if;
  end if;

  update public.party_members
     set coins = private.coins_add(coins, v_price)
   where id = v_seller_pmid;

  if p_party_member_id is null then
    if not private.is_campaign_dm(v_msg.campaign_id) then
      raise exception 'Only the DM can buy without a character';
    end if;
    delete from public.party_inventory where id = v_inv_id;
  else
    select * into v_buyer from public.party_members where id = p_party_member_id for update;
    if v_buyer is null then raise exception 'Buyer not found'; end if;
    if v_buyer.owner_user_id is distinct from v_uid then
      raise exception 'Cannot spend from a character you do not own';
    end if;

    update public.party_members
       set coins = private.pay_coins(coins, private.coins_value(v_price, v_currency), v_currency)
     where id = p_party_member_id;

    update public.party_inventory set
      carried_by  = p_party_member_id,
      user_id     = v_uid,
      location    = 'backpack',
      slot        = null,
      is_equipped = false,
      is_attuned  = false
    where id = v_inv_id;
  end if;

  v_meta := v_meta || jsonb_build_object(
    'sold_to_user_id',        v_uid::text,
    'sold_to_name',           p_buyer_name,
    'sold_to_party_member_id', p_party_member_id
  );
  update public.campaign_messages set metadata = v_meta where id = p_message_id;
  return v_meta;
end;
$$;

CREATE OR REPLACE FUNCTION public.claim_item_drop(p_message_id uuid, p_claimer_name text, p_party_member_id uuid DEFAULT NULL, p_npc_id uuid DEFAULT NULL) RETURNS jsonb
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
    insert into public.npc_inventory (campaign_id, user_id, npc_id, item_id, library_item_id, name, quantity, notes)
    values (
      v_msg.campaign_id, auth.uid(), p_npc_id,
      nullif(v_meta->>'item_id', '')::uuid,
      nullif(v_meta->>'library_item_id', ''),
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

    insert into public.party_inventory
      (campaign_id, user_id, item_id, library_item_id, name, quantity, carried_by, location,
       is_container, is_identified, quality)
    values (
      v_msg.campaign_id, auth.uid(),
      nullif(v_meta->>'item_id', '')::uuid,
      nullif(v_meta->>'library_item_id', ''),
      v_meta->>'item_name',
      v_qty,
      p_party_member_id, 'backpack',
      coalesce((v_meta->>'is_container')::boolean, false),
      coalesce((v_meta->>'item_rarity') = 'mundane', false),
      -- The dropped row's quality travels with it (#1102); none, or an unknown word, is standard.
      case when v_meta->>'quality' in ('ruined', 'poor', 'standard', 'fine', 'masterwork')
           then v_meta->>'quality' else 'standard' end
    );
  end if;

  return v_meta;
end;
$$;

CREATE OR REPLACE FUNCTION public.grab_item_drop(p_message_id uuid, p_qty integer, p_claimer_user_id uuid, p_claimer_name text, p_party_member_id uuid DEFAULT NULL) RETURNS jsonb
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

CREATE OR REPLACE FUNCTION public.browse_monsters(p_slugs text[], p_ruleset text, p_campaign_id uuid DEFAULT NULL, p_search text DEFAULT NULL::text, p_source text DEFAULT 'all'::text, p_type text DEFAULT NULL::text, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0, p_lock_count integer DEFAULT 0) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with
  pat as (select private.contains_pattern(p_search) as p),
  lib as (
    select lm.id, lm.name, lm.size, lm.monster_type, lm.habitat, lm.source, lm.source_title,
           true as is_shared, lm.tags,
           coalesce(own.image_url, can.image_url, lm.image_url) as image_url,
           coalesce(own.portrait_focal_point, can.portrait_focal_point, lm.portrait_focal_point) as portrait_focal_point,
           null::timestamptz as created_at,
           0 as origin,
           lm.id as lib_id, null::uuid as own_id, null::uuid as campaign_id
      from public.library_monsters lm
      left join public.library_monster_art_canonical can on can.entry_id = lm.id
      left join public.library_monster_art own on own.entry_id = lm.id and own.user_id = auth.uid()
     where lm.source = any (p_slugs) and lm.ruleset = p_ruleset
  ),
  own as (
    select m.id::text as id, m.name, m.size, m.monster_type, m.habitat, m.source, m.source_title,
           false as is_shared, m.tags, m.image_url, m.portrait_focal_point,
           m.created_at,
           1 as origin,
           null::text as lib_id, m.id as own_id, m.campaign_id
      from public.monsters m
     -- This campaign's rows whoever wrote them, the caller's library, and the
     -- owner's, which a co-DM reads (#590) and the monster views mark read-only.
     where not m.open5e_import
       and (m.ruleset is null or m.ruleset = p_ruleset)
       and (m.campaign_id = p_campaign_id
            or (m.campaign_id is null
                and (m.user_id = auth.uid()
                     or m.user_id = (select c.user_id from public.campaigns c where c.id = p_campaign_id))))
  ),
  scoped as (select * from lib union all select * from own),
  filtered as (
    select s.* from scoped s, pat
     where (coalesce(p_source, 'all') = 'all'
            or (p_source = 'custom' and not s.is_shared)
            or (p_source = 'campaign' and s.campaign_id = p_campaign_id)
            or s.source = p_source)
       and (p_type is null or s.monster_type = p_type)
       and (pat.p is null
            or s.name ilike pat.p
            or s.monster_type ilike pat.p
            or s.habitat ilike pat.p
            or exists (select 1 from unnest(s.tags) t where t ilike pat.p))
  ),
  page as (
    select * from filtered
     order by lower(name), name, origin, id
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  ),
  -- The stat summary is read for the page's rows only. `filtered` is used twice
  -- (the page and the totals), so it is materialised, and reading the stat
  -- block there unpacked it for every monster in scope on every page. Each row
  -- carries its key typed for its own table, so the join needs no cast.
  paged as (
    select p.*, coalesce(lm.stat_block, m.stat_block) as sb
      from page p
      left join public.library_monsters lm on lm.id = p.lib_id
      left join public.monsters m on m.id = p.own_id
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'size', size, 'monster_type', monster_type, 'habitat', habitat,
               'source', source, 'source_title', source_title, 'is_shared', is_shared, 'tags', tags,
               'image_url', image_url, 'portrait_focal_point', portrait_focal_point,
               'challenge_rating', sb -> 'challenge_rating', 'armor_class', sb -> 'armor_class',
               'hit_points', sb -> 'hit_points')
             order by lower(name), name, origin, id)
        from paged), '[]'::jsonb)
  ) || case when greatest(p_offset, 0) = 0 then jsonb_build_object(
    'total', (select count(*) from filtered),
    'scope_total', (select count(*) from scoped),
    'selectable_ids', coalesce((select jsonb_agg(id order by id) from filtered where not is_shared), '[]'::jsonb),
    -- The NEWEST own monsters beyond the quota, the ones MonsterList locked.
    'locked_ids', coalesce((
      select jsonb_agg(id) from (
        select id from own order by created_at desc, id limit greatest(p_lock_count, 0)
      ) l), '[]'::jsonb)
  ) else '{}'::jsonb end
$$;

CREATE OR REPLACE FUNCTION public.browse_items(p_slugs text[], p_ruleset text, p_campaign_id uuid DEFAULT NULL, p_search text DEFAULT NULL::text, p_type text DEFAULT NULL::text, p_rarity text DEFAULT NULL::text, p_source text DEFAULT NULL::text, p_scope text DEFAULT NULL::text, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with
  pat as (select private.contains_pattern(p_search) as p),
  own as (
    select i.id::text as id, i.name, i.item_type, i.rarity, i.subtype, i.tags, i.source, i.source_title,
           i.source_document_key, i.source_record_key, i.image_url, i.image_focal_point,
           i.damage_rolls, i.armor_class, i.charges, i.requires_attunement, i.content is not null as has_content,
           i.campaign_id, false as is_shared, 1 as origin
      from public.items i
     -- The caller's own rows (other campaigns' too, for the 'other_campaign'
     -- scope), plus this campaign's rows whoever wrote them and the owner's
     -- library, which a co-DM reads (#590) and the item view marks read-only.
     where (i.ruleset is null or i.ruleset = p_ruleset)
       and ((i.user_id = auth.uid()
             and (p_scope = 'other_campaign' or i.campaign_id is null or i.campaign_id = p_campaign_id))
            or i.campaign_id = p_campaign_id
            or (i.campaign_id is null
                and i.user_id = (select c.user_id from public.campaigns c where c.id = p_campaign_id)))
  ),
  lib as (
    select l.id, l.name, l.item_type, l.rarity, l.subtype, l.tags, l.source, l.source_title,
           l.source_document_key, l.source_record_key, l.image_url, l.image_focal_point,
           l.damage_rolls, l.armor_class, l.charges, l.requires_attunement, false as has_content,
           null::uuid as campaign_id, true as is_shared, 0 as origin
      from public.library_items l
     where l.source_document_key = any (array['grimoire-bundled'] || p_slugs)
       and (l.ruleset is null or l.ruleset = p_ruleset)
       -- An own row shadows its library twin: by identity when it carries
       -- both keys, else by name when it has a source; homebrew never does.
       -- Two anti-joins rather than one with an OR: each is an equality the
       -- planner can hash, where the OR forced a nested loop of every library
       -- row against every own row (#999 6.1).
       and not exists (
         select 1 from own o
          where o.source_document_key = l.source_document_key
            and o.source_record_key = l.source_record_key
       )
       and not exists (
         select 1 from own o
          where o.source is not null
            and not (o.source_document_key is not null and o.source_record_key is not null)
            and lower(o.name) = lower(l.name)
       )
  ),
  merged as (
    select m.*,
           -- Default art by name, only for a row with a source and no image.
           case when m.source is not null and nullif(m.image_url, '') is null then d.image_url else m.image_url end as card_image_url,
           case when m.source is not null and nullif(m.image_url, '') is null and d.image_url is not null
                then d.image_focal_point else m.image_focal_point end as card_focal_point,
           case when m.is_shared then 'library'
                when m.campaign_id is null then 'general'
                when m.campaign_id = p_campaign_id then 'campaign'
                else 'other_campaign' end as scope
      from (select * from lib union all select * from own) m
      left join public.library_art_defaults d on d.content_type = 'item' and d.content_name = lower(m.name)
  ),
  filtered as (
    select f.* from merged f, pat
     where (p_type is null or f.item_type = p_type)
       and (p_rarity is null or f.rarity = p_rarity)
       and (p_source is null or coalesce(f.source_document_key, f.source) = p_source)
       and (p_scope is null or f.scope = p_scope)
       and (pat.p is null
            or f.name ilike pat.p
            or f.subtype ilike pat.p
            or exists (select 1 from unnest(f.tags) t where t ilike pat.p))
  ),
  page as (
    select * from filtered
     order by lower(name), name, origin, id
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'item_type', item_type, 'rarity', rarity, 'tags', tags,
               'image_url', card_image_url, 'image_focal_point', card_focal_point,
               'damage_rolls', damage_rolls, 'armor_class', armor_class, 'charges', charges,
               'requires_attunement', requires_attunement,
               'has_content', has_content, 'campaign_id', campaign_id, 'is_shared', is_shared,
               'source', source, 'source_title', source_title, 'source_document_key', source_document_key)
             order by lower(name), name, origin, id)
        from page), '[]'::jsonb)
  ) || case when greatest(p_offset, 0) = 0 then jsonb_build_object(
    'total', (select count(*) from filtered),
    'selectable_ids', coalesce((select jsonb_agg(id order by id) from filtered where not is_shared), '[]'::jsonb),
    -- The Source filter's options: the books and sources of what the page can show.
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('slug', source, 'title', title) order by lower(coalesce(title, source)))
        from (select coalesce(source_document_key, source) as source, max(source_title) as title
                from merged where coalesce(source_document_key, source) is not null
               group by coalesce(source_document_key, source)) s
    ), '[]'::jsonb)
  ) else '{}'::jsonb end
$$;

CREATE OR REPLACE FUNCTION public.browse_spells(p_slugs text[], p_ruleset text, p_campaign_id uuid DEFAULT NULL, p_search text DEFAULT NULL::text, p_level integer DEFAULT NULL::integer, p_school text DEFAULT NULL::text, p_class text DEFAULT NULL::text, p_source text DEFAULT 'all'::text, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0, p_extra_ids text[] DEFAULT NULL::text[]) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with
  pat as (select private.contains_pattern(p_search) as p),
  lib as (
    select s.id, s.name, s.level, s.school, s.ritual, s.casting_time, s.range, s.components,
           s.concentration, s.classes, s.tags, s.source, s.source_title, s.source_url,
           coalesce(mine.image_url, can.image_url, s.image_url) as image_url,
           coalesce(mine.portrait_focal_point, can.portrait_focal_point, s.image_focal_point) as image_focal_point,
           true as is_shared, false as is_own, 0 as origin
      from public.library_spells s
      left join public.library_spell_art_canonical can on can.entry_id = s.id
      left join public.library_spell_art mine on mine.entry_id = s.id and mine.user_id = (select auth.uid())
     where s.source = any (p_slugs) and s.ruleset = p_ruleset
  ),
  -- No user filter, on purpose: spells_select lets a player read the custom
  -- spells of a DM they share a campaign with, and the player's spell list
  -- relies on it. Scoped by campaign like useAllSpells. So a listed custom
  -- spell is not necessarily the caller's: `is_own` says which are, and only
  -- those can be edited or selected.
  own as (
    select s.id::text as id, s.name, s.level::int, s.school, s.ritual, s.casting_time, s.range, s.components,
           s.concentration, s.classes, s.tags, s.source, s.source_title, s.source_url,
           s.image_url, s.image_focal_point,
           s.source_record_key is not null as is_shared,
           s.user_id = (select auth.uid()) as is_own, 1 as origin
      from public.spells s
     where not s.open5e_import
       and (s.ruleset is null or s.ruleset = p_ruleset)
       and (s.campaign_id is null or s.campaign_id = p_campaign_id)
  ),
  scoped as (select * from lib union all select * from own),
  filtered as (
    select f.* from scoped f, pat
     where (coalesce(p_source, 'all') = 'all'
            or (p_source = 'custom' and not f.is_shared)
            or f.source = p_source)
       and (p_level is null or f.level = p_level)
       and (p_school is null or f.school = p_school)
       and (p_class is null or p_class = any (f.classes) or f.id = any (p_extra_ids))
       and (pat.p is null or f.name ilike pat.p)
  ),
  page as (
    select * from filtered
     order by level, lower(name), name, origin, id
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'level', level, 'school', school, 'ritual', ritual,
               'casting_time', casting_time, 'range', range, 'components', components,
               'concentration', concentration, 'classes', classes, 'tags', tags,
               'source', source, 'source_title', source_title, 'source_url', source_url,
               'image_url', image_url, 'image_focal_point', image_focal_point, 'is_shared', is_shared,
               'is_own', is_own)
             order by level, lower(name), name, origin, id)
        from page), '[]'::jsonb)
  ) || case when greatest(p_offset, 0) = 0 then jsonb_build_object(
    'total', (select count(*) from filtered),
    'selectable_ids', coalesce((select jsonb_agg(id order by id) from filtered where is_own and not is_shared), '[]'::jsonb)
  ) else '{}'::jsonb end
$$;

CREATE OR REPLACE FUNCTION public.give_inventory_item(p_item_id uuid, p_to_member_id uuid DEFAULT NULL, p_quantity integer DEFAULT NULL::integer) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
$$;

DROP FUNCTION public.save_level_milestone(uuid, uuid, smallint, smallint, text, uuid[], uuid[]);

CREATE FUNCTION public.save_level_milestone(p_campaign_id uuid, p_level smallint, p_needs smallint, p_note text, p_quest_ids uuid[], p_objective_ids uuid[], p_milestone_id uuid DEFAULT NULL) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_id uuid := p_milestone_id;
  v_quests uuid[] := coalesce(p_quest_ids, '{}');
  v_objectives uuid[] := coalesce(p_objective_ids, '{}');
begin
  if p_needs > cardinality(v_quests) + cardinality(v_objectives) then
    raise exception 'A milestone cannot need more items than it lists' using errcode = '22023';
  end if;

  if v_id is not null then
    delete from public.level_milestone_steps s
     where s.milestone_id = v_id
       and not (coalesce(s.quest_id = any (v_quests), false) or coalesce(s.objective_id = any (v_objectives), false));
    -- An edited milestone is a new promise: it is counted again from what is done now (and reached at once when that
    -- is enough). Its party level never drops for it; the chat only hears a level that really rises.
    update public.level_milestones
       set level = p_level, needs = p_needs, note = nullif(btrim(p_note), ''), reached_at = null
     where id = v_id and campaign_id = p_campaign_id
    returning id into v_id;
    if v_id is null then
      raise exception 'No such milestone in this campaign' using errcode = 'P0002';
    end if;
  else
    insert into public.level_milestones (campaign_id, user_id, level, needs, note)
    values (p_campaign_id, (select auth.uid()), p_level, p_needs, nullif(btrim(p_note), ''))
    returning id into v_id;
  end if;

  insert into public.level_milestone_steps (milestone_id, campaign_id, user_id, quest_id)
  select v_id, p_campaign_id, (select auth.uid()), q from unnest(v_quests) q
  on conflict (milestone_id, quest_id) do nothing;
  insert into public.level_milestone_steps (milestone_id, campaign_id, user_id, objective_id)
  select v_id, p_campaign_id, (select auth.uid()), o from unnest(v_objectives) o
  on conflict (milestone_id, objective_id) do nothing;

  return v_id;
end;
$$;

REVOKE ALL ON FUNCTION public.save_level_milestone(p_campaign_id uuid, p_level smallint, p_needs smallint, p_note text, p_quest_ids uuid[], p_objective_ids uuid[], p_milestone_id uuid) FROM PUBLIC;
-- A re-created function in public gets the default grant to anon; the original had none.
REVOKE ALL ON FUNCTION public.save_level_milestone(p_campaign_id uuid, p_level smallint, p_needs smallint, p_note text, p_quest_ids uuid[], p_objective_ids uuid[], p_milestone_id uuid) FROM anon;
GRANT ALL ON FUNCTION public.save_level_milestone(p_campaign_id uuid, p_level smallint, p_needs smallint, p_note text, p_quest_ids uuid[], p_objective_ids uuid[], p_milestone_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.save_level_milestone(p_campaign_id uuid, p_level smallint, p_needs smallint, p_note text, p_quest_ids uuid[], p_objective_ids uuid[], p_milestone_id uuid) TO service_role;

DROP FUNCTION public.resolve_downtime_draw(uuid, text, text, text, text, jsonb, uuid, jsonb);

CREATE FUNCTION public.resolve_downtime_draw(p_draw_id uuid, p_title text, p_effects jsonb, p_vignette text DEFAULT NULL, p_reward_type text DEFAULT NULL, p_reward_id text DEFAULT NULL, p_back_id uuid DEFAULT NULL, p_ai_provenance jsonb DEFAULT NULL::jsonb) RETURNS public.downtime_outcomes
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_draw downtime_draws;
  v_outcome downtime_outcomes;
begin
  select * into v_draw from downtime_draws where id = p_draw_id for update;
  if not found then
    raise exception 'Draw not found' using errcode = 'no_data_found';
  end if;

  -- Authorize against the draw's own campaign, not a caller-supplied one.
  if not private.is_campaign_dm(v_draw.campaign_id) then
    raise exception 'Only the DM may resolve a downtime draw'
      using errcode = 'insufficient_privilege';
  end if;

  if v_draw.status <> 'pending' then
    raise exception 'This draw is already %', v_draw.status
      using errcode = 'check_violation';
  end if;

  insert into downtime_outcomes (
    campaign_id, draw_id, title, vignette, reward_type, reward_id, proposed_effects, ai_provenance
  )
  values (
    v_draw.campaign_id, v_draw.id, p_title, p_vignette,
    p_reward_type, p_reward_id, coalesce(p_effects, '[]'::jsonb), p_ai_provenance
  )
  returning * into v_outcome;

  update downtime_draws
     set status = 'resolved', resolved_at = now()
   where id = v_draw.id;

  -- Recurring backs are never consumed; one-shots are stamped once.
  if p_back_id is not null then
    update downtime_deck_backs
       set consumed_at = now()
     where id = p_back_id
       and campaign_id = v_draw.campaign_id
       and is_recurring = false
       and consumed_at is null;
  end if;

  return v_outcome;
end;
$$;

REVOKE ALL ON FUNCTION public.resolve_downtime_draw(p_draw_id uuid, p_title text, p_effects jsonb, p_vignette text, p_reward_type text, p_reward_id text, p_back_id uuid, p_ai_provenance jsonb) FROM PUBLIC;
-- A re-created function in public gets the default grant to anon; the original had none.
REVOKE ALL ON FUNCTION public.resolve_downtime_draw(p_draw_id uuid, p_title text, p_effects jsonb, p_vignette text, p_reward_type text, p_reward_id text, p_back_id uuid, p_ai_provenance jsonb) FROM anon;
GRANT ALL ON FUNCTION public.resolve_downtime_draw(p_draw_id uuid, p_title text, p_effects jsonb, p_vignette text, p_reward_type text, p_reward_id text, p_back_id uuid, p_ai_provenance jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.resolve_downtime_draw(p_draw_id uuid, p_title text, p_effects jsonb, p_vignette text, p_reward_type text, p_reward_id text, p_back_id uuid, p_ai_provenance jsonb) TO service_role;
