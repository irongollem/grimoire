-- #1419 story 1: where the party stands is one fact in one place.
--
-- 1. Where does this fact live today? Twice: `agent_sessions.scene_location_id` (written by the narrator's `go_to` at
--    once) and `campaigns.current_location_id` (written when the turn was kept). Both could sit at the city while the
--    story was in a taproom, and each surface read whichever was nearer.
-- 2. Why can no existing table hold it? One already does: `campaigns.current_location_id` is where the whole app
--    reads the party's place (`src/lib/partyPosition.ts`). The AI table now writes it at once and reads only it.
-- 3. What does it replace? `agent_sessions.scene_location_id` is dropped here, with its index, foreign key and its
--    check in `agent_session_refs_in_campaign`. A sitting starts where the party is.
--
-- Also: `make_place_map` stops treating every place under a mapped place as mapped. Only the site whose map traces the
-- place as a room maps it (`location_map_regions.space_location_id`), the same rule the table's `siteOf` now keeps, so
-- a building in a city whose map is somewhere else entirely can be given a map of its own.

-- Carried over before the drop: until now a sitting's start place (`?place=`, the prologue's beat) went only into
-- `scene_location_id`, and the campaign's place moved only with a kept `go_to`. So a campaign whose newest sitting is
-- still open takes that sitting's place (a Familiar conversation, `ask`, has none and is not a sitting); an ended sitting is history, and the campaign's own place stands.
update public.campaigns c
   set current_location_id = s.scene_location_id
  from (
    select distinct on (campaign_id) campaign_id, scene_location_id, left_at
      from public.agent_sessions
     where kind = 'solo_table'
     order by campaign_id, updated_at desc
  ) s
 where s.campaign_id = c.id
   and s.left_at is null
   and s.scene_location_id is not null
   and c.current_location_id is distinct from s.scene_location_id;

drop trigger agent_sessions_refs_in_campaign on public.agent_sessions;
drop trigger zz_same_campaign_refs on public.agent_sessions;

alter table public.agent_sessions drop column scene_location_id;

create or replace function public.agent_session_refs_in_campaign() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
begin
  if new.campaign_session_id is not null and not exists (
    select 1 from public.campaign_sessions s where s.id = new.campaign_session_id and s.campaign_id = new.campaign_id
  ) then
    raise exception using
      errcode = '23514',
      message = 'agent_sessions.campaign_session_id must be a session of the conversation''s campaign';
  end if;
  if new.pressure_clock_id is not null and not exists (
    select 1 from public.quest_clocks c where c.id = new.pressure_clock_id and c.campaign_id = new.campaign_id
  ) then
    raise exception using
      errcode = '23514',
      message = 'agent_sessions.pressure_clock_id must be a clock of the conversation''s campaign';
  end if;
  if new.party_member_id is not null and not exists (
    select 1 from public.party_members p where p.id = new.party_member_id and p.campaign_id = new.campaign_id
  ) then
    raise exception using
      errcode = '23514',
      message = 'agent_sessions.party_member_id must be a character of the conversation''s campaign';
  end if;
  if new.fight_encounter_id is not null and not exists (
    select 1 from public.encounters e where e.id = new.fight_encounter_id and e.campaign_id = new.campaign_id
  ) then
    raise exception using
      errcode = '23514',
      message = 'agent_sessions.fight_encounter_id must be an encounter of the conversation''s campaign';
  end if;
  if new.pursuit_encounter_id is not null and not exists (
    select 1 from public.encounters e where e.id = new.pursuit_encounter_id and e.campaign_id = new.campaign_id
  ) then
    raise exception using
      errcode = '23514',
      message = 'agent_sessions.pursuit_encounter_id must be an encounter of the conversation''s campaign';
  end if;
  return new;
end;
$$;

create trigger agent_sessions_refs_in_campaign
  before insert or update of campaign_session_id, pressure_clock_id, party_member_id, fight_encounter_id,
    pursuit_encounter_id, campaign_id
  on public.agent_sessions
  for each row execute function public.agent_session_refs_in_campaign();

create trigger zz_same_campaign_refs
  before insert or update of campaign_session_id, pressure_clock_id, party_member_id, fight_encounter_id,
    pursuit_encounter_id, note_id, campaign_id
  on public.agent_sessions
  for each row execute function private.enforce_same_campaign_refs(
    'campaign_session_id', 'campaign_sessions', 'owned',
    'pressure_clock_id', 'quest_clocks', 'unowned',
    'party_member_id', 'party_members', 'owned',
    'fight_encounter_id', 'encounters', 'owned',
    'pursuit_encounter_id', 'encounters', 'owned',
    'note_id', 'notes', 'owned');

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
      insert into public.location_doors (user_id, from_location_id, to_location_id, door_kind, edge_key, derived_from)
      values (
        v_uid,
        (v_rooms ->> (v_door ->> 'from'))::uuid,
        case when v_door ->> 'to' is null then null else (v_rooms ->> (v_door ->> 'to'))::uuid end,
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
