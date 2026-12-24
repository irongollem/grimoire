-- #1468: a way out of a room can lead out into the place the room lies in.
--
-- One fact, one place:
--   * Where does it live today? Nowhere. A way with no far end means "leads nowhere yet", whether the DM means the
--     street or an unmapped passage.
--   * Why no existing column? `to_location_id` = the parent would copy `locations.parent_id`, go stale on every move,
--     collide on (from, to, label) for a front and a back door, and be rewritten from geometry by
--     `reconcileSiteDoorEndpoints`. A flag with a null far end always means the room's current parent.
--   * What does it replace? Nothing.
--
-- Existing rows stay false: they cannot be told from doors that truly lead nowhere.

alter table public.location_doors add column leads_out boolean not null default false;

alter table public.location_doors
  add constraint location_doors_leads_out_has_no_far_end check (not leads_out or to_location_id is null);

comment on column public.location_doors.leads_out is
  'The way leads out into the place its from-space sits in (that space''s parent_id). Only with no far end.';
comment on column public.location_doors.to_location_id is
  'The space on the far side. Null with leads_out false means the door leads to untraced space (drawn on an edge with a region on one side only) and resolves itself when the other side is traced; with leads_out true it leads out into the place.';

create or replace function public.update_location_doors(p_updates jsonb) returns void
    language sql
    set search_path to ''
    as $$
  select private.update_rows_by_id('location_doors', p_updates, array[
    'from_location_id', 'to_location_id', 'label', 'is_one_way', 'starts_locked', 'lock_note',
    'is_secret', 'sort_order', 'door_kind', 'edge_key', 'segment', 'derived_from', 'dungeon_feature_id',
    'library_dungeon_feature_id', 'leads_out']);
$$;

create or replace function public.make_place_map(p_location_id uuid, p_request_id uuid, p_map_url text, p_calibration jsonb, p_map_live jsonb, p_drawing jsonb, p_rooms jsonb, p_doors jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_place public.locations;
  v_map_id uuid;
  v_map_rev integer;
  v_room jsonb;
  v_door jsonb;
  v_room_id uuid;
  v_rooms jsonb := '{}'::jsonb;
  v_holds_rooms boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_request_id is null or p_drawing is null or nullif(p_drawing ->> 'name', '') is null
     or nullif(p_map_url, '') is null or p_calibration is null or p_map_live is null
     or jsonb_typeof(coalesce(p_rooms, 'null'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_doors, 'null'::jsonb)) <> 'array' then
    raise exception 'A map needs a request key, a named drawing, a picture, a calibration, a snapshot, rooms and doors'
      using errcode = '22023';
  end if;

  -- Locked, so a second call for the same place waits here and then sees the map the first one made (#1271 review).
  select * into v_place from public.locations where id = p_location_id for update;
  if v_place.id is null then
    raise exception 'Place not found' using errcode = 'P0002';
  end if;

  -- A retry of the same request: the map was made, so the place is returned as it stands.
  select m.id into v_map_id
    from public.dungeon_maps m
   where m.user_id = v_uid and m.metadata ->> 'table_map_request' = p_request_id::text
   limit 1;
  if v_map_id is not null then
    return to_jsonb(v_place);
  end if;

  -- Every map the app reads as one (`hasAnyMapLayer`: a picture, a published drawing, a blank grid), on the place itself
  -- or on the site whose map traces the place as a room (`siteOf`, #1419). A place under a mapped place that is not
  -- one of its traced rooms is not on that map, and gets one of its own.
  if v_place.source_map_id is not null
     or v_place.map_url is not null or v_place.map_layer_url is not null or v_place.plan_size is not null
     or exists (
       select 1
         from public.location_map_regions r
         join public.locations s on s.id = r.site_location_id
        where r.space_location_id = p_location_id
          and (s.map_url is not null or s.map_layer_url is not null or s.plan_size is not null or s.source_map_id is not null)
     ) then
    raise exception 'This place already has a map' using errcode = '23505';
  end if;

  insert into public.dungeon_maps (user_id, name, description, layers, metadata, darkness, campaign_id)
  values (
    v_uid,
    p_drawing ->> 'name',
    p_drawing ->> 'description',
    coalesce(p_drawing -> 'layers', '{}'::jsonb),
    coalesce(p_drawing -> 'metadata', '{}'::jsonb) || jsonb_build_object('table_map_request', p_request_id),
    coalesce(p_drawing ->> 'darkness', 'daylight'),
    v_place.campaign_id
  )
  returning id, rev into v_map_id, v_map_rev;

  update public.locations
     set map_url = p_map_url,
         grid_calibration = p_calibration,
         map_live = p_map_live,
         source_map_id = v_map_id,
         -- The snapshot is exactly what the drawing holds, so the place is not behind it.
         map_published_rev = v_map_rev
   where id = p_location_id
  returning * into v_place;
  -- A place the caller may not update undoes the drawing with it.
  if v_place.id is null then
    raise exception 'Place not yours to change' using errcode = '42501';
  end if;

  v_holds_rooms := private.location_can_hold_rooms(v_place.location_type);
  if v_holds_rooms then
    -- One block, so a plan limit met halfway through the rooms undoes all of them and keeps the map (rule 3).
    begin
    for v_room in select * from jsonb_array_elements(p_rooms) loop
      select l.id into v_room_id
        from public.locations l
       where l.parent_id = p_location_id and l.location_type = 'room'
         and lower(l.name) = lower(v_room ->> 'name')
         -- A room already given to another part of this plan is not given twice.
         and not exists (select 1 from jsonb_each_text(v_rooms) taken where taken.value = l.id::text)
       order by l.created_at
       limit 1;
      if v_room_id is null then
        insert into public.locations (user_id, campaign_id, parent_id, name, location_type, description)
        values (v_uid, v_place.campaign_id, p_location_id, v_room ->> 'name', 'room', nullif(v_room ->> 'about', ''))
        returning id into v_room_id;
      end if;
      -- A room the DM named may hold a region from a map the place no longer has: the new map's region replaces it
      -- (a room holds one region; #1271 review).
      insert into public.location_map_regions (user_id, site_location_id, space_location_id, cells, region_role, derived_from, cell_signature)
      values (v_uid, p_location_id, v_room_id, v_room -> 'cells', 'space', 'floodfill', v_room ->> 'signature')
      on conflict (space_location_id) where space_location_id is not null do update
        set site_location_id = excluded.site_location_id, cells = excluded.cells, region_role = excluded.region_role,
            derived_from = excluded.derived_from, cell_signature = excluded.cell_signature;
      v_rooms := v_rooms || jsonb_build_object(v_room ->> 'key', v_room_id);
    end loop;

    for v_door in select * from jsonb_array_elements(p_doors) loop
      insert into public.location_doors (user_id, from_location_id, to_location_id, leads_out, door_kind, edge_key, derived_from)
      values (
        v_uid,
        (v_rooms ->> (v_door ->> 'from'))::uuid,
        case when v_door ->> 'to' is null then null else (v_rooms ->> (v_door ->> 'to'))::uuid end,
        -- The plan's only null far end is its "outside" door (`mapPlan.ts`).
        v_door ->> 'to' is null,
        'door',
        v_door ->> 'edgeKey',
        'publish'
      );
    end loop;
    exception when raise_exception then
      if sqlerrm <> 'quota_exceeded' then
        raise;
      end if;
    end;
  end if;

  return to_jsonb(v_place);
end;
$$;

-- Taking a far end away connects nothing, so it is not checked: the from-space may since have been retyped to
-- something that starts no way, and that must not stop the other end from moving.
create or replace function public.guard_location_door_endpoints() returns trigger
    language plpgsql
    set search_path to 'public', 'private'
    as $$
declare
  v_from_parent uuid;
  v_to_parent   uuid;
  v_from_type   public.location_type_enum;
  v_to_type     public.location_type_enum;
begin
  if tg_op = 'UPDATE' and old.to_location_id is not null and new.to_location_id is null
     and new.from_location_id = old.from_location_id
     and new.dungeon_feature_id is not distinct from old.dungeon_feature_id
     and new.leads_out = old.leads_out then
    return new;
  end if;

  select parent_id, location_type into v_from_parent, v_from_type
    from public.locations where id = new.from_location_id;

  if not (private.location_is_interior(v_from_type) or private.location_can_hold_rooms(v_from_type)) then
    raise exception 'A way out starts in a space: a room, a grounds, or a nested site with a floor plan'
      using errcode = '23514';
  end if;

  if v_from_parent is null then
    raise exception 'A way out starts in a space that sits inside a place'
      using errcode = '23514';
  end if;

  if new.to_location_id is not null then
    select parent_id, location_type into v_to_parent, v_to_type
      from public.locations where id = new.to_location_id;

    if not (private.location_is_interior(v_to_type) or private.location_can_hold_rooms(v_to_type)) then
      raise exception 'A way out connects two spaces: rooms, grounds, or nested sites with a floor plan'
        using errcode = '23514';
    end if;

    if v_from_parent is distinct from v_to_parent then
      raise exception 'A way out connects two spaces inside the same place'
        using errcode = '23514';
    end if;
  end if;

  -- The governing feature, when cited, must be the author's own. The RLS
  -- insert policy checks only the originating location, and a feature id
  -- is otherwise a free uuid.
  if new.dungeon_feature_id is not null and not exists (
    select 1 from public.dungeon_features f
     where f.id = new.dungeon_feature_id
       and private.can_use_in_campaign(f.user_id, f.campaign_id, private.location_campaign_id(new.from_location_id))
  ) then
    raise exception 'A way out may only cite a dungeon feature this campaign can use'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- A space that moves is no longer beside its old neighbours, and nothing else re-checks a way when a parent changes.
--   * A way whose two ends no longer share a place keeps its lock, secrecy and label and becomes "leads nowhere yet".
--     Ends that moved together in one statement (a campaign handover) keep each other: the trigger sees the
--     finished statement. A way that leads out needs no write, since it follows the space.
--   * A space moved to the top level can start no way at all.
--   * A door's facts (found, unlocked) are logged against the site the door belongs to, so they move with it.
--     Left behind, one door has a state per site it has been in.
-- Definer: whoever may move a place may not be allowed to delete a way somebody else wrote, or to update the log at
-- all. The move itself is already authorised, and only the moved space's own ways and their facts are touched.
create function public.unhook_ways_on_reparent() returns trigger
    language plpgsql
    security definer
    set search_path to ''
    as $$
begin
  if new.parent_id is null then
    delete from public.location_doors where from_location_id = new.id;
  end if;
  update public.location_doors d set to_location_id = null
   where (d.from_location_id = new.id or d.to_location_id = new.id)
     and d.to_location_id is not null
     and not exists (
       select 1 from public.locations f
         join public.locations t on t.parent_id = f.parent_id
        where f.id = d.from_location_id and t.id = d.to_location_id);
  update public.location_state_events e set location_id = new.parent_id
    from public.location_doors d
   where d.id = e.door_id and d.from_location_id = new.id
     and new.parent_id is not null and e.location_id <> new.parent_id;
  return new;
end;
$$;

revoke execute on function public.unhook_ways_on_reparent() from public, anon, authenticated;

create trigger locations_unhook_ways
  after update of parent_id on public.locations
  for each row when (old.parent_id is distinct from new.parent_id)
  execute function public.unhook_ways_on_reparent();

-- Rooms that moved before this left their doors' facts under the old site.
update public.location_state_events e set location_id = f.parent_id
  from public.location_doors d
  join public.locations f on f.id = d.from_location_id
 where d.id = e.door_id and f.parent_id is not null and e.location_id <> f.parent_id;
