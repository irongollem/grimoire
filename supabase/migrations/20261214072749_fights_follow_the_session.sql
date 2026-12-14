-- Sharing follows the session (#1437, the maintainer, 13 Dec 2026): players are in a fight only while a session runs.
--
-- One Fact, One Place: no new column or table. `encounter_state.is_running` still says which fight the table's screens
-- are on (a test run never sets it); whether a session is open is read from `campaign_sessions` where players look,
-- not copied onto the fight. So ending a session hides the fight and continuing one shows it again, with nothing to sync.

-- Only correct under a definer: campaign_sessions_select is DM-only, so this is not to be used, nor place_is_live or
-- active_turn_key that call it, in an RLS policy or an invoker function: it would answer false for every player.
create function private.campaign_in_session(p_campaign_id uuid) returns boolean
  language sql stable set search_path to ''
  as $$
  select exists (select 1 from public.campaign_sessions s
                  where s.campaign_id = p_campaign_id and s.started_at is not null and s.ended_at is null)
$$;
revoke all on function private.campaign_in_session(uuid) from public;
grant execute on function private.campaign_in_session(uuid) to authenticated, service_role;

create or replace function public.get_player_encounter_state(p_campaign_id uuid) RETURNS TABLE(id uuid, encounter_id uuid, campaign_id uuid, user_id uuid, is_running boolean, current_round integer, active_combatant_index integer, combatants_live jsonb, started_at timestamp with time zone, updated_at timestamp with time zone, events_fired jsonb, active_combatant_instance_id text, magical_darkness jsonb, location_id uuid, fired_player_events jsonb, faction_colors jsonb, pending_saves jsonb, location_type public.location_type_enum, location_parent_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  with target as (
    select state.*
    from public.encounter_state state
    where state.campaign_id = p_campaign_id
      and state.is_running
      -- A fight that has not begun is nobody's to see, and nor is one outside a session.
      and state.current_round >= 1
      and private.campaign_in_session(p_campaign_id)
      and (
        private.is_campaign_member(p_campaign_id)
        or private.is_campaign_dm(p_campaign_id)
      )
    order by state.started_at desc nulls last, state.updated_at desc
    limit 1
  ),
  ranked as (
    select
      entry.combatant,
      entry.ordinality,
      (row_number() over (
        order by
          coalesce((entry.combatant->>'initiative')::numeric, -999) desc,
          case when entry.combatant->>'type' = 'player' then 0 else 1 end,
          coalesce(
            (entry.combatant->>'initiative_bonus')::numeric,
            (entry.combatant->>'dex_mod')::numeric,
            0
          ) desc,
          entry.ordinality
      ) - 1)::integer as initiative_index
    from target
    cross join lateral jsonb_array_elements(target.combatants_live)
      with ordinality as entry(combatant, ordinality)
  ),
  active as (
    select ranked.combatant->>'instance_id' as instance_id, ranked.initiative_index
    from ranked
    join target on ranked.initiative_index = target.active_combatant_index
  ),
  visible as (
    select ranked.*
    from ranked
    where ranked.combatant->>'type' = 'player'
       or (
         coalesce(ranked.combatant->>'reveal_state', 'hidden') <> 'hidden'
         -- A creature that took the Hide action and has not been found is not on the players' screens at all
         -- (#1021 row 13, the maintainer's decision of 21 Nov 2026): its place is unknown to them, so neither its
         -- token nor its initiative slot is sent. The DM's own read is not this function.
         and not (coalesce(ranked.combatant->'conditions', '[]'::jsonb) @> '[{"name": "Hidden"}]'::jsonb)
       )
  ),
  projected as (
    select
      visible.ordinality,
      visible.initiative_index,
      visible.combatant->>'instance_id' as instance_id,
      case
        -- "Unseen" exposes an initiative slot/token but not the creature behind
        -- it. Build an intentionally opaque combatant instead of trusting the UI
        -- to hide identity and stats that were already delivered.
        when visible.combatant->>'type' = 'monster'
          and visible.combatant->>'reveal_state' = 'unseen'
        then jsonb_strip_nulls(jsonb_build_object(
          'instance_id', visible.combatant->'instance_id',
          'type', 'monster',
          'name', '???',
          'faction_id', visible.combatant->'faction_id',
          'initiative', visible.combatant->'initiative',
          'acted_round', visible.combatant->'acted_round',
          'hp', 1,
          'max_hp', 1,
          'ac', '',
          'conditions', '[]'::jsonb,
          'curses', '[]'::jsonb,
          'death_saves', jsonb_build_object('successes', 0, 'failures', 0),
          'dex_mod', 0,
          'reveal_state', 'unseen',
          'portrait_url', null,
          'portrait_focal_point', null,
          'position', visible.combatant->'position',
          'footprint', visible.combatant->'footprint',
          -- How much of the board it covers is as visible as the token itself (#1125 decision 13).
          'size', visible.combatant->'size',
          'size_override', visible.combatant->'size_override'
        ))
        else (
          -- An allowlist: the fields the player portal reads (encounter panel,
          -- combatant list and lightbox, battle map, Hearth turn line, and the
          -- client initiative sort, which needs dex_mod and initiative_bonus to
          -- match active_combatant_index). Any field a later change adds to the
          -- runner stays with the DM until it is named here.
          (select coalesce(jsonb_object_agg(kv.key, kv.value), '{}'::jsonb)
             from jsonb_each(visible.combatant) kv
            where kv.key = any (array[
              'instance_id', 'type', 'name', 'faction_id', 'initiative',
              'hp', 'max_hp', 'temp_hp', 'conditions', 'death_saves',
              'monster_id', 'npc_id', 'party_member_id', 'companion_id',
              'dex_mod', 'initiative_bonus', 'acted_round',
              'portrait_url', 'portrait_focal_point', 'token_url',
              'reveal_state', 'wildshape', 'position', 'footprint',
              'size', 'size_override'
            ]::text[])
               or (kv.key = 'surprised' and visible.combatant->>'type' = 'player'))
          || jsonb_build_object('ac', '', 'curses', '[]'::jsonb)
          -- What an event of the fight does to it: the name when the event is the players' to see, and the rules of it only to whoever
          -- plays this character, whose own rolls they change.
          || case when jsonb_typeof(visible.combatant -> 'fight_effects') = 'array' then jsonb_build_object('fight_effects', coalesce((
               select jsonb_agg(jsonb_build_object('id', fx ->> 'id', 'label', case when (fx ->> 'shown')::boolean then fx ->> 'label' end)
                                || case when private.acts_for_member(private.try_uuid(visible.combatant ->> 'party_member_id')) then jsonb_build_object('effects', fx -> 'effects') else '{}'::jsonb end)
                 from jsonb_array_elements(visible.combatant -> 'fight_effects') fx
                where (fx ->> 'shown')::boolean or private.acts_for_member(private.try_uuid(visible.combatant ->> 'party_member_id'))), '[]'::jsonb))
             else '{}'::jsonb end
          || case
            when npc.id is null then '{}'::jsonb
            else jsonb_build_object(
              'name', case
                when (npc.disguise_name is not null or npc.disguise_portrait_url is not null)
                  and not npc.is_revealed
                  and npc.disguise_name is not null
                then npc.disguise_name
                else visible.combatant->>'name'
              end,
              'portrait_url', case
                when (npc.disguise_name is not null or npc.disguise_portrait_url is not null)
                  and not npc.is_revealed
                  and npc.disguise_portrait_url is not null
                then npc.disguise_portrait_url
                else visible.combatant->>'portrait_url'
              end,
              'portrait_focal_point', case
                when (npc.disguise_name is not null or npc.disguise_portrait_url is not null)
                  and not npc.is_revealed
                  and npc.disguise_portrait_url is not null
                then npc.disguise_portrait_focal_point
                else visible.combatant->'portrait_focal_point'
              end,
              -- The battle map draws token_url (the true creature's cutout) in
              -- preference to portrait_url, so a disguise that swaps the portrait
              -- must take the token art away too, or the map shows the real face.
              'token_url', case
                when (npc.disguise_name is not null or npc.disguise_portrait_url is not null)
                  and not npc.is_revealed
                  and npc.disguise_portrait_url is not null
                then null
                else visible.combatant->'token_url'
              end
            )
          end
        )
      end as combatant
    from visible
    left join public.npcs npc on npc.id::text = visible.combatant->>'npc_id'
  )
  select
    target.id,
    target.encounter_id,
    target.campaign_id,
    target.user_id,
    target.is_running,
    target.current_round,
    case
      when exists (
        select 1 from projected join active using (instance_id)
      ) then (
        select count(*)::integer
        from projected, active
        where projected.initiative_index < active.initiative_index
      )
      else -1
    end as active_combatant_index,
    coalesce(
      (select jsonb_agg(projected.combatant order by projected.ordinality) from projected),
      '[]'::jsonb
    ) as combatants_live,
    target.started_at,
    target.updated_at,
    -- Without what the built-in rules remember (`rule:...`, morale's "fell below half" of a creature the players may not see).
    coalesce((select jsonb_agg(e.value) from jsonb_array_elements(coalesce(target.events_fired, '[]'::jsonb)) e
               where e.value #>> '{}' not like 'rule:%'), '[]'::jsonb) as events_fired,
    (select active.instance_id
       from active
      where exists (select 1 from projected where projected.instance_id = active.instance_id)
    ) as active_combatant_instance_id,
    target.magical_darkness,             -- #1073 story 10: where it lies is visible to all
    -- The battle location: where the map is. The location's own visibility is still decided by
    -- get_player_visible_locations; this only names it.
    (select encounter.location_id from public.encounters encounter where encounter.id = target.encounter_id),
    -- The scripted beats a player may read: those marked player-visible that have fired, as their id, name and the
    -- message they broadcast. Unfired beats and every DM-only field (triggers, other actions) stay home.
    coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', event ->> 'id',
          'name', event ->> 'name',
          'message', (select action ->> 'message'
                        from jsonb_array_elements(coalesce(event -> 'actions', '[]'::jsonb)) action
                       where action ->> 'type' = 'broadcast_message'
                       limit 1))
        order by ordinality)
      from public.encounters encounter,
           jsonb_array_elements(coalesce(encounter.events, '[]'::jsonb)) with ordinality as e(event, ordinality)
      where encounter.id = target.encounter_id
        and coalesce((event ->> 'is_player_visible')::boolean, false)
        and coalesce(target.events_fired, '[]'::jsonb) ? (event ->> 'id')
    ), '[]'::jsonb),
    -- The colour of each faction, for the token rings: no faction names (an "Assassins of the Hand" faction would
    -- name the twist) and no hostility table.
    coalesce((
      select jsonb_agg(jsonb_build_object('id', faction ->> 'id', 'color', faction ->> 'color'))
      from public.encounters encounter, jsonb_array_elements(coalesce(encounter.factions, '[]'::jsonb)) faction
      where encounter.id = target.encounter_id
    ), '[]'::jsonb),
    -- The saves the DM has asked the caller's own characters for, and which of them are rolled. Never the DC.
    coalesce((
      select jsonb_agg(jsonb_build_object('id', p ->> 'id', 'label', case when (p ->> 'shown')::boolean then p ->> 'label' end,
               'ability', p -> 'save' ->> 'ability', 'instance_id', c.combatant ->> 'instance_id', 'name', c.combatant ->> 'name',
               'party_member_id', c.combatant ->> 'party_member_id',
               'total', p -> 'results' -> (c.combatant ->> 'instance_id') -> 'total'))
        from jsonb_array_elements(target.pending_events) p
        cross join lateral jsonb_array_elements(target.combatants_live) c(combatant)
       where (p ->> 'asked')::boolean and jsonb_typeof(p -> 'save') = 'object'
         and (p -> 'instance_ids') ? (c.combatant ->> 'instance_id')
         and private.acts_for_member(private.try_uuid(c.combatant ->> 'party_member_id'))
    ), '[]'::jsonb),
    -- The structure of the battle place, nothing else (#1383): which kind of place it is and which place it hangs
    -- off, so a room's battle map can be found on its site when the room itself is not listed for the player.
    (select place.location_type
       from public.encounters encounter join public.locations place on place.id = encounter.location_id
      where encounter.id = target.encounter_id),
    (select place.parent_id
       from public.encounters encounter join public.locations place on place.id = encounter.location_id
      where encounter.id = target.encounter_id)
  from target;
$$;

create or replace function private.active_turn_key(p_campaign_id uuid) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select es.id::text || ':' || es.current_round::text || ':' || es.active_combatant_index::text
  from public.encounter_state es
  where es.campaign_id = p_campaign_id and es.is_running and private.campaign_in_session(p_campaign_id)
  order by es.updated_at desc limit 1;
$$;

create or replace function private.place_is_live(p_location_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(exists (
    select 1
      from public.locations l
      join public.encounter_state s on s.campaign_id = l.campaign_id and s.is_running and s.ended_at is null and private.campaign_in_session(s.campaign_id)
      join public.encounters e on e.id = s.encounter_id
     where l.id = p_location_id
       and e.location_id is not null
       and (e.location_id = l.id
            or exists (select 1 from public.locations r where r.id = e.location_id and r.parent_id = l.id))
  ), false)
$$;

create or replace function public.answer_event_save(p_encounter_id uuid, p_pending_id text, p_instance_id text, p_total integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_state public.encounter_state%rowtype;
  v_member uuid;
  v_at integer;
  v_entry jsonb;
begin
  -- A fight that is not there, a creature that is nobody's, and a character the caller does not play are refused alike, before the
  -- fight is locked. The creature's character does not change while the fight runs.
  select private.try_uuid(c ->> 'party_member_id') into v_member
    from public.encounter_state s, jsonb_array_elements(s.combatants_live) c
   where s.encounter_id = p_encounter_id and c ->> 'instance_id' = p_instance_id limit 1;
  if v_member is null or not private.acts_for_member(v_member) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select * into v_state from public.encounter_state where encounter_id = p_encounter_id for update;
  select e.ord - 1, e.value into v_at, v_entry
    from jsonb_array_elements(v_state.pending_events) with ordinality e(value, ord) where e.value ->> 'id' = p_pending_id limit 1;
  if v_entry is null or not v_state.is_running or v_state.current_round < 1 or not private.campaign_in_session(v_state.campaign_id) or not coalesce((v_entry ->> 'asked')::boolean, false)
     or jsonb_typeof(v_entry -> 'save' -> 'dc') is distinct from 'number' or not coalesce((v_entry -> 'instance_ids') ? p_instance_id, false) then
    raise exception 'No save is asked of this character' using errcode = '22023';
  end if;
  if v_entry -> 'results' -> p_instance_id is not null then
    raise exception 'This save is already rolled' using errcode = '22023';
  end if;
  if p_total is null or p_total not between -20 and 80 then
    raise exception 'answer_event_save: a total is required' using errcode = '22023';
  end if;
  update public.encounter_state set pending_events = jsonb_set(pending_events, array[v_at::text, 'results'],
      coalesce(v_entry -> 'results', '{}'::jsonb)
      || jsonb_build_object(p_instance_id, jsonb_build_object('total', p_total, 'passed', p_total >= (v_entry -> 'save' ->> 'dc')::numeric)))
   where id = v_state.id;
end;
$$;

create or replace function public.end_campaign_session(p_campaign_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public', 'private'
    AS $$
begin
  if auth.uid() is null or not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Not authorized';
  end if;

  -- Quest threads keep their cursor and a running fight keeps its place: the next
  -- session picks both up where the table left them, and players see the fight again then. End combat ends a fight.
  update public.campaign_sessions
     set ended_at = now()
   where campaign_id = p_campaign_id and started_at is not null and ended_at is null;
end;
$$;
