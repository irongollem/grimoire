-- #1305 wave 1: the player's projection of a DM's own items carries the two new item fields, `worn_slot`
-- (20261202090531) and `is_ration` (20261202090532). The function returns `setof public.items` from an explicit
-- column list, so a column added to `items` must be added here in table order, or every player read of a carried item
-- fails with "structure of query does not match function result type". Neither field is secret: where an item is
-- worn and whether it is a ration are visible on the item in hand. Body otherwise that of 20261201084744.

CREATE OR REPLACE FUNCTION public.get_player_visible_items(p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS SETOF public.items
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
    case when v.item_id is not null and not v.all_identified then null else i.bases end,
    i.worn_slot,
    i.is_ration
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
