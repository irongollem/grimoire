-- #1456 stories 5, 6 and 10: the recipe of a generated map (a town or a land), on the place it describes.
--
-- One Fact, One Place:
--   1. Where does this fact live today? Nowhere: no table holds a map's seed, sliders, strokes, pins, locks, hand or paint.
--   2. Why can no existing table hold it? It can: this is a column on the row it describes. Same audience as the other
--      DM-only columns (players read locations only through get_player_visible_locations, which returns null for it),
--      one per place, same lifetime.
--   3. What does it replace? Nothing.
--
-- Nothing derived from the recipe is stored. map_url, map_scale and the positions in map_pins are the snapshot a Keep
-- published from it. There is no version: a saved map is redrawn when the generator's maths change.

alter table public.locations
  add column map_recipe jsonb,
  -- coalesce: an absent key compares to NULL, and a check passes on NULL.
  add constraint locations_map_recipe_shape check (
    map_recipe is null or coalesce(
      jsonb_typeof(map_recipe) = 'object'
      and octet_length(map_recipe::text) <= 1048576
      and case map_recipe ->> 'maker'
        -- A window on an ancestor's map (decision 7): where it looks, in the ancestor's metres, and nothing else.
        when 'window' then
          jsonb_typeof(map_recipe -> 'window' -> 'cx') = 'number'
          and jsonb_typeof(map_recipe -> 'window' -> 'cy') = 'number'
          and jsonb_typeof(map_recipe -> 'window' -> 'width') = 'number'
          and map_recipe -> 'window' -> 'width' > '0'::jsonb
        else
          -- A town map or a land map (#1456 decision 11); the maker names the key that holds its own recipe.
          map_recipe ->> 'maker' in ('town', 'land')
          and jsonb_typeof(map_recipe -> (map_recipe ->> 'maker')) = 'object'
          and jsonb_typeof(map_recipe -> 'hand') = 'string'
          and jsonb_typeof(map_recipe -> 'paint') = 'string'
      end,
      false));

comment on column public.locations.map_recipe is
  'The generated map''s recipe (#1456 decision 9): { maker, hand, paint, town | land }, maker naming the key that holds it, or { maker: "window", window: { cx, cy, width } } for a window on the nearest ancestor''s map (decision 7). The only record of the map; nothing derived from it is stored. DM-only: get_player_visible_locations returns null.';

-- A window's coordinates are its ancestor's, so they mean nothing once the place hangs somewhere else (a deleted
-- parent counts: its foreign key sets parent_id null). A place gaining its first parent keeps what it came with, so
-- a restore that links parents afterwards loses nothing.
create function public.drop_moved_map_window() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.map_recipe := null;
  return new;
end;
$$;

revoke execute on function public.drop_moved_map_window() from public, anon, authenticated;

create trigger locations_drop_moved_map_window
  before update on public.locations
  for each row
  when (old.parent_id is not null and new.parent_id is distinct from old.parent_id and new.map_recipe ->> 'maker' = 'window')
  execute procedure public.drop_moved_map_window();

-- The function returns SETOF locations from a positional list, so a new column must be added to it.
create or replace function public.get_player_visible_locations(p_campaign_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS SETOF public.locations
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
    v_play_campaign := coalesce(p_campaign_id, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;
  return query
  select
    l.id,
    l.user_id,
    l.campaign_id,
    l.parent_id,
    l.name,
    l.location_type,
    case when l.is_description_shared then private.withhold_secret_blocks(l.description) else null::text end,
    null::text,                                                               -- notes (DM-only)
    l.tags,
    l.image_url,
    l.created_at,
    l.updated_at,
    case when l.is_map_shared then l.map_url else null::text end,
    coalesce((
      select jsonb_agg(pin)
      from jsonb_array_elements(coalesce(l.map_pins, '[]'::jsonb)) pin
      where coalesce((pin->>'visible_to_players')::boolean, false)
    ), '[]'::jsonb),
    l.is_map_shared,
    l.player_summary,
    l.is_description_shared,
    l.is_npcs_shared,
    l.is_inventory_shared,
    l.npc_owner_id,
    l.related_location_ids,
    l.source_map_id,
    l.grid_calibration,
    l.is_battle_map,
    l.era_start,
    l.era_end,
    null::text,                                                               -- audio_theme (DM-only)
    l.ai_provenance,
    l.setting_source,
    l.sort_order,
    null::integer,                                                            -- map_published_rev (DM tooling)
    case when l.is_map_shared then l.map_layer_url else null::text end,
    case when l.is_map_shared then l.map_layer_calibration else null::jsonb end,
    case when l.is_map_shared then l.plan_size else null::jsonb end,
    null::text,                                                               -- demo_source (#912): a quota marker, nothing for players
    l.is_level,                                                               -- which nested sites are floors: structure, like parent_id
    case when l.is_map_shared then l.map_scale else null::jsonb end,          -- map_scale (#932): travels with the map
    case when l.is_map_shared then l.map_live else null::jsonb end,           -- map_live (#1073): the live layer's snapshot, likewise
    case when l.is_map_shared then l.map_layer_stand_url else null::text end,      -- map_layer_stand_url (#1073): the Drawing's standing layer
    case when l.is_map_shared then l.map_layer_stand_live_url else null::text end, -- map_layer_stand_live_url (#1073): the same, less what sways
    l.climate,                                                                -- climate (#1086): the weather a player sees comes from it
    l.terrain,                                                                -- terrain (#1086): which weather hazards apply there
    null::jsonb,                                                              -- map_motion (#1125): a moving map plays only on the DM's own device
    l.book_nook_id,                                                            -- book_nook_id (#1142): the picture a visible place shows
    l.audience,                                           -- audience (#1292 6b): nobody, the party or members; a later joiner is in 'party' without a write
    '{}'::uuid[],                                         -- audience_members: the other characters' ids are not the reader's to see
    null::text,                                           -- name_culture_id (#1449): a DM setting for naming people
    null::jsonb                                           -- map_recipe (#1456): the DM's pins, locks and names of places; a player gets the published picture only
  from locations l
  where l.campaign_id is not null
    and (p_campaign_id is null or l.campaign_id = p_campaign_id)
    and (p_location_id is null or l.id = p_location_id)
    and (v_play_campaign is null or l.campaign_id = v_play_campaign)
    and exists (
      select 1 from campaign_members cm
      where cm.user_id = (select auth.uid())
        and cm.campaign_id = l.campaign_id
    )
    and (
      private.in_audience(l.audience, l.audience_members, coalesce(v_play_as, private.reader_of(l.campaign_id)))
      -- A battle map the audience does not list is readable by id only while a fight (or the party exploring it on the
      -- Table screen) is on that place, never on the map flag alone.
      or (p_location_id is not null and l.is_map_shared = true and private.place_is_live(l.id))
    );
end;
$$;
