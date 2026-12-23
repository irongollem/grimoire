-- Players see a shared window's map (#1456, story 13).
--
-- A window (locations.map_recipe = { maker: "window", window }) has no picture: a DM's device draws it from the
-- ancestor's recipe, which players never get. A DM's device now also draws a players' picture of a shared window,
-- uploads it, and writes it into the window's own recipe as
--   shared: { url, host, window, name, sentence, scale, printed }
-- where host is the file name of the ancestor's map_url it was drawn from and window the frame it was drawn for.
--
-- One fact, one place:
-- 1. Where does this fact live today? Nowhere: no picture of a window is stored.
-- 2. Why no existing table or column? One holds it: a key of map_recipe on the row it describes, with the recipe's
--    audience (the DM) and lifetime (cleared with it). map_url cannot: a map_url on a window means a map of its own,
--    which replaces the window. So no table and no column.
-- 3. What does it replace? Nothing. `shared` is a snapshot: what the picture was drawn from, compared on every read.
--
-- The player reads hand `shared` out as the window's map_url, map_scale and map_pins only while it is still a picture
-- of this window on the ancestor's map as now kept, so a changed, moved or withdrawn map is gone at that commit,
-- with no DM device open. The pins are the ancestor's inside the frame, worked out at read time. The recipe, the
-- ancestor's picture and its id never go out. The file is released by the row's own release trigger.

-- A number of a recipe or a pin as the arithmetic below may take it: null for anything else, and for a number so
-- large or so near zero that casting or working with it would raise. A DM's app never writes one; a row written by
-- hand must not be able to break every player's read of the campaign.
create function private.bounded_number(p jsonb) returns float8
    language sql immutable set search_path = ''
    as $$
  select case when jsonb_typeof(p) = 'number' then
    case when abs((p #>> '{}')::numeric) <= 1e9 and ((p #>> '{}')::numeric = 0 or abs((p #>> '{}')::numeric) >= 1e-9)
      then (p #>> '{}')::float8 end
  end
$$;

-- The published picture of a window, or null when it is no longer one of this window on this map. Null for a window
-- or a sheet view that is not three bounded numbers with a positive width. Only ever used affirmatively, so a
-- missing key answers null and nothing is shown.
create function private.shared_window(p_recipe jsonb, p_host_url text, p_host_recipe jsonb) returns jsonb
    language sql immutable set search_path = ''
    as $$
  select case
    when p_recipe ->> 'maker' = 'window'
      and p_host_recipe ->> 'maker' in ('town', 'land')
      and jsonb_typeof(p_recipe -> 'shared' -> 'url') = 'string'
      and jsonb_typeof(p_recipe -> 'shared' -> 'host') = 'string'
      and p_recipe -> 'shared' ->> 'host' = nullif(substring(p_host_url from '[^/]*$'), '')
      and p_recipe -> 'shared' -> 'window' = p_recipe -> 'window'
      and private.bounded_number(p_recipe -> 'window' -> 'cx') is not null
      and private.bounded_number(p_recipe -> 'window' -> 'cy') is not null
      and private.bounded_number(p_recipe -> 'window' -> 'width') > 0
      and private.bounded_number(p_host_recipe -> 'keptView' -> 'cx') is not null
      and private.bounded_number(p_host_recipe -> 'keptView' -> 'cy') is not null
      and private.bounded_number(p_host_recipe -> 'keptView' -> 'width') > 0
    then p_recipe -> 'shared'
  end
$$;

-- The ancestor's pins that players may see inside a window, as fractions of the window, its own pin left off. The
-- same arithmetic as windowPins (src/mapwright/public/window.ts), on a sheet SHEET_HEIGHT / SHEET_WIDTH = 1131 / 1600.
-- p_sheet is the view the ancestor's picture was kept with, p_window the frame; shared_window has checked both, so
-- their numbers are bounded and the widths positive. A pin that is not what the app writes is skipped, never raised.
create function private.window_pins(p_pins jsonb, p_sheet jsonb, p_window jsonb, p_self uuid) returns jsonb
    language sql immutable set search_path = ''
    as $$
  -- Materialized: inlined, private.bounded_number would run again for every use of its column, on every pin.
  with frame as materialized (
    select private.bounded_number(p_sheet -> 'cx') as sx, private.bounded_number(p_sheet -> 'cy') as sy,
           private.bounded_number(p_sheet -> 'width') as sw, private.bounded_number(p_window -> 'cx') as wx,
           private.bounded_number(p_window -> 'cy') as wy, private.bounded_number(p_window -> 'width') as ww,
           1131.0::float8 / 1600.0::float8 as tall
  ),
  -- Only the pins players may see are worked out.
  shared as materialized (
    select pins.pin, pins.ordinal
    from jsonb_array_elements(case when jsonb_typeof(p_pins) = 'array' then p_pins else '[]'::jsonb end)
         with ordinality as pins(pin, ordinal)
    where pins.pin -> 'visible_to_players' = 'true'::jsonb
      and pins.pin ->> 'child_location_id' is distinct from p_self::text
  ),
  numbers as materialized (
    select s.pin, s.ordinal, private.bounded_number(s.pin -> 'x') as x, private.bounded_number(s.pin -> 'y') as y
    from shared s
  ),
  moved as (
    select p.pin, p.ordinal,
           0.5 + (f.sx + (p.x - 0.5) * f.sw - f.wx) / f.ww as x,
           0.5 + (f.sy + (p.y - 0.5) * f.sw * f.tall - f.wy) / (f.ww * f.tall) as y
    from frame f, numbers p
  )
  select coalesce(jsonb_agg(m.pin || jsonb_build_object('x', m.x, 'y', m.y) order by m.ordinal), '[]'::jsonb)
  from moved m
  where m.x between 0 and 1 and m.y between 0 and 1
$$;

revoke execute on function private.bounded_number(jsonb) from public, anon, authenticated;
revoke execute on function private.shared_window(jsonb, text, jsonb) from public, anon, authenticated;
revoke execute on function private.window_pins(jsonb, jsonb, jsonb, uuid) from public, anon, authenticated;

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
  with recursive
  -- The campaigns asked about that the caller sits in, each with who is reading.
  mine as materialized (
    select cm.campaign_id, coalesce(v_play_as, private.reader_of(cm.campaign_id)) as member
    from campaign_members cm
    where cm.user_id = (select auth.uid())
      and (p_campaign_id is null or cm.campaign_id = p_campaign_id)
      and (v_play_campaign is null or cm.campaign_id = v_play_campaign)
      -- A read by id walks that place's campaign only.
      and (p_location_id is null or cm.campaign_id = (select p.campaign_id from locations p where p.id = p_location_id))
  ),
  places as materialized (
    select p.id, p.parent_id, private.in_audience(p.audience, p.audience_members, m.member) as shown,
           coalesce(p.map_recipe ->> 'maker' in ('town', 'land'), false) as rolled
    from locations p
    join mine m on m.campaign_id = p.campaign_id
  ),
  -- Down from the roots once, carrying the nearest revealed place above, and the nearest place above with a rolled
  -- map, which a window looks at. A loop of parents has no root, so it is never walked into.
  tree as (
    select p.id, p.shown, p.rolled, null::uuid as above, null::uuid as host
    from places p
    where p.parent_id is null or not exists (select 1 from places q where q.id = p.parent_id)
    union all
    select c.id, c.shown, c.rolled, case when t.shown then t.id else t.above end,
           case when t.rolled then t.id else t.host end
    from tree t
    join places c on c.parent_id = t.id
  ),
  shown as materialized (select p.id from places p where p.shown)
  select
    l.id,
    l.user_id,
    l.campaign_id,
    up.parent_id,
    l.name,
    l.location_type,
    case when l.is_description_shared then private.withhold_secret_blocks(l.description) else null::text end,
    null::text,                                                               -- notes (DM-only)
    l.tags,
    l.image_url,
    l.created_at,
    l.updated_at,
    case when l.is_map_shared then coalesce(l.map_url, w.sw ->> 'url') else null::text end,  -- a window's: #1456
    -- map_pins (#1460): only with a shared map, only those shown to players, and none for a place not revealed to
    -- this reader. No cast here can raise: one bad pin must not break the read for the campaign.
    case when l.is_map_shared then coalesce((
      select jsonb_agg(pin order by ordinal)
      from jsonb_array_elements(case
             -- A window's pins are its ancestor's inside the frame, and only with its published picture.
             when w.sw is not null then private.window_pins(h.map_pins, h.map_recipe -> 'keptView', l.map_recipe -> 'window', l.id)
             when l.map_recipe ->> 'maker' = 'window' and l.map_url is null then '[]'::jsonb
             when jsonb_typeof(l.map_pins) = 'array' then l.map_pins
             else '[]'::jsonb end)
           with ordinality as pins(pin, ordinal)
      where pin->'visible_to_players' = 'true'::jsonb
        and pin->>'child_location_id' in (select s.id::text from shown s)
    ), '[]'::jsonb) else '[]'::jsonb end,
    l.is_map_shared,
    l.player_summary,
    l.is_description_shared,
    l.is_npcs_shared,
    l.is_inventory_shared,
    l.npc_owner_id,
    array(                                                                    -- related places: revealed ones only
      select r.id
      from unnest(l.related_location_ids) with ordinality as r(id, ordinal)
      where r.id in (select s.id from shown s)
      order by r.ordinal
    ),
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
    l.is_level and up.parent_id is not distinct from l.parent_id,             -- a floor only of the parent it really has
    case when not l.is_map_shared then null::jsonb                            -- map_scale (#932): travels with the map
      when l.map_recipe ->> 'maker' = 'window' and l.map_url is null then w.sw -> 'scale' else l.map_scale end,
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
  join mine on mine.campaign_id = l.campaign_id
  left join tree on tree.id = l.id
  left join locations h on h.id = tree.host and l.map_recipe ->> 'maker' = 'window' and l.map_url is null
  -- offset 0: flattened, the function would run again for every use of w.sw.
  cross join lateral (select private.shared_window(l.map_recipe, h.map_url, h.map_recipe) as sw offset 0) w
  -- parent_id (#1460): the nearest revealed place above. The exception is a read by id while a fight is on the parent
  -- (a room's battle map is on its site), which needs the real one.
  cross join lateral (
    select case
      when p_location_id is not null and l.parent_id is not null and private.place_is_live(l.parent_id) then l.parent_id
      else tree.above
    end as parent_id
  ) up
  where (p_location_id is null or l.id = p_location_id)
    and (
      private.in_audience(l.audience, l.audience_members, mine.member)
      -- A battle map the audience does not list is readable by id only while a fight (or the party exploring it on the
      -- Table screen) is on that place, never on the map flag alone.
      or (p_location_id is not null and l.is_map_shared = true and private.place_is_live(l.id))
    );
end;
$function$
;

CREATE OR REPLACE FUNCTION private.open_book_snapshot(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_book public.open_books;
  v_campaign public.campaigns;
  v_places jsonb := '[]'::jsonb;
  v_folk jsonb := '[]'::jsonb;
  v_factions jsonb := '[]'::jsonb;
  v_pantheons jsonb := '[]'::jsonb;
  v_deities jsonb := '[]'::jsonb;
  v_lore jsonb := '[]'::jsonb;
  v_truths jsonb := '[]'::jsonb;
  v_sessions jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
  v_names jsonb := '{}'::jsonb;
  v_cited uuid[];
  v_entry_ids uuid[];
  v_ties jsonb := '[]'::jsonb;
  v_concealed uuid[];
begin
  select * into v_book from public.open_books where campaign_id = p_campaign_id;
  if not found then
    return null;
  end if;
  select * into v_campaign from public.campaigns where id = p_campaign_id;

  if 'atlas' = any (v_book.chapters) then
    -- As get_player_visible_locations: description and map only when shared, DM notes and audio never, and
    -- only the pins players may see.
    -- A place's parent is the nearest place above it that the book holds (#1460): one walk down from the roots.
    with recursive
    places as materialized (
      select p.id, p.parent_id, coalesce(p.map_recipe ->> 'maker' in ('town', 'land'), false) as rolled,
             private.open_book_takes(p_campaign_id, 'location', p.id, p.audience = 'party', v_book.include_shared) as held
        from public.locations p
       where p.campaign_id = p_campaign_id
    ),
    tree as (
      select p.id, p.held, p.rolled, null::uuid as above, null::uuid as host
        from places p
       where p.parent_id is null or not exists (select 1 from places q where q.id = p.parent_id)
      union all
      select c.id, c.held, c.rolled, case when t.held then t.id else t.above end,
             case when t.rolled then t.id else t.host end
        from tree t
        join places c on c.parent_id = t.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', l.id,
             'parent_id', tree.above,
             'name', l.name,
             'location_type', l.location_type,
             'player_summary', l.player_summary,
             'description', case when l.is_description_shared then private.withhold_secret_blocks(l.description) end,
             'image_url', l.image_url,
             'tags', to_jsonb(l.tags),
             'is_level', l.is_level and tree.above is not distinct from l.parent_id,
             'is_battle_map', l.is_battle_map,
             'npcs_shared', l.is_npcs_shared,
             'map', case when l.is_map_shared then jsonb_build_object(
                      'url', coalesce(l.map_url, w.sw ->> 'url'),
                      'layer_url', l.map_layer_url,
                      'layer_calibration', l.map_layer_calibration,
                      'plan_size', l.plan_size,
                      'scale', case when l.map_recipe ->> 'maker' = 'window' and l.map_url is null then w.sw -> 'scale' else l.map_scale end) end,
             -- Only with a shared map, and no pin for a place the book does not hold (#1460).
             'pins', case when l.is_map_shared then coalesce((
                      select jsonb_agg(pin)
                        from jsonb_array_elements(case
                               when w.sw is not null then private.window_pins(h.map_pins, h.map_recipe -> 'keptView', l.map_recipe -> 'window', l.id)
                               when l.map_recipe ->> 'maker' = 'window' and l.map_url is null then '[]'::jsonb
                               when jsonb_typeof(l.map_pins) = 'array' then l.map_pins
                               else '[]'::jsonb end) pin
                       where pin->'visible_to_players' = 'true'::jsonb
                         and exists (
                                select 1 from public.locations child
                                 where child.id::text = pin->>'child_location_id'
                                   and child.campaign_id = p_campaign_id
                                   and private.open_book_takes(p_campaign_id, 'location', child.id,
                                         child.audience = 'party', v_book.include_shared))),
                      '[]'::jsonb) else '[]'::jsonb end
           ) order by l.sort_order nulls last, l.name), '[]'::jsonb)
      into v_places
      from public.locations l
      left join tree on tree.id = l.id
      left join public.locations h on h.id = tree.host and l.map_recipe ->> 'maker' = 'window' and l.map_url is null
      -- offset 0: flattened, the function would run again for every use of w.sw.
      cross join lateral (select private.shared_window(l.map_recipe, h.map_url, h.map_recipe) as sw offset 0) w
     where l.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'location', l.id,
             l.audience = 'party', v_book.include_shared);
  end if;

  if 'folk' = any (v_book.chapters) then
    -- As get_player_visible_npcs: only the fields the DM shares, the cover while a disguise holds, the cover the
    -- party knew once it falls, and no prose (players are never shown an NPC's appearance, personality or
    -- backstory). A person whose name is not shared has no page to be on.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id,
             'name', case when s.concealed and s.disguise_name is not null then s.disguise_name else s.name end,
             'race', case when 'race' = any (s.player_visible_fields) then s.race end,
             'occupation', case when 'occupation' = any (s.player_visible_fields) then s.occupation end,
             'status', s.status,
             'relationship', s.relationship,
             'portrait_url', case
                when not ('portrait' = any (s.player_visible_fields)) then null
                when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_url
                else s.portrait_url end,
             'portrait_focal_point', case
                when not ('portrait' = any (s.player_visible_fields)) then null
                when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_focal_point
                else s.portrait_focal_point end,
             'cutout_url', case when 'portrait' = any (s.player_visible_fields) and not s.concealed then s.cutout_url end,
             -- Only a place the book holds (#1460); v_places is built above.
             'location_id', case when 'location' = any (s.player_visible_fields)
                  and v_places @> jsonb_build_array(jsonb_build_object('id', s.location_id)) then s.location_id end,
             'former_name', case when s.unmasked then s.disguise_name end,
             'former_portrait_url', case when s.unmasked and 'portrait' = any (s.player_visible_fields) then s.disguise_portrait_url end
           ) order by s.name), '[]'::jsonb)
      into v_folk
      from (
        select n.*,
          ((n.disguise_name is not null or n.disguise_portrait_url is not null) and not n.is_revealed) as concealed,
          (n.is_revealed and n.unmasked_at is not null
            and (n.disguise_name is not null or n.disguise_portrait_url is not null)) as unmasked
          from public.npcs n
         where n.campaign_id = p_campaign_id
           and 'name' = any (n.player_visible_fields)
      ) s
     where private.open_book_takes(p_campaign_id, 'npc', s.id,
             s.audience = 'party'
             -- or shared with the party through the place they live, as the projection's arm (b)
             or exists (
               select 1 from public.locations l
                where l.id = s.location_id
                  and l.is_npcs_shared
                  and l.audience = 'party'),
             v_book.include_shared);
  end if;

  if 'factions' = any (v_book.chapters) then
    -- As get_player_visible_factions: descent is the party's to know, the succession custom is not.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', f.id,
             'name', f.name,
             'faction_type', f.faction_type,
             'description', private.withhold_secret_blocks(f.description),
             'emblem_url', f.emblem_url,
             'alignment', f.alignment,
             'tags', to_jsonb(f.tags),
             'party_standing', f.party_standing,
             'descent', f.descent
           ) order by f.name), '[]'::jsonb)
      into v_factions
      from public.factions f
     where f.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'faction', f.id,
             f.audience = 'party', v_book.include_shared);
  end if;

  if 'pantheon' = any (v_book.chapters) then
    -- The book reads pantheons and deities through the same audience rule as every other chapter (DM notes on them
    -- live in entity_notes, which the book never reads) and strips the secret blocks.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id,
             'name', p.name,
             'description', private.withhold_secret_blocks(p.description),
             'emblem_url', p.emblem_url,
             'tags', to_jsonb(p.tags)
           ) order by p.name), '[]'::jsonb)
      into v_pantheons
      from public.pantheons p
     where p.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'pantheon', p.id,
             p.audience = 'party', v_book.include_shared);

    select coalesce(jsonb_agg(jsonb_build_object(
             'id', d.id,
             'pantheon_id', d.pantheon_id,
             'name', d.name,
             'titles', d.titles,
             'alternate_names', to_jsonb(d.alternate_names),
             'alignment', d.alignment,
             'symbol', d.symbol,
             'symbol_image_url', d.symbol_image_url,
             'portrait_url', d.portrait_url,
             'portrait_focal_point', d.portrait_focal_point,
             'domains', to_jsonb(d.domains),
             'portfolio', d.portfolio,
             'description', private.withhold_secret_blocks(d.description),
             'tags', to_jsonb(d.tags)
           ) order by d.name), '[]'::jsonb)
      into v_deities
      from public.deities d
     where d.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'deity', d.id,
             d.audience = 'party', v_book.include_shared);
  end if;

  if 'lore' = any (v_book.chapters) then
    -- The canon (#1226): lore the whole party can read, told as far as the whole party has been told it (the first
    -- passage with the entry, a later one once every member has heard it), and the truths known to all. Never a
    -- secret, a force, an open question or a truth known only to some.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id,
             'title', e.title,
             'lore_kind', e.lore_kind,
             'world_date', case when e.world_year is not null then jsonb_build_object(
                             'year', e.world_year, 'month', e.world_month, 'day', e.world_day) end,
             'image_url', e.image_url,
             'body', private.withhold_secret_blocks(e.body),
             'passages', (
               select coalesce(jsonb_agg(jsonb_build_object(
                        'id', p.id,
                        'title', p.title,
                        'body', private.withhold_secret_blocks(p.body)
                      ) order by p.sort_order, p.created_at), '[]'::jsonb)
                 from public.canon_lore_passages p
                where p.entry_id = e.id
                  and (p.id = (select f.id from public.canon_lore_passages f where f.entry_id = e.id
                                order by f.sort_order, f.created_at limit 1)
                       or p.audience = 'party')),
             'created_at', e.created_at
           ) order by e.world_year nulls last, e.world_month nulls last, e.world_day nulls last, e.sort_order, e.title),
           '[]'::jsonb)
      into v_lore
      from public.canon_entries e
     where e.campaign_id = p_campaign_id
       and e.part = 'lore'
       and private.open_book_takes(p_campaign_id, 'canon', e.id,
             e.audience = 'party', v_book.include_shared);

    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title) order by e.sort_order, e.created_at),
           '[]'::jsonb)
      into v_truths
      from public.canon_entries e
     where e.campaign_id = p_campaign_id
       and e.part = 'truth' and e.knowledge = 'all'
       and private.open_book_takes(p_campaign_id, 'canon', e.id, true, v_book.include_shared);
  end if;

  if 'chronicle' = any (v_book.chapters) then
    -- The Chronicle: a session's recap is its chronicle entry (#1437), with the session. Other notes written during a
    -- session are notes, not chapters.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', n.id,
             'title', n.title,
             'content', private.withhold_secret_blocks(n.content),
             'tags', to_jsonb(n.tags),
             'session', case when cs.id is not null then jsonb_build_object(
                          'number', cs.number, 'title', cs.title, 'played_on', cs.played_on) end,
             'date', case when n.session_start_year is not null then jsonb_build_object(
                       'year', n.session_start_year, 'month', n.session_start_month, 'day', n.session_start_day,
                       'end_year', n.session_end_year, 'end_month', n.session_end_month, 'end_day', n.session_end_day) end,
             'real_date', n.session_real_date,
             'created_at', n.created_at
           ) order by cs.number nulls last, n.session_real_date nulls last, n.created_at), '[]'::jsonb)
      into v_sessions
      from public.notes n
      join public.campaign_sessions cs on cs.recap_note_id = n.id and cs.campaign_id = n.campaign_id
     where n.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'note', n.id,
             n.audience = 'party', v_book.include_shared);

    -- The calendar players already read (calendar_events_select): shown events and every session. Never the
    -- DM's links to quests, encounters or places.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id,
             'title', e.title,
             'description', private.withhold_secret_blocks(e.description),
             'event_type', e.event_type,
             'year', e.year, 'month', e.month, 'day', e.day,
             'festival_day', e.festival_day,
             'is_multi_day', e.is_multi_day,
             'end_year', e.end_year, 'end_month', e.end_month, 'end_day', e.end_day,
             'color', e.color
           ) order by e.year nulls last, e.month nulls last, e.day nulls last), '[]'::jsonb)
      into v_events
      from public.calendar_events e
     where e.campaign_id = p_campaign_id
       and (e.player_visible or e.event_type = 'session');
  end if;

  -- Rich text mentions people and places by id only (entityMention stores no label), so the book carries a
  -- name for every id its own pages cite, when the whole table can already read that name: the party's
  -- characters, people under their cover, places and factions. Only cited ids: an entry the DM took out keeps
  -- its name out of the book unless released text names it. A mention of anything else stays unnamed.
  -- Cited means an entityMention in the released text, nothing else: a place's parent_id, a pin or a file name
  -- also hold ids, and reading those would name a place the DM took out (#1085 audit).
  select coalesce(array_agg(distinct c.id), '{}'::uuid[])
    into v_cited
    from (
      select jsonb_path_query(v_places, '$[*].description') #>> '{}' as doc
      union all select jsonb_path_query(v_factions, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_pantheons, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_deities, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_lore, '$[*].body') #>> '{}'
      union all select jsonb_path_query(v_lore, '$[*].passages[*].body') #>> '{}'
      union all select jsonb_path_query(v_sessions, '$[*].content') #>> '{}'
      union all select jsonb_path_query(v_events, '$[*].description') #>> '{}'
    ) t
    cross join lateral unnest(private.open_book_mentions(t.doc)) as c(id);

  select coalesce(jsonb_object_agg(x.id::text, x.name), '{}'::jsonb)
    into v_names
    from (
      select pm.id, pm.name from public.party_members pm where pm.campaign_id = p_campaign_id
      union all
      select n.id,
             case when (n.disguise_name is not null or n.disguise_portrait_url is not null) and not n.is_revealed
                       and n.disguise_name is not null
                  then n.disguise_name else n.name end
        from public.npcs n
       where n.campaign_id = p_campaign_id
         and 'name' = any (n.player_visible_fields)
         and (n.audience = 'party'
              or exists (
                select 1 from public.locations l
                 where l.id = n.location_id
                   and l.is_npcs_shared
                   and l.audience = 'party'))
      union all
      select l.id, l.name from public.locations l
       where l.campaign_id = p_campaign_id and l.audience = 'party'
      union all
      select f.id, f.name from public.factions f
       where f.campaign_id = p_campaign_id and f.audience = 'party'
    ) x
   where x.name is not null
     and x.id = any (v_cited);

  -- World Web (#1084): the ties between two entries that are both in the book, as cross-references. The book
  -- never runs ahead of the table: a link only once the whole party knows it, a record by the rule the player
  -- projection already applies (a membership once the whole party knows it, never a disguised NPC's; a home only where
  -- the NPC's location is shared).
  -- A tie to anything not in this release is left out, so a reader can follow every one to its page.
  select coalesce(array_agg(distinct x.id), '{}'::uuid[]) into v_entry_ids
    from (
      select (e->>'id')::uuid as id from jsonb_array_elements(v_places) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_folk) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_factions) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_deities) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_lore) e
    ) x;

  -- A disguised NPC is in the book under the cover; the true one's allegiances and family stay out until it falls.
  select coalesce(array_agg(n.id), '{}'::uuid[]) into v_concealed
    from public.npcs n
   where n.campaign_id = p_campaign_id and not n.is_revealed
     and (n.disguise_name is not null or n.disguise_portrait_url is not null);

  select coalesce(jsonb_agg(jsonb_build_object(
           'source', t.source, 'type', t.type,
           'from_kind', t.from_kind, 'from_id', t.from_id, 'to_kind', t.to_kind, 'to_id', t.to_id,
           'told', t.told)
           order by t.source, t.type, t.from_id, t.to_id), '[]'::jsonb)
    into v_ties
    from (
      select 'link' as source, l.type, l.from_kind, l.from_id, l.to_kind, l.to_id, nullif(l.told, '') as told
        from public.world_links l
       where l.campaign_id = p_campaign_id and l.audience = 'party'
      union all
      select 'membership', 'member_of', 'npc', m.npc_id, 'faction', m.faction_id, null
        from public.faction_npcs m join public.factions f on f.id = m.faction_id
       where f.campaign_id = p_campaign_id
         and m.audience = 'party'
         and m.npc_id <> all (v_concealed)
      union all
      select 'npc_home', 'lives_in', 'npc', n.id, 'location', n.location_id, null
        from public.npcs n
       where n.campaign_id = p_campaign_id and n.location_id is not null and 'location' = any (n.player_visible_fields)
      union all
      select 'seat', 'seat', 'faction', f.id, 'location', f.seat_location_id, null
        from public.factions f where f.campaign_id = p_campaign_id and f.seat_location_id is not null
      union all
      select 'kin', k.kind || '_of', 'npc', k.from_npc_id, 'npc', k.to_npc_id, null
        from public.kin_links k
       where k.campaign_id = p_campaign_id and k.from_npc_id is not null and k.to_npc_id is not null
         and k.from_npc_id <> all (v_concealed) and k.to_npc_id <> all (v_concealed)
    ) t
   where t.from_id = any (v_entry_ids) and t.to_id = any (v_entry_ids);

  return jsonb_build_object(
    'v', 2,
    'book', jsonb_build_object(
      'title', v_book.title,
      'subtitle', v_book.subtitle,
      'cover_art', v_book.cover_art,
      'cover_image_url', v_book.cover_image_url,
      'leather', v_book.leather,
      'chapters', to_jsonb(v_book.chapters),
      'campaign_name', v_campaign.name),
    'calendar', jsonb_build_object(
      'calendar_id', v_campaign.calendar_id,
      'custom_calendar', v_campaign.custom_calendar,
      'current', jsonb_build_object('year', v_campaign.current_year, 'month', v_campaign.current_month, 'day', v_campaign.current_day)),
    'places', v_places,
    'folk', v_folk,
    'factions', v_factions,
    'pantheons', v_pantheons,
    'deities', v_deities,
    'lore', v_lore,
    'truths', v_truths,
    'sessions', v_sessions,
    'events', v_events,
    'names', v_names,
    'ties', v_ties,
    'stats', jsonb_build_object(
      'places', jsonb_array_length(v_places),
      'folk', jsonb_array_length(v_folk),
      'factions', jsonb_array_length(v_factions),
      'pantheons', jsonb_array_length(v_pantheons),
      'deities', jsonb_array_length(v_deities),
      'lore', jsonb_array_length(v_lore),
      'truths', jsonb_array_length(v_truths),
      'sessions', jsonb_array_length(v_sessions),
      'events', jsonb_array_length(v_events))
  );
end;
$function$
;

comment on column public.locations.map_recipe is 'The generated map''s recipe (#1456 decision 9): { maker, hand, paint, town | land }, maker naming the key that holds it, or { maker: "window", window: { cx, cy, width } } for a window on the nearest ancestor''s map (decision 7). A shared window also carries shared: { url, host, window, name, sentence, scale, printed }, the picture drawn for players and what it was drawn from. DM-only: get_player_visible_locations returns null and hands out a current shared picture as map_url.';
