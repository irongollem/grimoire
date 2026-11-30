-- #1292 PR 2c, decision 5: the battle map is readable while it is live.
--
-- `get_player_visible_locations(campaign, location, play_as)` answered a place that was not in the reader's audience whenever
-- its map was shared (`is_map_shared`), so a battle map stayed readable by anyone at the table, listed or not, for as
-- long as the flag was left on, and so did its Drawing, scale and live snapshot. The reason for the exception was the
-- live-encounter reads: a player's battle map has to open on a place the DM never listed for them. The exception now
-- says that: a place outside the reader's audience is returned only while it is live (`private.place_is_live`).
--
-- "Live" is the one signal the app keeps for it: a running encounter whose anchor is that place or anywhere inside it (an
-- interior space with no map of its own plays on its floor's or site's plan, so every ancestor of the anchor is a map read). `encounter_state.is_running`
-- is set by start_combat and cleared, with `ended_at`, by end_combat, and the Table screen follows exactly that fight
-- (`/locations/:id/table` switches to the fight while one is live). The Table screen in its exploring state has no
-- signal of its own on the server (`campaigns.explore_party` names the last site explored and is never cleared), so
-- it does not open a map to a player the audience omits: the party's own places are in their audience.
-- `place_is_live` is total (false for a place that does not exist or has no fight) and is only called from definers.
-- No table or column is created.

create function private.place_is_live(p_location_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(exists (
    select 1
      from public.locations l
      join public.encounter_state s on s.campaign_id = l.campaign_id and s.is_running and s.ended_at is null
      join public.encounters e on e.id = s.encounter_id
     where l.id = p_location_id
       and e.location_id is not null
       and l.id in (
         -- the fight's anchor and every ancestor of it: a room plays on its floor's plan, a floor on its site's, so a fight
         -- in a room of a floor makes the floor and the site live. The depth bound is only a guard against a parent cycle.
         with recursive chain(id, parent_id, depth) as (
           select a.id, a.parent_id, 0 from public.locations a where a.id = e.location_id
           union all
           select p.id, p.parent_id, c.depth + 1 from public.locations p join chain c on p.id = c.parent_id where c.depth < 16
         )
         select id from chain
       )
  ), false)
$$;

-- Only the player projection calls it, as the function owner; no client reaches it.
revoke execute on function private.place_is_live(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_player_visible_locations(p_campaign_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF locations
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$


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
    l.player_visible_to,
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
    l.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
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
      private.in_audience(false, l.player_visible_to, coalesce(v_play_as, private.reader_of(l.campaign_id)))
      -- A battle map the audience does not list is readable by id only while a fight is on that place (or inside it),
      -- never on the map flag alone.
      or (p_location_id is not null and l.is_map_shared = true and private.place_is_live(l.id))
    );
end;
$function$;
