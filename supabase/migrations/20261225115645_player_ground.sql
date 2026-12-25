-- #1482: ground a DM marks Impassable (movement_cost 3) stops a player's way on foot, where get_player_slow_ground told
-- it as slow. That function answers with one list, so it is replaced, not kept beside this one.
--
-- No table and no column: the cost stays on the DM's zones, what the party knows stays in map_memory.seen. The
-- admission, the squares and the fog are those of 20261225105238; only the answer has a second list.

drop function public.get_player_slow_ground(uuid, uuid);

create function public.get_player_ground(p_map_location_id uuid, p_play_as_member_id uuid default null)
  returns table (difficult text, impassable text)
  language plpgsql
  stable
  security definer
  set search_path to ''
  as $$
declare
  v_reader uuid;
begin
  -- Resolved once, for the campaign of the place asked about: reader_of refuses a non-DM that names a character.
  v_reader := private.reader_of(
    (select l.campaign_id from public.locations l where l.id = p_map_location_id),
    p_play_as_member_id);
  return query
    with place as (
      -- The admission get_player_visible_locations gives a map read by id: a member of the campaign, a shared map, and
      -- a place revealed to the reader or with a fight on it now.
      select l.id, l.campaign_id,
             -- The map on screen is the Drawing, else the Picture (buildMapStack), and its calibration says which map
             -- square its first square is: zones are in map squares, the party's memory in the picture's.
             case when l.map_layer_url is not null then l.map_layer_calibration else l.grid_calibration end as calibration
        from public.locations l
       where l.id = p_map_location_id
         and l.is_map_shared
         and exists (
           select 1 from public.campaign_members cm
            where cm.user_id = (select auth.uid())
              and cm.campaign_id = l.campaign_id
         )
         and (private.in_audience(l.audience, l.audience_members, v_reader) or private.place_is_live(l.id))
    ),
    origin as (
      select p.id, p.campaign_id,
             case when jsonb_typeof(p.calibration -> 'origin_cell_x') = 'number' then (p.calibration ->> 'origin_cell_x')::numeric else 0 end as x,
             case when jsonb_typeof(p.calibration -> 'origin_cell_y') = 'number' then (p.calibration ->> 'origin_cell_y')::numeric else 0 end as y
        from place p
    ),
    seen as (
      select s.cell
        from place p
        join public.map_memory m on m.campaign_id = p.campaign_id and m.location_id = p.id
       cross join lateral string_to_table(nullif(m.seen, ''), ';') as s(cell)
    ),
    ground as (
      -- Terrain zones only: the cost is written on those, and a trap's or a trigger's square is the DM's secret. Whether
      -- the zone's outline is shown to players is not asked: that is off unless the DM turns it on, and mud the party
      -- looks at is mud. A DM hides a pit of quicksand as a hazard.
      select distinct
             case when c.cell ~ '^-?[0-9]+,-?[0-9]+$' then
               trim_scale(split_part(c.cell, ',', 1)::numeric - o.x)::text || ',' || trim_scale(split_part(c.cell, ',', 2)::numeric - o.y)::text
             end as cell,
             (r.zone_payload ->> 'movement_cost')::numeric >= 3 as closed
        from origin o
        join public.location_map_regions r on r.site_location_id = o.id
       cross join lateral jsonb_array_elements_text(r.cells) as c(cell)
       where r.region_role = 'zone'
         and r.zone_kind = 'terrain'
         and case when jsonb_typeof(r.zone_payload -> 'movement_cost') = 'number' then (r.zone_payload ->> 'movement_cost')::numeric > 1 else false end
    )
    -- A square in a zone of each kind is told as both; nobody walks there either way.
    select coalesce(string_agg(g.cell, ';' order by g.cell) filter (where not g.closed), ''),
           coalesce(string_agg(g.cell, ';' order by g.cell) filter (where g.closed), '')
      from ground g
      join seen on seen.cell = g.cell;
end;
$$;

comment on function public.get_player_ground(uuid, uuid) is
  'The difficult (#1480) and impassable (#1482) squares of one map that the party has seen, each as "x,y;x,y" in the map picture''s grid cells, the form of map_memory.seen. Always one row; both empty for anyone the map is not shown to, and never a word about ground still under fog.';

revoke execute on function public.get_player_ground(uuid, uuid) from public, anon;
grant execute on function public.get_player_ground(uuid, uuid) to authenticated, service_role;
