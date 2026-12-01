-- An item entry on its bases (#1359 part b): one "Flame Tongue" that comes on a longsword, a greatsword and so on, instead of a row per base.
--
-- 1. Where the fact lives today: nowhere. The library has a full row per base (1,029 rows in 81 families), each repeating the same
--    magic beside a copy of the base's numbers. What a row holds is named by item_id or library_item_id, which can say the entry
--    but not the base.
-- 2. No new table. The list is a column on the entry it describes; the chosen base is a column on the row that holds the item, beside
--    the reference it belongs to. Nothing of the base is copied: the held item is composed when it is read (src/rules/items/heldItem.ts).
-- 3. What it replaces: the repeated rows, in part c.
--
-- A base is always a library item (a mundane longsword or plate): public content, so a base needs no visibility rule of its own.

alter table public.items add column bases jsonb,
  add constraint items_bases_shape check (bases is null or (jsonb_typeof(bases) = 'object' and jsonb_typeof(bases -> 'items') = 'array' and jsonb_array_length(bases -> 'items') > 0));
alter table public.library_items add column bases jsonb,
  add constraint library_items_bases_shape check (bases is null or (jsonb_typeof(bases) = 'object' and jsonb_typeof(bases -> 'items') = 'array' and jsonb_array_length(bases -> 'items') > 0));
comment on column public.items.bases is 'The library items this entry comes on, {name?, items: [{item, image_url?, focal_point?}]} (src/types/itemRules.types.ts, ItemBases); null for an item that is its own thing. Every row that holds an entry with bases names one in base_library_item_id.';
comment on column public.library_items.bases is 'See items.bases.';

-- Every listed base is a library item that has none of its own.
create or replace function private.validate_item_bases() returns trigger
    language plpgsql security definer set search_path to ''
    as $$
declare
  v_bad text;
begin
  if new.bases is null then
    return new;
  end if;
  select b ->> 'item' into v_bad
    from jsonb_array_elements(new.bases -> 'items') b
   where not exists (select 1 from public.library_items l where l.id = b ->> 'item' and l.bases is null)
   limit 1;
  if found then
    raise exception using errcode = '23514', message = format('bases names %s, which is not a library item an entry can be made from', coalesce(v_bad, 'no item'));
  end if;
  if (select count(*) <> count(distinct b ->> 'item') from jsonb_array_elements(new.bases -> 'items') b) then
    raise exception using errcode = '23514', message = 'bases names the same item twice';
  end if;
  return new;
end;
$$;
revoke all on function private.validate_item_bases() from public;
create trigger items_validate_bases before insert or update of bases on public.items for each row execute procedure private.validate_item_bases();
create trigger library_items_validate_bases before insert or update of bases on public.library_items for each row execute procedure private.validate_item_bases();

-- The name of an entry held on a base, as heldItem writes it ("{base} of Wounding"; else "Flame Tongue (Longsword)").
create or replace function private.held_item_name(p_name text, p_bases jsonb, p_base text) returns text
    language sql stable security definer set search_path to ''
    as $$
  select case when l.id is null then p_name
              when p_bases ->> 'name' is not null then replace(p_bases ->> 'name', '{base}', l.name)
              else p_name || ' (' || l.name || ')' end
    from (select 1) one left join public.library_items l on l.id = p_base;
$$;
revoke all on function private.held_item_name(text, jsonb, text) from public;

-- A row that holds an item names a base the entry lists, and one exactly when the entry has bases. The argument 'open' is for a recipe
-- ingredient, where no base means any will do.
create or replace function private.enforce_item_base() returns trigger
    language plpgsql security definer set search_path to ''
    as $$
declare
  v_bases jsonb;
begin
  -- The reference went (its item was deleted, or the row is free text): its base goes with it.
  if new.item_id is null and new.library_item_id is null then
    new.base_library_item_id := null;
    return new;
  end if;
  -- A row keeping its reference is not judged again: an entry edited since must not freeze what people already hold.
  if tg_op = 'UPDATE'
     and new.item_id is not distinct from old.item_id
     and new.library_item_id is not distinct from old.library_item_id
     and new.base_library_item_id is not distinct from old.base_library_item_id then
    return new;
  end if;
  if new.item_id is not null then
    select i.bases into v_bases from public.items i where i.id = new.item_id;
  else
    select l.bases into v_bases from public.library_items l where l.id = new.library_item_id;
  end if;
  if new.base_library_item_id is null then
    if v_bases is not null and (tg_nargs = 0 or tg_argv[0] <> 'open') then
      raise exception using errcode = '23514', message = 'This item comes on several bases, so one must be chosen';
    end if;
    return new;
  end if;
  if v_bases is null or not exists (select 1 from jsonb_array_elements(v_bases -> 'items') b where b ->> 'item' = new.base_library_item_id) then
    raise exception using errcode = '23514', message = 'This item does not come on that base';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_item_base() from public;

alter table public.party_inventory add column base_library_item_id text references public.library_items(id) on delete restrict;
comment on column public.party_inventory.base_library_item_id is 'The base of an entry that has bases (items.bases), chosen from its list. Null for any other item.';
create index party_inventory_base_library_item_id_idx on public.party_inventory (base_library_item_id) where base_library_item_id is not null;
create trigger zz_item_base before insert or update of item_id, library_item_id, base_library_item_id on public.party_inventory for each row execute procedure private.enforce_item_base();

alter table public.npc_inventory add column base_library_item_id text references public.library_items(id) on delete restrict;
comment on column public.npc_inventory.base_library_item_id is 'The base of an entry that has bases (items.bases), chosen from its list. Null for any other item.';
create index npc_inventory_base_library_item_id_idx on public.npc_inventory (base_library_item_id) where base_library_item_id is not null;
create trigger zz_item_base before insert or update of item_id, library_item_id, base_library_item_id on public.npc_inventory for each row execute procedure private.enforce_item_base();

alter table public.store_items add column base_library_item_id text references public.library_items(id) on delete restrict;
comment on column public.store_items.base_library_item_id is 'The base of an entry that has bases (items.bases), chosen from its list. Null for any other item.';
create index store_items_base_library_item_id_idx on public.store_items (base_library_item_id) where base_library_item_id is not null;
create trigger zz_item_base before insert or update of item_id, library_item_id, base_library_item_id on public.store_items for each row execute procedure private.enforce_item_base();

alter table public.loot_placements add column base_library_item_id text references public.library_items(id) on delete restrict;
comment on column public.loot_placements.base_library_item_id is 'The base of an entry that has bases (items.bases), chosen from its list. Null for any other item.';
create index loot_placements_base_library_item_id_idx on public.loot_placements (base_library_item_id) where base_library_item_id is not null;
create trigger zz_item_base before insert or update of item_id, library_item_id, base_library_item_id on public.loot_placements for each row execute procedure private.enforce_item_base();

alter table public.crafting_recipe_outputs add column base_library_item_id text references public.library_items(id) on delete restrict;
comment on column public.crafting_recipe_outputs.base_library_item_id is 'The base of an entry that has bases (items.bases), chosen from its list. Null for any other item.';
create index crafting_recipe_outputs_base_library_item_id_idx on public.crafting_recipe_outputs (base_library_item_id) where base_library_item_id is not null;
create trigger zz_item_base before insert or update of item_id, library_item_id, base_library_item_id on public.crafting_recipe_outputs for each row execute procedure private.enforce_item_base();

alter table public.crafting_recipe_ingredients add column base_library_item_id text references public.library_items(id) on delete restrict;
comment on column public.crafting_recipe_ingredients.base_library_item_id is 'The base of an entry that has bases (items.bases), chosen from its list. Null for any other item.';
create index crafting_recipe_ingredients_base_library_item_id_idx on public.crafting_recipe_ingredients (base_library_item_id) where base_library_item_id is not null;
create trigger zz_item_base before insert or update of item_id, library_item_id, base_library_item_id on public.crafting_recipe_ingredients for each row execute procedure private.enforce_item_base('open');

alter table public.campaign_species_yields add column base_library_item_id text references public.library_items(id) on delete restrict;
comment on column public.campaign_species_yields.base_library_item_id is 'The base of an entry that has bases (items.bases), chosen from its list. Null for any other item.';
create index campaign_species_yields_base_library_item_id_idx on public.campaign_species_yields (base_library_item_id) where base_library_item_id is not null;
create trigger zz_item_base before insert or update of item_id, library_item_id, base_library_item_id on public.campaign_species_yields for each row execute procedure private.enforce_item_base();

-- One row per item held becomes one row per item on one base. A shop's rule now covers library items too, which it never did.
drop index public.npc_inventory_npc_item_unique;
create unique index npc_inventory_npc_item_unique on public.npc_inventory (npc_id, item_id, base_library_item_id) nulls not distinct where item_id is not null;
alter table public.store_items drop constraint store_items_location_item_unique;
-- The old rule never covered library items, so a shop may stock one twice: the row that stands first stays.
delete from public.store_items s
 using (select id, row_number() over (partition by location_id, item_id, library_item_id order by sort_order, created_at, id) as n from public.store_items) twice
 where twice.id = s.id and twice.n > 1;
alter table public.store_items add constraint store_items_location_item_unique unique nulls not distinct (location_id, item_id, library_item_id, base_library_item_id);
drop index public.campaign_species_yields_item_once;
drop index public.campaign_species_yields_library_once;
create unique index campaign_species_yields_item_once on public.campaign_species_yields (species_id, item_id, base_library_item_id) nulls not distinct where item_id is not null;
create unique index campaign_species_yields_library_once on public.campaign_species_yields (species_id, library_item_id, base_library_item_id) nulls not distinct where library_item_id is not null;

-- ── Every function that copied the reference columns carries the base ────────
create or replace function public.give_inventory_item(p_item_id uuid, p_to_member_id uuid DEFAULT NULL::uuid, p_quantity integer DEFAULT NULL::integer) RETURNS uuid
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
      campaign_id, user_id, item_id, library_item_id, base_library_item_id, name, quantity, carried_by,
      location, notes, current_charges, is_identified, curse_revealed, quality
    ) values (
      v_row.campaign_id, v_uid, v_row.item_id, v_row.library_item_id, v_row.base_library_item_id, v_row.name, p_quantity, p_to_member_id,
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

    insert into public.party_inventory
      (campaign_id, user_id, item_id, library_item_id, base_library_item_id, name, quantity, carried_by, location,
       is_container, is_identified, quality)
    values (
      v_msg.campaign_id, auth.uid(),
      nullif(v_meta->>'item_id', '')::uuid,
      nullif(v_meta->>'library_item_id', ''),
      nullif(v_meta->>'base_library_item_id', ''),
      v_meta->>'item_name',
      v_qty,
      p_party_member_id, 'backpack',
      coalesce((v_meta->>'is_container')::boolean, false),
      coalesce((v_meta->>'is_identified')::boolean, (v_meta->>'item_rarity') = 'mundane', false),
      -- The dropped row's quality travels with it (#1102); none, or an unknown word, is standard.
      case when v_meta->>'quality' in ('ruined', 'poor', 'standard', 'fine', 'masterwork')
           then v_meta->>'quality' else 'standard' end
    );
  end if;

  return v_meta;
end;
$$;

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
       is_container, is_identified, quality)
    values (
      p_campaign_id, p_user_id, v_item_id, v_library_item_id, v_base,
      p_meta->>'item_name', p_qty, p_party_member_id, 'backpack',
      v_container, v_identified, v_quality
    );
  end if;
end;
$$;

create or replace function public.craft_apply(p_ingredients jsonb, p_outcome text, p_success_rows jsonb DEFAULT '[]'::jsonb, p_ruined_row jsonb DEFAULT NULL::jsonb, p_degrade jsonb DEFAULT NULL::jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_ing record;
  v_row party_inventory%rowtype;
  v_id uuid;
  v_qty int;
  v_next text;
begin
  if p_outcome = 'success' then
    insert into party_inventory
      (campaign_id, user_id, item_id, library_item_id, base_library_item_id, name, quantity, carried_by, location, quality)
    select
      x.campaign_id, v_uid, x.item_id, x.library_item_id, x.base_library_item_id, x.name, x.quantity, x.carried_by, 'backpack',
      case when x.quality = 'fine' then 'fine' else 'standard' end
    from jsonb_to_recordset(coalesce(p_success_rows, '[]'::jsonb))
      as x(campaign_id uuid, item_id uuid, library_item_id text, base_library_item_id text, name text, quantity integer, carried_by uuid, quality text);

  elsif p_outcome = 'ruin' and p_ruined_row is not null then
    insert into party_inventory
      (campaign_id, user_id, item_id, library_item_id, base_library_item_id, name, quantity, carried_by, location, notes, quality)
    values (
      (p_ruined_row->>'campaign_id')::uuid, v_uid,
      nullif(p_ruined_row->>'item_id', '')::uuid,
      nullif(p_ruined_row->>'library_item_id', ''),
      nullif(p_ruined_row->>'base_library_item_id', ''),
      p_ruined_row->>'name', 1,
      nullif(p_ruined_row->>'carried_by', '')::uuid,
      'backpack', 'Ruined during a failed crafting attempt.', 'ruined'
    );

  elsif p_outcome = 'fail' then
    v_id := nullif(p_degrade->>'id', '')::uuid;
    v_qty := (p_degrade->>'qty')::int;
    if v_id is null or v_qty is null or v_qty <= 0 then
      raise exception 'A failed craft names the primary ingredient it degrades' using errcode = '22023';
    end if;
    -- Under the caller's RLS: a row they cannot see is not found.
    select * into v_row from party_inventory where id = v_id for update;
    if not found then
      raise exception 'That ingredient is not in your inventory' using errcode = 'P0002';
    end if;
    v_next := private.quality_step_down(v_row.quality);
    if v_row.quantity <= v_qty then
      update party_inventory set quality = v_next where id = v_id;
    else
      update party_inventory set quantity = quantity - v_qty where id = v_id;
      insert into party_inventory
      select * from jsonb_populate_record(null::party_inventory,
        to_jsonb(v_row) || jsonb_build_object(
          -- The split row is the caller's insert, like every other row craft_apply writes: a
          -- stash row belongs to whoever added it (often the DM), and copying that user_id would
          -- fail the player's own insert policy.
          'id', gen_random_uuid(), 'user_id', v_uid, 'quantity', v_qty, 'quality', v_next,
          'is_equipped', false, 'slot', null, 'is_attuned', false));
    end if;
  end if;

  -- Consume each ingredient by its required quantity; delete the row only when
  -- the stack is fully used up.
  if p_ingredients is not null then
    for v_ing in
      select (x->>'id')::uuid as id, (x->>'qty')::int as qty
      from jsonb_array_elements(coalesce(p_ingredients, '[]'::jsonb)) as x
    loop
      if v_ing.id is null or v_ing.qty is null or v_ing.qty <= 0 then
        continue;
      end if;
      update party_inventory
        set quantity = quantity - v_ing.qty
        where id = v_ing.id;
      delete from party_inventory
        where id = v_ing.id and quantity <= 0;
    end loop;
  end if;
end;
$$;

create or replace function public.dispatch_loot(p_entry_ids uuid[], p_roll_mode text DEFAULT 'roll'::text, p_give_to uuid DEFAULT NULL::uuid) RETURNS TABLE(loot_entry_id uuid, message_id uuid, delivery_state text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $$
declare
  v_entry public.loot_placements;
  v_item public.items;
  v_lib public.library_items;
  v_item_name text;
  v_item_rarity text;
  v_image_url text;
  -- Not yet identified, an entry on a base looks like the base.
  v_base_image text;
  v_tags text[];
  v_message_id uuid;
  v_metadata jsonb;
  v_sender_name text;
  v_message text;
  v_member public.party_members;
begin
  if p_entry_ids is null or cardinality(p_entry_ids) = 0 then
    return;
  end if;

  -- One check, one message: see 20261003083553 (an existence oracle otherwise).
  if (
    select count(*) from public.loot_placements l
    where l.id = any(p_entry_ids) and private.is_campaign_dm(l.campaign_id)
  ) <> (
    select count(distinct e) from unnest(p_entry_ids) e where e is not null
  ) then
    raise exception 'One or more loot entries are not yours to drop';
  end if;

  if p_roll_mode is null or p_roll_mode not in ('roll', 'free', 'give') then
    raise exception 'Choose roll, free or give' using errcode = '22023';
  end if;
  if p_roll_mode = 'give' then
    -- Every entry is the DM's (checked above); the character must sit in the same
    -- campaign as every one of them.
    select * into v_member from public.party_members pm where pm.id = p_give_to;
    if v_member is null or exists (
      select 1 from public.loot_placements l
      where l.id = any(p_entry_ids) and l.campaign_id <> v_member.campaign_id
    ) then
      raise exception 'That character is not in this campaign' using errcode = '22023';
    end if;
  end if;

  for v_entry in
    select l.* from public.loot_placements l
    where l.id = any(p_entry_ids)
    order by l.sort_order, l.created_at, l.id
    for update
  loop
    select cm.display_name into v_sender_name
    from public.campaign_members cm
    where cm.campaign_id = v_entry.campaign_id and cm.user_id = auth.uid();
    v_sender_name := coalesce(nullif(btrim(v_sender_name), ''), 'Dungeon Master');

    if v_entry.dispatched_at is not null then
      loot_entry_id := v_entry.id;
      message_id := v_entry.dispatch_message_id;
      delivery_state := case when exists (
        select 1 from public.campaign_messages cm where cm.id = v_entry.dispatch_message_id
      ) then 'chat' else 'message_removed' end;
      return next;
      continue;
    end if;

    -- No location_id here: see 20261003083553 (players could resolve a room
    -- they were never shown).
    v_metadata := jsonb_build_object(
      'quest_id', v_entry.quest_id,
      'beat_id', v_entry.beat_id,
      'quest_loot_entry_id', v_entry.id,
      'source_type', v_entry.source_type,
      'source_id', v_entry.source_id
    );

    if v_entry.kind = 'item' then
      select l.image_url into v_base_image from public.library_items l where l.id = v_entry.base_library_item_id;
      if v_entry.library_item_id is not null then
        select * into v_lib from public.library_items li where li.id = v_entry.library_item_id;
        if v_lib is null then
          raise exception 'Prepared item % no longer exists', v_entry.library_item_id;
        end if;
        v_item_name := private.held_item_name(v_lib.name, v_lib.bases, v_entry.base_library_item_id);
        v_item_rarity := v_lib.rarity;
        v_image_url := case when v_lib.rarity = 'mundane' then v_lib.image_url else coalesce(v_lib.mundane_image_url, v_base_image) end;
        v_tags := v_lib.tags;
      else
        select * into v_item from public.items i where i.id = v_entry.item_id;
        if v_item is null then
          raise exception 'Prepared item % no longer exists', v_entry.item_id;
        end if;
        v_item_name := private.held_item_name(v_item.name, v_item.bases, v_entry.base_library_item_id);
        v_item_rarity := v_item.rarity;
        v_image_url := case when v_item.rarity = 'mundane' then v_item.image_url else coalesce(v_item.mundane_image_url, v_base_image) end;
        v_tags := v_item.tags;
      end if;
      v_metadata := v_metadata || jsonb_build_object(
        'item_id', v_entry.item_id,
        'library_item_id', v_entry.library_item_id,
        'base_library_item_id', v_entry.base_library_item_id,
        'item_name', v_item_name,
        'item_rarity', v_item_rarity,
        'quantity', v_entry.quantity,
        'quantity_remaining', v_entry.quantity,
        'claims', '[]'::jsonb,
        'image_url', v_image_url,
        'description', null,
        'is_container', 'container' = any(v_tags),
        'claimed_by_user_id', null,
        'claimed_by_name', null,
        'claimed_party_member_id', null,
        'roll_mode', p_roll_mode
      );
      v_message := 'dropped ' || case when v_entry.quantity > 1 then v_entry.quantity || 'x ' else '' end || v_item_name;
    elsif v_entry.kind = 'currency' then
      v_metadata := v_metadata || jsonb_build_object(
        'label', nullif(v_entry.label, ''),
        'coins', private.coins_add(v_entry.payload->'coins', '{}'::jsonb),
        'claimed_by_user_id', null,
        'claimed_by_name', null,
        'claimed_party_member_id', null
      );
      v_message := 'dropped '
        || case when v_entry.label <> '' then v_entry.label || ': ' else 'currency: ' end
        || private.coins_text(v_entry.payload->'coins', private.campaign_currency(v_entry.campaign_id));
    else
      v_metadata := v_entry.payload || v_metadata || jsonb_build_object('claims', '[]'::jsonb);
      v_message := 'dropped a chest from ' || coalesce(nullif(v_entry.payload->>'loot_table_name', ''), nullif(v_entry.label, ''), 'prepared loot');
    end if;

    insert into public.campaign_messages (
      campaign_id, user_id, recipient_user_id, sender_name, message, type, metadata
    ) values (
      v_entry.campaign_id, auth.uid(), null, v_sender_name, v_message,
      case v_entry.kind when 'item' then 'item_drop' when 'currency' then 'currency_drop' else 'loot_chest' end,
      v_metadata
    ) returning id into v_message_id;

    -- Given: claimed for the character in this same transaction, so nobody can
    -- grab it first. A chest is opened at the table and stays as it is.
    if p_roll_mode = 'give' then
      if v_entry.kind = 'item' then
        perform public.claim_item_drop(v_message_id, v_member.name, v_member.id, null);
      elsif v_entry.kind = 'currency' then
        perform public.claim_currency_drop(v_message_id, v_member.name, v_member.id);
      end if;
    end if;

    update public.loot_placements
    set dispatch_message_id = v_message_id, dispatched_at = now()
    where id = v_entry.id;

    -- #830: dropping a room's loot is looting the room. See 20261003083553 for
    -- why the insert is not wrapped in an insufficient_privilege handler.
    if v_entry.location_id is not null then
      if not exists (
        select 1 from public.location_state
        where location_id = v_entry.location_id and fact = 'looted' and value
      ) then
        insert into public.location_state_events (user_id, location_id, fact, value, note)
        values (auth.uid(), v_entry.location_id, 'looted', true, 'Loot was dropped from this room');
      end if;
    end if;

    loot_entry_id := v_entry.id;
    message_id := v_message_id;
    delivery_state := 'chat';
    return next;
  end loop;
end;
$$;

create or replace function private.validate_loot_placement() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $$
declare
  v_currency jsonb;
begin
  -- See 20261013231042 for why the availability check runs only on a change.
  if new.kind = 'item'
     and new.item_id is not null
     and (tg_op = 'INSERT'
          or new.item_id is distinct from old.item_id
          or new.campaign_id is distinct from old.campaign_id)
     and not exists (
    select 1 from public.items i
    where i.id = new.item_id
      and private.can_use_in_campaign(i.user_id, i.campaign_id, new.campaign_id)
  ) then
    raise exception 'Item is not available to this campaign' using errcode = '23514';
  end if;

  -- Currency loot is a coin map in the campaign's own denominations, worth
  -- something.
  if new.kind = 'currency' then
    v_currency := private.campaign_currency(new.campaign_id);
    if not private.valid_coins(coalesce(new.payload->'coins', 'null'::jsonb)) then
      raise exception 'Currency loot must count whole, non-negative coins' using errcode = '23514';
    end if;
    if not private.coins_known(new.payload->'coins', v_currency) then
      raise exception 'Currency loot must use this campaign''s coins' using errcode = '23514';
    end if;
    if private.coins_value(new.payload->'coins', v_currency) = 0 then
      raise exception 'Currency loot must contain at least one coin' using errcode = '23514';
    end if;
  end if;

  if new.kind = 'loot_chest' and (
    jsonb_typeof(new.payload->'rolled_atoms') is distinct from 'array'
    or jsonb_typeof(new.payload->'claims_total') is distinct from 'number'
    or (new.payload->>'claims_total')::integer < 1
  ) then
    raise exception 'Loot chest requires rolled_atoms and a positive claims_total' using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' and old.dispatched_at is not null and (
    new.beat_id is distinct from old.beat_id
    or new.quest_id is distinct from old.quest_id
    or new.location_id is distinct from old.location_id
    or new.campaign_id is distinct from old.campaign_id
    or new.kind is distinct from old.kind
    or new.item_id is distinct from old.item_id
    or new.library_item_id is distinct from old.library_item_id
    or new.base_library_item_id is distinct from old.base_library_item_id
    or new.quantity is distinct from old.quantity
    or new.payload is distinct from old.payload
    or new.source_type is distinct from old.source_type
    or new.source_id is distinct from old.source_id
    or new.dispatch_message_id is distinct from old.dispatch_message_id
    or new.dispatched_at is distinct from old.dispatched_at
  ) then
    raise exception 'Dispatched loot provenance is immutable' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.materialise_crafting_invention(p_invention_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row crafting_inventions%rowtype;
  v_owner uuid;
  v_draft jsonb;
  v_new jsonb;
  v_output_item uuid;
  v_output_library text;
  v_recipe uuid;
  v_ing jsonb;
  v_ing_item uuid;
  v_ing_library text;
  v_pos int := 0;
begin
  select * into v_row from crafting_inventions where id = p_invention_id;
  select c.user_id into v_owner from campaigns c where c.id = v_row.campaign_id;
  v_draft := v_row.draft;

  -- The output: an existing item, or a new one carrying the AI label.
  v_new := v_draft -> 'item' -> 'new';
  if v_new is not null and jsonb_typeof(v_new) = 'object' then
    insert into items (
      user_id, campaign_id, name, item_type, subtype, rarity, requires_attunement,
      attunement_requirements, weight, cost, damage_rolls, armor, mechanics, properties,
      charges, recharge, description, tags, ai_provenance)
    values (
      v_owner, v_row.campaign_id, v_new ->> 'name', v_new ->> 'item_type', v_new ->> 'subtype',
      v_new ->> 'rarity', coalesce((v_new ->> 'requires_attunement')::boolean, false),
      v_new ->> 'attunement_requirements', (v_new ->> 'weight')::numeric, v_new ->> 'cost',
      case when jsonb_typeof(v_new -> 'damage_rolls') = 'array' then v_new -> 'damage_rolls' end,
      case when jsonb_typeof(v_new -> 'armor') = 'object' then v_new -> 'armor' end, 
      case when jsonb_typeof(v_new -> 'passive') = 'array' and jsonb_array_length(v_new -> 'passive') > 0 then jsonb_build_object('passive', v_new -> 'passive') else '{}'::jsonb end
        || case when jsonb_typeof(v_new -> 'weapon') = 'object' then jsonb_build_object('weapon', v_new -> 'weapon') else '{}'::jsonb end,
      coalesce(array(select jsonb_array_elements_text(coalesce(v_new -> 'properties', '[]'::jsonb))), '{}'::text[]),
      (v_new ->> 'charges')::int, v_new ->> 'recharge', coalesce(v_new ->> 'description', ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(v_new -> 'tags', '[]'::jsonb))), '{}'::text[]),
      v_row.ai_provenance)
    returning id into v_output_item;
  else
    v_output_item := (v_draft -> 'item' -> 'ref' ->> 'item_id')::uuid;
    v_output_library := v_draft -> 'item' -> 'ref' ->> 'library_item_id';
    if not private.invention_ref_ok(v_output_item, v_output_library, v_row.campaign_id, v_owner) then
      raise exception 'The draft names an item outside this campaign' using errcode = '42501';
    end if;
  end if;

  insert into crafting_recipes (
    user_id, campaign_id, name, description, discipline, dc, requires_proficiency,
    requires_tools, crafting_time, crafting_time_unit, audience, audience_members, discoverable, ai_provenance)
  values (
    v_owner, v_row.campaign_id, v_draft -> 'recipe' ->> 'name',
    coalesce(v_draft -> 'recipe' ->> 'description', ''), v_row.discipline,
    (v_draft -> 'recipe' ->> 'dc')::int,
    coalesce((v_draft -> 'recipe' ->> 'requires_proficiency')::boolean, false),
    coalesce((v_draft -> 'recipe' ->> 'requires_tools')::boolean, true),
    (v_draft -> 'recipe' ->> 'crafting_time')::int,
    v_draft -> 'recipe' ->> 'crafting_time_unit', 'members', array[v_row.party_member_id], false,
    v_row.ai_provenance)
  returning id into v_recipe;

  insert into crafting_recipe_outputs (recipe_id, item_id, library_item_id, base_library_item_id, quantity, position)
  values (v_recipe, v_output_item, v_output_library, v_draft -> 'item' -> 'ref' ->> 'base_library_item_id', greatest(coalesce((v_draft ->> 'quantity')::int, 1), 1), 0);

  for v_ing in select value from jsonb_array_elements(coalesce(v_draft -> 'ingredients', '[]'::jsonb)) loop
    v_ing_item := null;
    v_ing_library := null;
    v_new := v_ing -> 'new';
    if v_new is not null and jsonb_typeof(v_new) = 'object' then
      -- A new material the DM accepts with the draft: a plain campaign item.
      insert into items (user_id, campaign_id, name, item_type, rarity, cost, description, tags, ai_provenance)
      values (v_owner, v_row.campaign_id, v_new ->> 'name', coalesce(v_new ->> 'item_type', 'crafting_material'),
              v_new ->> 'rarity', v_new ->> 'cost', coalesce(v_new ->> 'description', ''),
              coalesce(array(select jsonb_array_elements_text(coalesce(v_new -> 'tags', '[]'::jsonb))), '{}'::text[]),
              v_row.ai_provenance)
      returning id into v_ing_item;
    else
      v_ing_item := (v_ing -> 'ref' ->> 'item_id')::uuid;
      v_ing_library := v_ing -> 'ref' ->> 'library_item_id';
      if not private.invention_ref_ok(v_ing_item, v_ing_library, v_row.campaign_id, v_owner) then
        raise exception 'The draft names an item outside this campaign' using errcode = '42501';
      end if;
    end if;

    insert into crafting_recipe_ingredients (recipe_id, item_id, library_item_id, base_library_item_id, quantity, position)
    values (v_recipe, v_ing_item, v_ing_library, v_ing -> 'ref' ->> 'base_library_item_id', greatest(coalesce((v_ing ->> 'quantity')::int, 1), 1), v_pos);
    v_pos := v_pos + 1;
  end loop;

  return v_recipe;
end;
$$;

create or replace function public.get_player_visible_quest_beats(p_campaign_id uuid, p_quest_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS TABLE(id uuid, quest_id uuid, campaign_id uuid, visibility text, kind text, presentation_hint text, player_text text, story_order integer, attachments jsonb, visits jsonb, updated_at timestamp with time zone, staged_at_location_id uuid, thread_id uuid, thread_label text, is_current boolean, payoff jsonb)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $$

declare
  v_member uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- The reader: the seat, or the character a DM plays (reader_of refuses a non-DM that names one, and a character of
  -- another campaign).
  v_member := private.reader_of(p_campaign_id, p_play_as_member_id);

  return query
  with recursive scoped as (
    select b.id, b.quest_id, b.is_improvised, b.kind
    from public.quest_beats b
    join public.quests q on q.id = b.quest_id and q.campaign_id = b.campaign_id
    where b.campaign_id = p_campaign_id
      and (p_quest_id is null or b.quest_id = p_quest_id)
      and private.quest_shown_to(b.quest_id, v_member)
  ),
  roots as (
    select s.id
    from scoped s
    where not exists (
        select 1 from public.quest_beat_edges e where e.target_beat_id = s.id
      )
      and not s.is_improvised
      and s.kind is distinct from 'archived'
  ),
  walk as (
    select r.id as beat_id, 0 as depth, array[r.id] as seen
    from roots r
    union all
    select e.target_beat_id, w.depth + 1, w.seen || e.target_beat_id
    from walk w
    join public.quest_beat_edges e on e.source_beat_id = w.beat_id
    where not (e.target_beat_id = any(w.seen))
  ),
  depths as (
    select w.beat_id, max(w.depth) as depth
    from walk w
    group by w.beat_id
  ),

  -- ── Which thread a beat belongs to, on the player's side ─────────────────
  --
  -- Every quest has a "Main" thread from the day it is created (the
  -- create_quest_main_thread trigger), used both as the fallback and as the
  -- column a thread folds into until it has said something the party heard.
  main_threads as (
    select t.quest_id, t.id as main_thread_id
    from public.quest_threads t
    where t.campaign_id = p_campaign_id
      and (p_quest_id is null or t.quest_id = p_quest_id)
      and t.label = 'Main'
  ),
  -- The thread that actually walked into a beat, first. Asserts count — a
  -- beat recorded as already played is a real arrival. `seq`, not
  -- `created_at`: two transitions in one transaction share a timestamp.
  first_visit_thread as (
    select distinct on (tr.to_quest_id, tr.to_beat_id)
      tr.to_quest_id as quest_id, tr.to_beat_id as beat_id, tr.thread_id
    from public.quest_beat_transitions tr
    where tr.campaign_id = p_campaign_id
      and tr.thread_id is not null
      and tr.to_beat_id is not null
      and (p_quest_id is null or tr.to_quest_id = p_quest_id)
    order by tr.to_quest_id, tr.to_beat_id, tr.seq asc
  ),
  -- For a beat nobody has visited yet (revealed early, or rumoured ahead of
  -- the party), whichever live cursor can still reach it forward claims it.
  -- A waiting thread can still reach beyond its converge point; a closed or
  -- merged one reaches nowhere new.
  live_cursors as (
    select s.quest_id, s.thread_id, s.current_beat_id
    from public.quest_runtime_state s
    join public.quest_threads t on t.id = s.thread_id
    where s.campaign_id = p_campaign_id
      and (p_quest_id is null or s.quest_id = p_quest_id)
      and s.current_beat_id is not null
      and t.status in ('live', 'waiting')
  ),
  reach as (
    select lc.quest_id, lc.thread_id, lc.current_beat_id as beat_id, array[lc.current_beat_id] as seen
    from live_cursors lc
    union all
    select r.quest_id, r.thread_id, e.target_beat_id, r.seen || e.target_beat_id
    from reach r
    join public.quest_beat_edges e
      on e.source_beat_id = r.beat_id and e.quest_id = r.quest_id
    where not (e.target_beat_id = any(r.seen))
  ),
  -- Two live threads reaching the same beat: the senior one (oldest, Main
  -- when it qualifies) wins — deterministic, and keeps a foreshadowed beat
  -- out of a thread that only glimpses it from a spur.
  forward_thread as (
    select distinct on (r.quest_id, r.beat_id)
      r.quest_id, r.beat_id, r.thread_id
    from reach r
    join public.quest_threads t on t.id = r.thread_id
    order by r.quest_id, r.beat_id, t.created_at asc, t.id asc
  ),
  raw_assign as (
    select
      b.id as beat_id, b.quest_id,
      coalesce(fv.thread_id, ft.thread_id, mt.main_thread_id) as raw_thread_id
    from public.quest_beats b
    join scoped s on s.id = b.id
    left join first_visit_thread fv on fv.quest_id = b.quest_id and fv.beat_id = b.id
    left join forward_thread ft on ft.quest_id = b.quest_id and ft.beat_id = b.id
    left join main_threads mt on mt.quest_id = b.quest_id
    where private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member)
  ),
  -- A thread earns its own column once at least one beat assigned to it is
  -- revealed. All rumour or hidden means a layer opened in secret: it stays
  -- folded into Main until it says something the party has heard.
  earned_threads as (
    select distinct ra.quest_id, ra.raw_thread_id
    from raw_assign ra
    join public.quest_beats b on b.id = ra.beat_id
    where b.visibility = 'revealed' and private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member) and ra.raw_thread_id is not null
  ),
  assign as (
    select
      ra.beat_id,
      case when et.raw_thread_id is not null then ra.raw_thread_id else mt.main_thread_id end as thread_id
    from raw_assign ra
    left join earned_threads et on et.quest_id = ra.quest_id and et.raw_thread_id = ra.raw_thread_id
    left join main_threads mt on mt.quest_id = ra.quest_id
  )

  select
    b.id,
    b.quest_id,
    b.campaign_id,
    b.visibility,
    b.kind,
    b.presentation_hint,
    -- The one change in this version: the text passes the secret-block strip.
    private.withhold_secret_blocks(case b.visibility when 'rumored' then b.rumor_text when 'revealed' then b.reveal_text end),
    coalesce(d.depth, 1000000)::integer,
    case when b.visibility = 'revealed' then coalesce((
      select jsonb_agg(safe.summary order by safe.sort_order, safe.created_at, safe.attachment_id)
      from (
        select a.id attachment_id, a.sort_order, a.created_at,
          jsonb_strip_nulls(jsonb_build_object(
            'attachment_id', a.id, 'type', qr.ref_type, 'ref_id', qr.ref_id,
            'role', nullif(a.role, '')
          )) summary
        from public.quest_beat_attachments a
        join public.quest_refs qr on qr.quest_id = a.quest_id and qr.is_player_visible and (
          (a.attachment_type = 'quest_ref' and qr.id::text = a.ref_id)
          or (a.attachment_type in ('encounter', 'npc', 'faction', 'item', 'monster')
            and qr.ref_type = a.attachment_type
            and qr.ref_id::text = a.ref_id)
        )
        where a.beat_id = b.id
      ) safe
    ), '[]'::jsonb) else '[]'::jsonb end,
    coalesce((
      select jsonb_agg(jsonb_build_object('visit_id', t.id, 'visited_at', t.created_at) order by t.created_at, t.id)
      from public.quest_beat_transitions t
      where t.campaign_id = b.campaign_id and t.to_quest_id = b.quest_id and t.to_beat_id = b.id
    ), '[]'::jsonb),
    b.updated_at,
    case when b.visibility = 'revealed' then b.staged_at_location_id end,
    a.thread_id,
    th.label,
    exists (
      select 1
      from public.quest_runtime_state s2
      join public.quest_threads t2 on t2.id = s2.thread_id
      where s2.campaign_id = b.campaign_id
        and s2.quest_id = b.quest_id
        and s2.current_beat_id = b.id
        and t2.status in ('live', 'waiting')
    ),
    case when b.visibility = 'revealed' then coalesce((
      select jsonb_agg(entry.item order by entry.item_group, entry.sort_at, entry.tiebreak)
      from (
        -- Knowledge the party learned here: journal entries a grant_knowledge
        -- rule wrote from an event on one of this beat's arrival transitions.
        select 1 as item_group, ev.created_at as sort_at, ev.id as tiebreak,
          jsonb_build_object('kind', 'knowledge', 'text', pje.content) as item
        from public.quest_consequence_events ev
        join public.quest_beat_transitions trx on trx.id = ev.transition_id
        join public.player_journal_entries pje on pje.id = ev.journal_entry_id
        where trx.campaign_id = b.campaign_id
          and trx.to_quest_id = b.quest_id
          and trx.to_beat_id = b.id
          and ev.journal_entry_id is not null

        union all

        -- Loot dispatched from this beat. Only dispatched rows: loot still
        -- held is DM prep, not yet part of the party's story. The delivery
        -- ladder collapses to the two states a player acts on.
        select 2, l.dispatched_at, l.id,
          jsonb_build_object(
            'kind', 'loot',
            'label', coalesce(nullif(l.label, ''), private.held_item_name(coalesce(i.name, li.name), coalesce(i.bases, li.bases), l.base_library_item_id), l.payload ->> 'loot_table_name', 'Loot'),
            'state', computed.state,
            'claimed_by', case when computed.state = 'claimed' then computed.claimed_by else null end,
            'message_id', l.dispatch_message_id
          )
        from public.loot_placements l
        left join public.items i on i.id = l.item_id
        left join public.library_items li on li.id = l.library_item_id
        left join public.campaign_messages m on m.id = l.dispatch_message_id
        cross join lateral (
          select
            case
              when m.id is null then 'claimed'
              when l.kind = 'item' and coalesce((m.metadata ->> 'quantity_remaining')::integer, l.quantity) <= 0 then 'claimed'
              when l.kind = 'currency' and m.metadata ->> 'claimed_by_user_id' is not null then 'claimed'
              when l.kind = 'loot_chest' and jsonb_array_length(coalesce(m.metadata -> 'claims', '[]'::jsonb)) >= coalesce((m.metadata ->> 'claims_total')::integer, 0) then 'claimed'
              else 'claimable'
            end as state,
            case
              when l.kind = 'currency' then m.metadata ->> 'claimed_by_name'
              else (
                select string_agg(distinct coalesce(claim ->> 'name', claim ->> 'claimed_by_name'), ', ')
                from jsonb_array_elements(coalesce(m.metadata -> 'claims', '[]'::jsonb)) claim
              )
            end as claimed_by
        ) computed
        where l.beat_id = b.id and l.dispatched_at is not null
      ) entry
    ), '[]'::jsonb) else '[]'::jsonb end
  from public.quest_beats b
  join scoped s on s.id = b.id
  left join depths d on d.beat_id = b.id
  left join assign a on a.beat_id = b.id
  left join public.quest_threads th on th.id = a.thread_id
  where private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member)
  order by 8, b.canvas_x, b.created_at, b.id;
end;
$$;

-- get_loot_placements gains a column, so it is made again.
drop function public.get_loot_placements(uuid, uuid, uuid);
CREATE FUNCTION public.get_loot_placements(p_campaign_id uuid, p_quest_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid) RETURNS TABLE(id uuid, beat_id uuid, quest_id uuid, location_id uuid, campaign_id uuid, kind text, item_id uuid, library_item_id text, base_library_item_id text, quantity integer, label text, payload jsonb, source_type text, source_id uuid, sort_order integer, dispatch_message_id uuid, dispatched_at timestamp with time zone, delivery_state text, quantity_remaining integer, claimed_by_names text[], handed_out_this_session boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $$
  with current_session as (
    select max(t.created_at) as started_at
    from public.quest_beat_transitions t
    where t.campaign_id = p_campaign_id and t.transition_kind = 'enter'
  )
  select
    l.id, l.beat_id, l.quest_id, l.location_id, l.campaign_id, l.kind, l.item_id, l.library_item_id, l.base_library_item_id,
    l.quantity, coalesce(nullif(l.label, ''), private.held_item_name(coalesce(i.name, li.name), coalesce(i.bases, li.bases), l.base_library_item_id), l.payload->>'loot_table_name', 'Loot'),
    l.payload, l.source_type, l.source_id, l.sort_order,
    l.dispatch_message_id, l.dispatched_at,
    case
      when l.dispatched_at is null then 'held'
      when m.id is null then 'message_removed'
      when l.kind = 'item' and coalesce((m.metadata->>'quantity_remaining')::integer, l.quantity) <= 0 then 'claimed'
      when l.kind = 'item' and jsonb_array_length(coalesce(m.metadata->'claims', '[]'::jsonb)) > 0 then 'partially_claimed'
      when l.kind = 'currency' and m.metadata->>'claimed_by_user_id' is not null then 'claimed'
      when l.kind = 'loot_chest' and jsonb_array_length(coalesce(m.metadata->'claims', '[]'::jsonb)) >= coalesce((m.metadata->>'claims_total')::integer, 0) then 'claimed'
      when l.kind = 'loot_chest' and jsonb_array_length(coalesce(m.metadata->'claims', '[]'::jsonb)) > 0 then 'partially_claimed'
      else 'chat'
    end,
    case
      when m.id is null then l.quantity
      when l.kind = 'item' then greatest(coalesce((m.metadata->>'quantity_remaining')::integer, l.quantity), 0)
      when l.kind = 'currency' then case when m.metadata->>'claimed_by_user_id' is null then 1 else 0 end
      else greatest(coalesce((m.metadata->>'claims_total')::integer, 0) - jsonb_array_length(coalesce(m.metadata->'claims', '[]'::jsonb)), 0)
    end,
    case
      when m.id is null then '{}'::text[]
      when l.kind = 'currency' then array_remove(array[m.metadata->>'claimed_by_name'], null)
      else coalesce((
        select array_agg(distinct coalesce(claim->>'name', claim->>'claimed_by_name') order by coalesce(claim->>'name', claim->>'claimed_by_name'))
        from jsonb_array_elements(coalesce(m.metadata->'claims', '[]'::jsonb)) claim
        where coalesce(claim->>'name', claim->>'claimed_by_name') is not null
      ), '{}'::text[])
    end,
    coalesce(m.created_at >= current_session.started_at, false)
  from public.loot_placements l
  left join public.items i on i.id = l.item_id
  left join public.library_items li on li.id = l.library_item_id
  left join public.campaign_messages m on m.id = l.dispatch_message_id
  cross join current_session
  where l.campaign_id = p_campaign_id
    and (p_quest_id is null or l.quest_id = p_quest_id)
    and (p_location_id is null or l.location_id = p_location_id)
    and private.is_campaign_dm(p_campaign_id)
  order by l.beat_id nulls last, l.location_id nulls last, l.sort_order, l.created_at, l.id;
$$;

revoke all on function public.get_loot_placements(uuid, uuid, uuid) from public, anon;
grant execute on function public.get_loot_placements(uuid, uuid, uuid) to authenticated, service_role;

-- A recipe ingredient that names a base asks for it; one that leaves it open takes any.
create or replace function public.craft_experiment(p_party_member_id uuid, p_discipline text, p_row_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_campaign uuid;
  v_rows int;
  v_hide_hints boolean;
  v_result jsonb;
begin
  v_campaign := private.craft_bench_guard(p_party_member_id, p_row_ids, false);

  if p_discipline is null then
    raise exception 'Lay out between one and eight items' using errcode = '22023';
  end if;

  -- One element per dish; a row id repeats when its stack fills several.
  v_rows := cardinality(p_row_ids);

  -- No row means the rule's default, which is on (defaultEnabled in the client registry).
  select not coalesce(
    (select cr.enabled from campaign_rules cr
      where cr.campaign_id = v_campaign and cr.rule_key = 'crafting_near_miss_hints'),
    true)
    into v_hide_hints;

  with
  placed as (
    -- One row per dish, so a stack laid twice is two dishes. Its tags come from whichever
    -- catalogue the row references. `idx` is the dish's bit (0-7) in the masks below.
    select pi.item_id, pi.library_item_id, pi.base_library_item_id, coalesce(i.tags, li.tags) as tags,
           (d.ord - 1)::int as idx
    from unnest(p_row_ids) with ordinality as d(id, ord)
    join party_inventory pi on pi.id = d.id
    left join items i on i.id = pi.item_id
    left join library_items li on li.id = pi.library_item_id
  ),
  sized as (
    -- Only recipes within one ingredient of the laid-out count can match or be a near miss.
    -- A recipe with no ingredients cannot be found by materials at all.
    select r.id, r.name, r.created_at, count(g.id)::int as n_ing
    from crafting_recipes r
    join crafting_recipe_ingredients g on g.recipe_id = r.id
    where r.campaign_id = v_campaign
      and r.discipline = p_discipline
      and r.discoverable
      and not private.in_audience(r.audience, r.audience_members, p_party_member_id)
    group by r.id
    having count(g.id) between greatest(v_rows - 1, 1) and v_rows + 1
  ),
  fits as (
    -- Per ingredient, the bitmask of dishes that could fill it: the same item, or a row carrying
    -- all its tags. 0 means nothing laid out fits it.
    select g.recipe_id, g.position, g.id,
           coalesce(bit_or(1 << p.idx), 0) as mask
    from crafting_recipe_ingredients g
    join sized z on z.id = g.recipe_id
    left join placed p on
      (g.item_id is not null and p.item_id = g.item_id and (g.base_library_item_id is null or p.base_library_item_id = g.base_library_item_id))
      or (g.library_item_id is not null and p.library_item_id = g.library_item_id and (g.base_library_item_id is null or p.base_library_item_id = g.base_library_item_id))
      or (g.item_id is null and g.library_item_id is null
          and cardinality(g.tags) > 0 and p.tags @> g.tags)
    group by g.recipe_id, g.position, g.id
  ),
  scored as (
    -- One aggregated pass, then the matching on at most eight bits per recipe
    -- (private.craft_max_matching). An earlier recursive-CTE version scanned the unindexed edge
    -- list per search state and took seconds on a campaign of hundreds of broad-tag recipes
    -- (audit, 24 Oct 2026); this one is linear in the recipes and cheap per recipe.
    select z.id, z.name, z.created_at, z.n_ing,
           private.craft_max_matching(array_agg(f.mask order by f.position, f.id), v_rows) as m
    from sized z
    join fits f on f.recipe_id = z.id
    group by z.id, z.name, z.created_at, z.n_ing
  )
  select coalesce(
    (select jsonb_build_object('result', 'match', 'recipe_id', sc.id, 'name', sc.name)
       from scored sc
      where sc.n_ing = v_rows and sc.m = v_rows
      order by sc.created_at, sc.id
      limit 1),
    case
      when not v_hide_hints and exists (select 1 from scored sc where sc.n_ing = v_rows + 1 and sc.m = v_rows)
        then jsonb_build_object('result', 'near', 'hint', 'missing')
      when not v_hide_hints and exists (select 1 from scored sc where sc.n_ing = v_rows - 1 and sc.m = sc.n_ing)
        then jsonb_build_object('result', 'near', 'hint', 'extra')
      else jsonb_build_object('result', 'none')
    end
  ) into v_result;

  if v_result ->> 'result' = 'match' then
    -- The reveal: the character joins the recipe's audience, so RLS lets the player read it
    -- from now on. The row's ring triggers tell every open client.
    -- Guarded so two simultaneous matches append the character once, and pinned to the campaign.
    update crafting_recipes
       set audience = private.audience_after_adding(audience, audience_members, array[p_party_member_id]),
           audience_members = private.audience_members_after_adding(audience, audience_members, array[p_party_member_id])
     where id = (v_result ->> 'recipe_id')::uuid
       and campaign_id = v_campaign
       and not private.in_audience(audience, audience_members, p_party_member_id);
  end if;

  return v_result;
end;
$$;

create or replace function private.guard_table_question_answer() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
declare
  v_q public.table_questions;
  v_is_dm boolean;
  v_max integer;
  v_question_id uuid;
  v_option jsonb;
  v_ref_kind text;
  v_ref_id text;
begin
  v_question_id := case when tg_op = 'DELETE' then old.question_id else new.question_id end;

  select * into v_q from public.table_questions where id = v_question_id;
  if not found then
    -- Cascading from a deleted question, or a question the caller cannot read
    -- (the foreign key and RLS report the latter).
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- Server code (no JWT) is trusted, like the DM.
  v_is_dm := auth.uid() is null or coalesce(private.is_campaign_dm(v_q.campaign_id), false);

  if tg_op = 'DELETE' then
    if not v_is_dm and (v_q.closed_at is not null or v_q.mode = 'roll' or v_q.gift) then
      raise exception 'Only the DM can take back this answer' using errcode = '42501';
    end if;
    return old;
  end if;

  new.campaign_id := v_q.campaign_id;

  if tg_op = 'UPDATE' then
    if new.question_id is distinct from old.question_id or new.user_id is distinct from old.user_id then
      raise exception 'An answer cannot move to another question or member' using errcode = '23514';
    end if;
    if not v_is_dm and v_q.closed_at is not null then
      raise exception 'This question is closed' using errcode = '42501';
    end if;
    if not v_is_dm and v_q.gift
       and (new.option_id is distinct from old.option_id
            or new.party_member_id is distinct from old.party_member_id) then
      raise exception 'A gift is yours to keep' using errcode = '42501';
    end if;
    -- What a gift gave is the guard's to write, never the client's.
    new.companion_id := old.companion_id;
    new.inventory_item_id := old.inventory_item_id;
  else
    if not v_is_dm and v_q.closed_at is not null then
      raise exception 'This question is closed' using errcode = '42501';
    end if;
    new.companion_id := null;
    new.inventory_item_id := null;
  end if;

  -- The character must be one the answering member plays.
  if new.party_member_id is not null
     and (tg_op = 'INSERT' or new.party_member_id is distinct from old.party_member_id)
     and not v_is_dm
     and not exists (
       select 1 from public.party_members pm
        where pm.id = new.party_member_id
          and pm.campaign_id = v_q.campaign_id
          and (pm.owner_user_id = new.user_id or (pm.owner_user_id is null and pm.user_id = new.user_id))
     ) then
    raise exception 'That character is not yours' using errcode = '42501';
  end if;

  if v_q.mode = 'roll' then
    if tg_op = 'INSERT' then
      v_max := split_part(v_q.dice, 'd', 2)::integer;
      new.rolled := (1 + floor(random() * v_max))::smallint;
      new.option_id := (
        select o ->> 'id'
          from jsonb_array_elements(v_q.options) o
         where (o ->> 'min')::integer <= new.rolled and new.rolled <= (o ->> 'max')::integer
         limit 1);
    else
      -- What was rolled stays rolled.
      new.rolled := old.rolled;
      new.option_id := old.option_id;
    end if;
    return new;
  end if;

  -- A pick or a vote names one of the options, and rolls nothing.
  new.rolled := null;
  if new.option_id is null or not exists (
    select 1 from jsonb_array_elements(v_q.options) o where o ->> 'id' = new.option_id
  ) then
    raise exception 'Choose one of the options' using errcode = '23514';
  end if;

  if v_q.exclusive and (tg_op = 'INSERT' or new.option_id is distinct from old.option_id) then
    -- Two players tapping the same picture at once: one waits for the other.
    perform pg_advisory_xact_lock(hashtextextended('table_question:' || v_q.id::text, 0));
    if exists (
      select 1 from public.table_question_answers a
       where a.question_id = v_q.id and a.option_id = new.option_id and a.id <> new.id
    ) then
      raise exception 'Someone has already chosen that one' using errcode = '23505';
    end if;
  end if;

  -- A gift: what was picked becomes the character's, as the player (this function
  -- is invoker, so the pack and companion policies hold exactly as for a hand edit).
  if v_q.gift and tg_op = 'INSERT' then
    if new.party_member_id is null then
      raise exception 'A gift goes to a character' using errcode = '23514';
    end if;
    -- One gift per member, judged before granting: an upsert fires this BEFORE
    -- INSERT on the proposed row and only then finds the conflict and turns into
    -- an update, so without this a replayed upsert would grant again each time
    -- (found in the pre-push audit). The lock makes a second, concurrent first
    -- answer wait and then see the first.
    perform pg_advisory_xact_lock(hashtextextended('table_gift:' || v_q.id::text || ':' || new.user_id::text, 0));
    if exists (
      select 1 from public.table_question_answers a where a.question_id = v_q.id and a.user_id = new.user_id
    ) then
      raise exception 'A gift is yours to keep' using errcode = '42501';
    end if;
    select o into v_option from jsonb_array_elements(v_q.options) o where o ->> 'id' = new.option_id;
    v_ref_kind := v_option -> 'ref' ->> 'kind';
    v_ref_id := v_option -> 'ref' ->> 'id';
    if v_ref_kind = 'item' then
      -- The reference is an entry, or an entry on a base (`entry@base`, src/lib/itemRef.ts).
      insert into public.party_inventory (campaign_id, user_id, name, quantity, carried_by, location, item_id, library_item_id, base_library_item_id)
      select v_q.campaign_id, new.user_id, v_option ->> 'label', 1, new.party_member_id, 'backpack',
        -- A campaign item is a uuid, a library item a text id (the #597 split).
        case when entry ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then entry::uuid end,
        case when entry !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then entry end,
        nullif(split_part(v_ref_id, '@', 2), '')
      from (select split_part(v_ref_id, '@', 1) as entry) r
      returning id into new.inventory_item_id;
    elsif v_ref_kind in ('monster', 'npc') then
      -- A creature is a pet and an NPC an ally. The stats are placeholders the DM
      -- tunes, and neither fights until the DM makes it combat-ready.
      insert into public.companions (
        campaign_id, user_id, name, companion_type, source_type, source_monster_id, source_npc_id,
        owner_party_member_id, combat_ready, portrait_url, portrait_focal_point)
      values (
        v_q.campaign_id, new.user_id, v_option ->> 'label',
        (case when v_ref_kind = 'monster' then 'pet' else 'ally' end)::public.companion_type,
        v_ref_kind::public.companion_source_type,
        case when v_ref_kind = 'monster' then v_ref_id end,
        case when v_ref_kind = 'npc' then v_ref_id::uuid end,
        new.party_member_id, false, v_option ->> 'image_url', v_option -> 'focal')
      returning id into new.companion_id;
    end if;
  end if;

  return new;
end;
$_$;

-- The players' projection of items names its columns by position. The list of bases, with its pictures, is part of what identifying tells.
create or replace function public.get_player_visible_items(p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS SETOF public.items
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$

declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  -- A DM plays one character, in that character's campaign; reader_of refuses a non-DM that names one, and a character
  -- of another campaign. Anyone else reads as their own seat, row by row.
  if p_play_as_member_id is not null then
    v_play_campaign := coalesce(null::uuid, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;
  return query
  with vault as (
    select pi.item_id,
           bool_and(pi.is_identified)  as all_identified,
           bool_and(pi.curse_revealed) as all_curse_revealed,
           -- Whether the character being read for carries a copy they have identified.
           bool_or(pi.is_identified and pi.carried_by = coalesce(v_play_as, private.my_party_member_id(pi.campaign_id))) as own_identified
    from party_inventory pi
    join campaign_members cm on cm.campaign_id = pi.campaign_id
    where cm.user_id = (select auth.uid())
      and pi.item_id is not null
    group by pi.item_id
  )
  select
    i.id,
    i.user_id,
    i.name,
    i.item_type,
    i.subtype,
    i.rarity,
    i.requires_attunement,
    i.attunement_requirements,
    i.weight,
    i.cost,
    i.damage_rolls,
    i.properties,
    i.charges,
    i.recharge,
    i.spell_ids,
    case when v.item_id is not null and not v.all_identified then null else private.withhold_secret_blocks(i.description) end,
    i.source,
    i.tags,
    case when v.item_id is not null and not v.all_identified then null else i.image_url end,
    i.created_at,
    i.updated_at,
    case when v.item_id is not null and not v.all_identified then null else i.image_focal_point end,
    i.weapon_range,
    i.versatile_damage,
    i.source_title,
    i.source_url,
    case when v.item_id is not null and v.all_curse_revealed then private.withhold_secret_blocks(i.curse_description) else null end,
    i.is_arcane_focus,
    private.withhold_secret_blocks(i.mundane_description),
    i.mundane_image_url,
    i.mundane_image_focal_point,
    i.bundle_items,
    i.campaign_id,
    null::text,                      -- dm_notes (DM-only)
    i.ruleset,
    i.conceptual_key,
    i.source_document_key,
    i.source_record_key,
    i.source_revision,
    i.source_license,
    i.provenance - 'imported',
    i.mastery,
    i.ai_provenance,
    case when v.item_id is not null and not v.all_identified then null else private.withhold_secret_blocks(i.content) end,
    i.content_player_writable,
    i.armor,
    -- The item's rules follow the reader's own copy: another copy still unidentified (in the party's loot) must not take the
    -- bonus off the one they know. Every reader of the rules asks each row whether it is identified.
    case when v.item_id is not null and not v.all_identified and v.own_identified is not true then '{}'::jsonb else i.mechanics end,
    case when v.item_id is not null and not v.all_identified then null else i.bases end
  from items i
  left join vault v on v.item_id = i.id
  where
    exists (
      select 1
      from party_inventory pi
      join campaign_members cm on cm.campaign_id = pi.campaign_id
      where pi.item_id = i.id
        and cm.user_id = (select auth.uid())
        and (v_play_campaign is null or pi.campaign_id = v_play_campaign)
    )
    or exists (
      select 1
      from store_items si
      join locations l on l.id = si.location_id
      where si.item_id = i.id
        and (v_play_campaign is null or l.campaign_id = v_play_campaign)
        and private.in_audience(l.audience, l.audience_members, coalesce(v_play_as, private.reader_of(l.campaign_id)))
        and l.is_inventory_shared = true
        and si.visible = true
    );
end;
$$;

-- The Vault's list: an entry with bases is found by a base's name, shows a base's picture when it has none of its own, and says how many it comes on.
create or replace function public.browse_items(p_slugs text[], p_ruleset text, p_campaign_id uuid DEFAULT NULL::uuid, p_search text DEFAULT NULL::text, p_type text DEFAULT NULL::text, p_rarity text DEFAULT NULL::text, p_source text DEFAULT NULL::text, p_scope text DEFAULT NULL::text, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with
  pat as (select private.contains_pattern(p_search) as p),
  own as (
    select i.id::text as id, i.name, i.item_type, i.rarity, i.subtype, i.tags, i.source, i.source_title,
           i.source_document_key, i.source_record_key, coalesce(nullif(i.image_url, ''), i.bases -> 'items' -> 0 ->> 'image_url') as image_url,
           case when nullif(i.image_url, '') is null and i.bases is not null then i.bases -> 'items' -> 0 -> 'focal_point' else i.image_focal_point end as image_focal_point,
           i.damage_rolls, i.armor, i.charges, i.requires_attunement, i.bases, i.content is not null as has_content,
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
           l.source_document_key, l.source_record_key, coalesce(nullif(l.image_url, ''), l.bases -> 'items' -> 0 ->> 'image_url') as image_url,
           case when nullif(l.image_url, '') is null and l.bases is not null then l.bases -> 'items' -> 0 -> 'focal_point' else l.image_focal_point end as image_focal_point,
           l.damage_rolls, l.armor, l.charges, l.requires_attunement, l.bases, false as has_content,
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
            or exists (select 1 from unnest(f.tags) t where t ilike pat.p)
            -- "longsword" finds what comes on one.
            or exists (select 1 from jsonb_array_elements(f.bases -> 'items') b join public.library_items bl on bl.id = b ->> 'item' where bl.name ilike pat.p))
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
               'damage_rolls', damage_rolls, 'armor', armor, 'charges', charges,
               'requires_attunement', requires_attunement, 'base_count', coalesce(jsonb_array_length(bases -> 'items'), 0),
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

create or replace function private.message_item_ids(p_metadata jsonb) RETURNS SETOF uuid
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public', 'private'
    AS $_$
declare
  v text;
begin
  for v in
    select jsonb_path_query(p_metadata, '$.item_id') #>> '{}'
    union
    select jsonb_path_query(p_metadata, '$.rolled_atoms[*].item_id') #>> '{}'
  loop
    -- A JSON null reads as SQL NULL here: no item, not an unshown one.
    continue when v is null;
    begin
      -- A rolled atom holds the reference, which may be an entry on a base (`entry@base`): the entry is what was shown.
      return next split_part(v, '@', 1)::uuid;
    exception when invalid_text_representation then
      null;
    end;
  end loop;
end;
$_$;
