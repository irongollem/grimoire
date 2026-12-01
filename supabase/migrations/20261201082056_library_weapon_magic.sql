-- A weapon's own magic as data (#1359 part a, #911): the plain bonuses and "its damage is magical" of the library's magic weapons
-- and ammunition, read from their text this once. No table and no column: `mechanics.weapon` (src/types/itemRules.types.ts) sits in
-- the `mechanics` the library and campaign items already have. Extra damage dice, critical ranges and the rest are written by hand
-- when the repeated rows fold into one entry each (#1359 part c).
--
-- Ammunition first: four rows and a family the importer called weapons, which nothing could load into a quiver.
update public.library_items set item_type = 'ammunition'
 where item_type = 'weapon'
   and (id like 'srd\_srd\_2024\_ammunition\_%' or id like 'srd\_a5e\_ammunition\_%' or id = 'srd_toh_phase_arrow');

with magic as (
  select id, name, mechanics,
         regexp_replace(regexp_replace(description, '[_*\\]', '', 'g'), '\s+', ' ', 'g') as text
    from public.library_items
   where item_type in ('weapon', 'ammunition') and rarity <> 'mundane'
     -- The publishers' magic items. The app's own arrows (adamantine, silvered) are made of something, not magic.
     and source in ('srd', 'srd-2014', 'srd-2024', 'a5e', 'toh', 'vom')
     and not (mechanics ? 'weapon')
), read as (
  select id, mechanics,
         -- "You gain a +2 bonus to attack rolls and damage rolls made with this magic weapon." A few say "You gain a +2 to attack
         -- and damage rolls"; only that sentence may leave "bonus" out ("it grants +1 ... for 10 minutes" is not the weapon's own).
         regexp_match(text, '(?:(?:gain|have|grants|grants you) (?:a )?(?=\+[123] bonus )|You gain a (?=\+[123] to ))\+([123]) (?:bonus )?(?:to|on) attack(?: rolls)?( and damage)?') as bonus,
         -- "Longsword (+2)", "War-Pick (+1)": the text says only "the bonus is determined by the weapon's rarity".
         (regexp_match(name, '^[A-Z][A-Za-z, -]* \(?\+([123])\)?$'))[1] as named
    from magic
)
update public.library_items li
   set mechanics = li.mechanics || jsonb_build_object('weapon',
         '{"magical": true}'::jsonb
         || case
              when r.bonus is not null then
                jsonb_build_object('attack', r.bonus[1]::integer)
                || case when r.bonus[2] is null then '{}'::jsonb else jsonb_build_object('damage', r.bonus[1]::integer) end
              when r.named is not null then jsonb_build_object('attack', r.named::integer, 'damage', r.named::integer)
              else '{}'::jsonb
            end)
  from read r
 where r.id = li.id;

-- Which weapons each piece of ammunition can be loaded into. A stack is matched to a weapon by these tags alone, and the
-- publishers' rows came without any, so a magic arrow could not be fired. Read from each row's text this once.
-- "Ammunition" (+N, slaying, and the ones that name no kind) fits every kind.
update public.library_items
   set tags = tags || array['arrow','bolt','bullet','needle','firearm-bullet']
 where item_type = 'ammunition' and coalesce(cardinality(tags), 0) = 0
   and (id like 'srd\_srd\_2024\_ammunition\_%' or id like 'srd\_a5e\_ammunition\_%'
        or id in ('srd_vom_angry_hornet', 'srd_vom_enraging_ammunition', 'srd_vom_ensnaring_ammunition', 'srd_vom_signaling_ammunition'));

update public.library_items
   set tags = array['arrow']
 where item_type = 'ammunition' and coalesce(cardinality(tags), 0) = 0
   and id in ('srd_srd_arrow_of_slaying', 'srd_toh_phase_arrow', 'srd_vom_arrow_of_grabbing', 'srd_vom_arrow_of_unpleasant_herbs',
              'srd_vom_bullseye_arrow', 'srd_vom_crimson_starfall_arrow', 'srd_vom_deadfall_arrow', 'srd_vom_sand_arrow',
              'srd_vom_siege_arrow', 'srd_vom_web_arrows');

-- Sling stones are the sling's "bullet".
update public.library_items
   set tags = array['bullet']
 where item_type = 'ammunition' and coalesce(cardinality(tags), 0) = 0
   and id in ('srd_vom_flash_bullet', 'srd_vom_fog_stone', 'srd_vom_sling_stone_of_screeching');

-- Weapons whose text replaces their base's damage type ("deals Radiant damage instead of Slashing damage").
update public.library_items
   set damage_rolls = jsonb_set(damage_rolls::jsonb, '{0,type}', to_jsonb(lower((regexp_match(description, '(?:which|the weapon) deals? (\w+) damage instead of'))[1])))
 where item_type = 'weapon'
   and id in ('srd_srd_sun_blade', 'srd_srd_2024_sun_blade', 'srd_vom_thirsting_scalpel', 'srd_vom_umbral_chopper', 'srd_vom_scourge_of_devotion', 'srd_a5e_mindblade')
   and jsonb_typeof(damage_rolls::jsonb) = 'array' and jsonb_array_length(damage_rolls::jsonb) > 0
   and description ~ '(?:which|the weapon) deals? \w+ damage instead of';

-- An invention's own weapon magic reaches the item it becomes, as its passive effects do.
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

  insert into crafting_recipe_outputs (recipe_id, item_id, library_item_id, quantity, position)
  values (v_recipe, v_output_item, v_output_library, greatest(coalesce((v_draft ->> 'quantity')::int, 1), 1), 0);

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

    insert into crafting_recipe_ingredients (recipe_id, item_id, library_item_id, quantity, position)
    values (v_recipe, v_ing_item, v_ing_library, greatest(coalesce((v_ing ->> 'quantity')::int, 1), 1), v_pos);
    v_pos := v_pos + 1;
  end loop;

  return v_recipe;
end;
$$;

-- A player reads an item's rules from the copy they carry.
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
    case when v.item_id is not null and not v.all_identified and v.own_identified is not true then '{}'::jsonb else i.mechanics end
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

-- A recovered thrown weapon is as identified as it was when it was thrown (`is_identified` on the drop).
create or replace function private.deliver_item_drop(p_campaign_id uuid, p_user_id uuid, p_meta jsonb, p_party_member_id uuid, p_qty integer) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_item_id uuid := nullif(p_meta->>'item_id', '')::uuid;
  v_library_item_id text := nullif(p_meta->>'library_item_id', '');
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
      (campaign_id, user_id, item_id, library_item_id, name, quantity, carried_by, location,
       is_container, is_identified, quality)
    values (
      p_campaign_id, p_user_id, v_item_id, v_library_item_id,
      p_meta->>'item_name', p_qty, p_party_member_id, 'backpack',
      v_container, v_identified, v_quality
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
      coalesce((v_meta->>'is_identified')::boolean, (v_meta->>'item_rarity') = 'mundane', false),
      -- The dropped row's quality travels with it (#1102); none, or an unknown word, is standard.
      case when v_meta->>'quality' in ('ruined', 'poor', 'standard', 'fine', 'masterwork')
           then v_meta->>'quality' else 'standard' end
    );
  end if;

  return v_meta;
end;
$$;
