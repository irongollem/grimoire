-- #1292 PR 2c, decision 1: one reader rule for every player read.
--
-- A player read always reads as a character: the caller's seat, or (for the campaign's DM) the character named in
-- the play-as argument. It is never "the DM sees anything shared with anyone": the DM's own screens are where the
-- DM sees everything. So:
--   * `reader_of`'s `p_players_only` is gone: the four readers that tested role = 'player' (deities, pantheons,
--     the faction helper, NPC memories) read a seat the way every other reader does, a DM's seat included;
--   * the DM-with-no-character branches are gone (npcs, factions, kin, notes: `array_length(x.player_visible_to, 1)
--     is not null` and its relatives): a DM with no seat and no character to play reads nothing on a player read;
--   * a DM seated at a character (a second DM, or one who manages a character no player owns) reads as that
--     character everywhere, minis and world ties and roads included (`world_ties_reader` ignored the seat, and the
--     minis read gave every DM full reach); the forger of a mini still reads their own;
--   * `get_player_handout` (one handout) loses the DM's bypass: it is a player read like the rest, and the DM opens
--     handouts in the Scriptorium, which reads the documents table under its own policies;
--   * `world_ties_reader` is folded into `reader_of`, and `get_my_unread` takes its member from `reader_of`
--     (its caretaker news clock, which needs `seated_at`, stays in the function).
-- The argument keeps its old names here; the next migration renames it and makes `reader_of` refuse what it must.
--
-- No table or column is created: the audience is stored where it was, and this change moves who is read as.
-- Not changed here: puzzles, quests, quest beats, site state, locations, items, monsters, notice boards and the book
-- nook already read the seat or the named character; the canon, lore and common-belief reads change in the next
-- migration with the rest of the play-as argument, since refusing a non-DM needs the same reader.

-- Four policies hold the old function, so they take the seat directly until the new one exists.
alter policy "crafting_recipes_select" on public.crafting_recipes using (
  ((select auth.uid()) = user_id)
  or ((campaign_id is not null) and private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.my_party_member_id(campaign_id)))
  or ((campaign_id is not null) and private.is_campaign_dm(campaign_id))
  or ((campaign_id is null) and (user_id = any ((select private.dm_library_authors())::uuid[])))
);
alter policy "discovered_monsters_select" on public.discovered_monsters using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(visible_to is null, visible_to, private.my_party_member_id(campaign_id)))
);
alter policy "deities_select" on public.deities using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.my_party_member_id(campaign_id)))
);
alter policy "pantheons_select" on public.pantheons using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.my_party_member_id(campaign_id)))
);

drop function private.reader_of(uuid, uuid, boolean);

-- The reader: the character a player read reads as. A DM who names a character reads as it (the AI table's sitting);
-- everyone else reads as their own seat, or as nobody. Not an authorization: it names whose eyes a read is for, and
-- the readers still gate on membership themselves.
create function private.reader_of(p_campaign_id uuid, p_preview_member_id uuid default null)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_preview_member_id is not null and coalesce(private.is_campaign_dm(p_campaign_id), false)
      then p_preview_member_id
    else private.my_party_member_id(p_campaign_id)
  end
$$;

alter policy "deities_select" on public.deities using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.reader_of(campaign_id)))
);
alter policy "pantheons_select" on public.pantheons using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.reader_of(campaign_id)))
);
alter policy "crafting_recipes_select" on public.crafting_recipes using (
  ((select auth.uid()) = user_id)
  or ((campaign_id is not null) and private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.reader_of(campaign_id)))
  or ((campaign_id is not null) and private.is_campaign_dm(campaign_id))
  or ((campaign_id is null) and (user_id = any ((select private.dm_library_authors())::uuid[])))
);
alter policy "discovered_monsters_select" on public.discovered_monsters using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(visible_to is null, visible_to, private.reader_of(campaign_id)))
);

-- The faction helper: a seat reads it like any other (it kept the role = player test).
CREATE OR REPLACE FUNCTION private.faction_is_visible_to_caller(p_faction_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  select coalesce((
    select exists (
      select 1
        from factions f
       where f.id = p_faction_id
         and private.faction_shown_to(f.id, private.reader_of(f.campaign_id))
    )
  ), false);
$function$;

CREATE OR REPLACE FUNCTION public.get_player_npc_memories(p_npc_id uuid, p_party_member_id uuid)
 RETURNS TABLE(id uuid, npc_id uuid, kind text, body text, session_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_campaign uuid;
begin
  -- The NPC's campaign decides who may ask. One message for a missing NPC and
  -- a foreign one, so a caller learns nothing about campaigns they are not in.
  -- A DM of the campaign may read any member's lines (decision 3 takes that away); a player only their own character's.
  select n.campaign_id into v_campaign from public.npcs n where n.id = p_npc_id;
  if auth.uid() is null
     or v_campaign is null
     or not (
       coalesce(private.is_campaign_dm(v_campaign), false)
       or coalesce(private.reader_of(v_campaign) = p_party_member_id, false)
     ) then
    raise exception 'Not authorized';
  end if;

  return query
    select m.id, m.npc_id, m.kind, m.body, m.session_id, m.created_at
      from public.npc_memories m
     where m.npc_id = p_npc_id
       and m.campaign_id = v_campaign
       and private.in_audience(false, m.player_visible_to, p_party_member_id)
     order by m.created_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_npcs(p_campaign_id uuid DEFAULT NULL::uuid, p_location_ids uuid[] DEFAULT NULL::uuid[], p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF npcs
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  -- A DM playing a character reads as it, and only in that character's campaign (asked for by id, with no campaign
  -- named, the character's own); anyone else reads as their own seat, row by row (the call may span campaigns).
  if p_preview_member_id is not null then
    v_play_campaign := coalesce(p_campaign_id, (select pm.campaign_id from public.party_members pm where pm.id = p_preview_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_preview_member_id);
  end if;
  return query
  select
    s.id,
    s.user_id,
    case
      when not ('name' = any (s.player_visible_fields)) then null
      when s.concealed and s.disguise_name is not null then s.disguise_name
      else s.name
    end,
    case when 'race' = any (s.player_visible_fields) then s.race else null end,
    null::text,                                            -- alignment (DM-only)
    null::text,                                            -- age (DM-only)
    case when 'occupation' = any (s.player_visible_fields) then s.occupation else null end,
    null::text,                                            -- appearance (DM-only)
    null::text,                                            -- personality (DM-only)
    null::text,                                            -- backstory (DM-only)
    null::text,                                            -- notes (DM-only)
    s.status,
    s.relationship,
    case
      when not ('portrait' = any (s.player_visible_fields)) then null
      when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_url
      else s.portrait_url
    end,
    null::text[],                                          -- tags (DM-only; no player toggle)
    null::jsonb,                                           -- stat_block (DM-only)
    null::uuid,                                            -- scriptorium_doc_id (DM-only)
    s.created_at,
    s.updated_at,
    s.campaign_id,
    case when 'location' = any (s.player_visible_fields) then s.location_id else null::uuid end,
    s.player_visible_fields,
    case
      when not ('portrait' = any (s.player_visible_fields)) then null
      when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_focal_point
      else s.portrait_focal_point
    end,
    null::uuid,                                            -- linked_monster_id (DM-only)
    s.relevance,
    s.player_visible_to,
    -- The cover the party knew, only once it has fallen (unmasked_at set).
    case when s.unmasked and 'name' = any (s.player_visible_fields) then s.disguise_name else null end,
    case when s.unmasked and 'portrait' = any (s.player_visible_fields) then s.disguise_portrait_url else null end,
    case when s.unmasked and 'portrait' = any (s.player_visible_fields) then s.disguise_portrait_focal_point else null end,
    false,                                                 -- is_revealed (cover shown; never leak true state)
    s.ai_provenance,
    null::text,                                            -- demo_source (#912): a quota marker, nothing for players
    case                                                   -- cutout_url (#917): the true form, so never for a concealed NPC
      when not ('portrait' = any (s.player_visible_fields)) then null
      when s.concealed then null
      else s.cutout_url
    end,
    case when s.unmasked then s.unmasked_at else null end, -- unmasked_at: when the card turns
    null::integer,                                         -- born_year (#1086; DM-only, like age)
    null::integer,                                         -- born_month
    null::integer,                                         -- born_day
    null::integer,                                         -- died_year (DM-only, like the birth date)
    null::integer,                                         -- died_month
    null::integer,                                         -- died_day
    s.size,                                                -- size (#1125): the token on the battle map shows it anyway
    null::text,                                            -- voice (#1021; DM-only, like personality)
    null::uuid,                                             -- speech_voice_id (#1272; DM-only: which voice reads them aloud)
    s.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from (
    select n.*,
      ((n.disguise_name is not null or n.disguise_portrait_url is not null)
        and not n.is_revealed) as concealed,
      (n.is_revealed and n.unmasked_at is not null
        and (n.disguise_name is not null or n.disguise_portrait_url is not null)) as unmasked
    from npcs n
    where (p_campaign_id is null or n.campaign_id = p_campaign_id)
      and (p_location_ids is null or n.location_id = any (p_location_ids))
      -- Individually shared with the reader, or shared through the NPC's own place ("Share linked NPCs"): direct place only.
      and (v_play_campaign is null or n.campaign_id = v_play_campaign)
      and private.npc_shown_to(n.id, coalesce(v_play_as, private.reader_of(n.campaign_id)))
  ) s;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_factions(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF factions
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_reader uuid := private.reader_of(p_campaign_id, p_preview_member_id);
begin
  return query
  select
    f.id,
    f.user_id,
    f.name,
    f.faction_type,
    private.withhold_secret_blocks(f.description),
    f.emblem_url,
    f.alignment,
    f.tags,
    f.created_at,
    f.updated_at,
    f.player_visible_to,
    f.campaign_id,
    f.ai_provenance,
    f.setting_source,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    f.party_standing,
    f.descent,                           -- #1083: how the house reckons its own
    ''::text,                            -- succession_note (#1083): the DM's
    case                                 -- seat_location_id: only a seat the reader can already see
      when exists (
        select 1 from locations l
         where l.id = f.seat_location_id
           and private.in_audience(false, l.player_visible_to, v_reader)
      ) then f.seat_location_id
      else null::uuid
    end,
    f.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from factions f
  where f.campaign_id = p_campaign_id
    and private.faction_shown_to(f.id, v_reader);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_notes(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF notes
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_reader uuid := private.reader_of(p_campaign_id, p_preview_member_id);
begin
  return query
  select
    n.id,
    n.user_id,
    n.title,
    private.withhold_secret_blocks(n.content),
    n.tags,
    n.is_pinned,
    n.created_at,
    n.updated_at,
    n.campaign_id,
    n.player_visible_to,
    n.session_start_year,
    n.session_start_month,
    n.session_start_day,
    n.session_end_year,
    n.session_end_month,
    n.session_end_day,
    n.session_real_date,
    n.linked_calendar_event_id,
    n.sort_order,
    n.ai_provenance,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    n.session_id,
    -- The reading (below): a player hears a note they may read, so they are told it has one.
    n.reading_hash,
    n.reading_voice,
    n.reading_chars,
    n.reading_at,
    n.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from notes n
  where n.campaign_id = p_campaign_id
    and private.in_audience(false, n.player_visible_to, v_reader);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_kin(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_reader uuid;
begin
  if (select auth.uid()) is null
     or not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  v_reader := private.reader_of(p_campaign_id, p_preview_member_id);

  return (
    with seen_npcs as (
      select v.id
        from public.get_player_visible_npcs(p_campaign_id, null, p_preview_member_id) v
        join public.npcs n on n.id = v.id
       where v.name is not null
         and (n.is_revealed or (n.disguise_name is null and n.disguise_portrait_url is null))
    ),
    seen as (
      select 'npc:' || s.id::text as key, s.id from seen_npcs s
      union all
      select 'pc:' || p.id::text, p.id from public.party_members p where p.campaign_id = p_campaign_id
    ),
    links as (
      select k.*,
             case when k.from_npc_id is not null then 'npc:' || k.from_npc_id::text else 'pc:' || k.from_party_member_id::text end as from_key,
             case when k.to_npc_id is not null then 'npc:' || k.to_npc_id::text else 'pc:' || k.to_party_member_id::text end as to_key
        from public.kin_links k
       where k.campaign_id = p_campaign_id
    ),
    houses as (
      select f.id
        from public.factions f
       where f.campaign_id = p_campaign_id
         and f.faction_type = 'House'
         -- Exactly the houses get_player_visible_factions shows this reader.
         and private.faction_shown_to(f.id, v_reader)
    )
    select jsonb_build_object(
      'links', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', l.id, 'from', l.from_key, 'to', l.to_key, 'kind', l.kind,
                 'parent_role', l.parent_role, 'adoptive', l.adoptive) order by l.created_at)
          from links l
         where l.from_key in (select key from seen) and l.to_key in (select key from seen)), '[]'::jsonb),
      'houses', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'faction_id', h.id,
                 'members', coalesce((
                   select jsonb_agg(m.key order by m.key)
                     from (select 'npc:' || fn.npc_id::text as key from public.faction_npcs fn
                            where fn.faction_id = h.id and fn.status not in ('Expelled', 'Defected')
                           union
                           select 'pc:' || fp.party_member_id::text from public.faction_party_members fp
                            where fp.faction_id = h.id and fp.status not in ('Expelled', 'Defected')) m
                    where m.key in (select key from seen)), '[]'::jsonb)))
          from houses h), '[]'::jsonb)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_mini(p_source_table text, p_source_id uuid)
 RETURNS TABLE(id uuid, campaign_id uuid, source_table text, source_id uuid, format text, status text, provider text, glb_path text, stl_path text, thumbnail_url text, label text, base_id text, scale_mm integer, created_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

  select
    m.id,
    m.campaign_id,
    m.source_table,
    m.source_id,
    m.format,
    m.status,
    m.provider,
    m.glb_path,
    m.stl_path,
    m.thumbnail_url,
    -- `label` is the source entity's name snapshotted at forge time. An NPC can
    -- have a shared portrait but a hidden name (PlayerNpcCard renders "???"),
    -- so drop the label rather than the whole mini: the model is the portrait
    -- the player is already looking at, the name is a separate reveal.
    case
      when m.source_table = 'npcs'
        and not exists (
          select 1 from public.npcs n
          where n.id = m.source_id
            and 'name' = any (n.player_visible_fields)
        )
      then null
      else m.label
    end,
    m.base_id,
    m.scale_mm,
    m.created_at,
    m.updated_at
  from public.minis m
  where m.source_table = p_source_table
    and m.source_id = p_source_id
    -- In-flight and failed rows are job state, not a shareable artifact.
    and m.status = 'ready'
    and (
      -- The one who forged it reads it. Everyone else, a DM seated at a character included, reads as a character:
      -- the member branch below (the DM's own screens read the minis table).
      m.user_id = (select auth.uid())
      or (
        m.campaign_id is not null
        and private.is_campaign_member(m.campaign_id)
        and case m.source_table
          -- Party members: the party already sees every member's portrait.
          when 'party_members' then exists (
            select 1 from public.party_members pm
            where pm.id = m.source_id
              and pm.campaign_id = m.campaign_id
          )
          -- NPCs: shared with this player (individually or via a shared
          -- location), with the portrait among the shared fields, and NOT
          -- wearing an unrevealed disguise — the sculpt is of the true face, so
          -- a mini badge on a concealed NPC would blow the disguise that
          -- get_player_visible_npcs is careful to preserve.
          when 'npcs' then exists (
            select 1
            from public.get_player_visible_npcs(m.campaign_id) v
            join public.npcs n on n.id = v.id
            where v.id = m.source_id
              and 'portrait' = any (v.player_visible_fields)
              and not (
                (n.disguise_name is not null or n.disguise_portrait_url is not null)
                and not n.is_revealed
              )
          )
          -- Monsters: only creatures this player has discovered, or had a form
          -- pinned for them. Same rule as the player bestiary itself.
          when 'monsters' then exists (
            select 1 from public.get_player_visible_monsters(m.campaign_id) v
            where v.id = m.source_id
          )
          else false
        end
      )
    )
  order by m.created_at desc
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_world_ties(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source text, row_id uuid, type text, from_kind text, from_id uuid, from_name text, from_image text, to_kind text, to_id uuid, to_name text, to_image text, told text, role text, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_member uuid;
begin
  -- A stranger is refused (42501) and a DM's character of another campaign (22023) before anything is read: the two
  -- checks world_ties_reader made. The next migration moves the second into reader_of, for every reader.
  if not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  if p_preview_member_id is not null and coalesce(private.is_campaign_dm(p_campaign_id), false) and not exists (
    select 1 from public.party_members pm where pm.id = p_preview_member_id and pm.campaign_id = p_campaign_id
  ) then
    raise exception 'Not a character of this campaign' using errcode = '22023';
  end if;
  v_member := private.reader_of(p_campaign_id, p_preview_member_id);
  if v_member is null then
    return;
  end if;
  return query select * from private.player_world_ties(p_campaign_id, v_member, p_preview_member_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_connections(p_campaign_id uuid, p_kind text, p_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source text, row_id uuid, type text, outward boolean, other_kind text, other_id uuid, other_name text, other_image text, note text, told text, player_visible_to uuid[], role text, status text, ai_provenance jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_member uuid;
begin
  -- A stranger is refused (42501) and a DM's character of another campaign (22023) before anything is read: the two
  -- checks world_ties_reader made. The next migration moves the second into reader_of, for every reader.
  if not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  if p_preview_member_id is not null and coalesce(private.is_campaign_dm(p_campaign_id), false) and not exists (
    select 1 from public.party_members pm where pm.id = p_preview_member_id and pm.campaign_id = p_campaign_id
  ) then
    raise exception 'Not a character of this campaign' using errcode = '22023';
  end if;
  v_member := private.reader_of(p_campaign_id, p_preview_member_id);
  if v_member is null then
    return;
  end if;
  return query
    select t.source, t.row_id, t.type, true, t.to_kind, t.to_id, t.to_name, t.to_image, null::text, t.told,
           null::uuid[], t.role, t.status, null::jsonb
      from private.player_world_ties(p_campaign_id, v_member, p_preview_member_id) t
     where t.from_kind = p_kind and t.from_id = p_id
    union all
    select t.source, t.row_id, t.type, false, t.from_kind, t.from_id, t.from_name, t.from_image, null::text, t.told,
           null::uuid[], t.role, t.status, null::jsonb
      from private.player_world_ties(p_campaign_id, v_member, p_preview_member_id) t
     where t.to_kind = p_kind and t.to_id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_roads(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, from_location_id uuid, to_location_id uuid, distance numeric, unit text, name text, going text, terrain text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_member uuid;
begin
  -- A stranger is refused (42501) and a DM's character of another campaign (22023) before anything is read: the two
  -- checks world_ties_reader made. The next migration moves the second into reader_of, for every reader.
  if not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  if p_preview_member_id is not null and coalesce(private.is_campaign_dm(p_campaign_id), false) and not exists (
    select 1 from public.party_members pm where pm.id = p_preview_member_id and pm.campaign_id = p_campaign_id
  ) then
    raise exception 'Not a character of this campaign' using errcode = '22023';
  end if;
  v_member := private.reader_of(p_campaign_id, p_preview_member_id);
  return query select * from private.player_roads(p_campaign_id, v_member);
end;
$function$;

drop function private.world_ties_reader(uuid, uuid);

CREATE OR REPLACE FUNCTION public.get_my_unread(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, entity_id uuid, revealed_at timestamp with time zone, read_at timestamp with time zone, title text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_uid uuid := (select auth.uid());
  v_member uuid;
  v_seated timestamptz;
  v_owner boolean;
begin
  if v_uid is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_preview_member_id is not null then
    if not coalesce(private.is_campaign_dm(p_campaign_id), false)
       or not exists (select 1 from public.party_members pm where pm.id = p_preview_member_id and pm.campaign_id = p_campaign_id) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    v_member := private.reader_of(p_campaign_id, p_preview_member_id);
    v_owner := true;
  else
    if not exists (select 1 from public.campaign_members cm where cm.campaign_id = p_campaign_id and cm.user_id = v_uid) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    -- The reader is the seat. What is news to it depends on when the caretaker's player took the seat and whether
    -- they own the character, which only this read needs, so it stays here.
    v_member := private.reader_of(p_campaign_id);
    select cm.seated_at, coalesce(pm.owner_user_id = v_uid, false)
      into v_seated, v_owner
      from public.campaign_members cm
      join public.party_members pm on pm.id = cm.party_member_id
     where cm.campaign_id = p_campaign_id and cm.user_id = v_uid
     limit 1;
    if v_member is null then
      return;
    end if;
  end if;

  return query
  with mine as (
    select r.npc_id, r.location_id, r.document_id, r.note_id, r.puzzle_id, r.quest_beat_id,
           r.notice_board_id, r.notice_board_pin_id, r.discovered_monster_id, r.canon_entry_id, r.canon_passage_id,
           r.revealed_at
      from public.reveals r
     where r.campaign_id = p_campaign_id
       and r.party_member_id = v_member
       and not r.approximate
       and (v_owner or r.revealed_at > coalesce(v_seated, '-infinity'::timestamptz))
  ),
  -- A passage the DM told to me, told, and still in my audience.
  my_passages as (
    select p.id, p.entry_id, m.revealed_at
      from mine m
      join public.canon_lore_passages p on p.id = m.canon_passage_id
     where p.campaign_id = p_campaign_id
       and p.told_at is not null
       and private.in_audience(false, p.player_visible_to, v_member)
       and private.passage_by_dm(p.author_id, p.campaign_id)
  ),
  candidates as (
    select 'npc'::text as kind, n.id as entity_id, m.revealed_at, null::text as title
      from mine m join public.npcs n on n.id = m.npc_id
     where n.campaign_id = p_campaign_id
       and private.npc_shown_to(n.id, v_member)
    union all
    select 'location', l.id, m.revealed_at, null::text
      from mine m join public.locations l on l.id = m.location_id
     where l.campaign_id = p_campaign_id and private.in_audience(false, l.player_visible_to, v_member)
    union all
    select 'handout', d.id, m.revealed_at, d.title
      from mine m join public.scriptorium_documents d on d.id = m.document_id
     where d.campaign_id = p_campaign_id and private.in_audience(false, d.player_visible_to, v_member)
    union all
    -- A DM note or a Chronicle entry (a note filed under a session); the client tells them apart.
    select 'note', n.id, m.revealed_at, n.title
      from mine m join public.notes n on n.id = m.note_id
     where n.campaign_id = p_campaign_id and private.in_audience(false, n.player_visible_to, v_member)
    union all
    select 'puzzle', p.id, m.revealed_at, p.name
      from mine m join public.puzzle_rooms p on p.id = m.puzzle_id
     where p.campaign_id = p_campaign_id and private.in_audience(false, p.player_visible_to, v_member)
    union all
    -- A quest is news when a beat of it was newly shown, and only while the Quest Log lists it.
    select 'quest', q.id, max(m.revealed_at), q.title
      from mine m
      join public.quest_beats b on b.id = m.quest_beat_id
      join public.quests q on q.id = b.quest_id
     where q.campaign_id = p_campaign_id
       and q.status::text in ('active', 'completed', 'failed')
       and private.beat_seen_by(b.visibility, b.visible_to, v_member)
     group by q.id, q.title
    union all
    -- A board is news when it went up for the character, or when a notice went up on it since.
    select 'notice_board', nb.id, max(m.revealed_at), nb.name
      from mine m
      left join public.notice_board_pins pin on pin.id = m.notice_board_pin_id
      join public.notice_boards nb on nb.id = coalesce(m.notice_board_id, pin.board_id)
     where nb.campaign_id = p_campaign_id
       and nb.is_revealed
       and (m.notice_board_pin_id is null or pin.status <> 'draft')
     group by nb.id, nb.name
    union all
    -- A monster the party discovered, revealed to this character. Unnamed: the Bestiary names it.
    select 'discovery', dm.id, m.revealed_at, null::text
      from mine m join public.discovered_monsters dm on dm.id = m.discovered_monster_id
     where dm.campaign_id = p_campaign_id
       and private.in_audience(dm.visible_to is null, dm.visible_to, v_member)
    union all
    -- A truth or a secret that was told, and that I see.
    select 'canon_told', e.id, m.revealed_at, e.title
      from mine m join public.canon_entries e on e.id = m.canon_entry_id
     where e.campaign_id = p_campaign_id
       and e.part in ('truth', 'secret')
       and e.revealed_at is not null
       and private.canon_entry_seen(e.id, v_member)
       and not (e.part = 'secret' and exists (
                  select 1 from public.canon_entries t
                   where t.id = e.became_entry_id and t.revealed_at is not null
                     and private.canon_entry_seen(t.id, v_member)))
    union all
    -- A lore entry newly shared with me, or a passage of it newly told to me: one dot per entry.
    select 'canon_lore', e.id, max(x.revealed_at), e.title
      from (select m.canon_entry_id as entry_id, m.revealed_at from mine m where m.canon_entry_id is not null
            union all
            select mp.entry_id, mp.revealed_at from my_passages mp) x
      join public.canon_entries e on e.id = x.entry_id
     where e.campaign_id = p_campaign_id
       and e.part = 'lore'
       and private.canon_entry_seen(e.id, v_member)
     group by e.id, e.title
    union all
    -- A passage the DM told on my own character's backstory. Unnamed: the Canon names it.
    select 'canon_backstory', e.id, max(mp.revealed_at), null::text
      from my_passages mp
      join public.canon_entries e on e.id = mp.entry_id
     where e.campaign_id = p_campaign_id
       and e.part = 'backstory'
       and e.party_member_id = v_member
     group by e.id
  )
  select c.kind, c.entity_id, c.revealed_at, pri.read_at, c.title
    from candidates c
    left join public.player_read_items pri
      on pri.user_id = v_uid and pri.entity_type = c.kind and pri.entity_id = c.entity_id
   where pri.read_at is null or pri.read_at < c.revealed_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_handout(p_document_id uuid, p_chapter_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_doc public.scriptorium_documents;
  v_chapter public.scriptorium_chapters;
  v_content jsonb;
begin
  select * into v_doc from public.scriptorium_documents d where d.id = p_document_id;
  if not found or v_doc.campaign_id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- A player read: the caller reads as their seat. The DM's own screens (the Scriptorium) read the documents table.
  if not private.in_audience(false, v_doc.player_visible_to, private.reader_of(v_doc.campaign_id)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_chapter
    from public.scriptorium_chapters c
   where c.document_id = v_doc.id and (p_chapter_id is null or c.id = p_chapter_id)
   order by c.position, c.created_at
   limit 1;

  if v_chapter.id is not null then
    v_content := private.strip_secret_nodes(v_chapter.content);
  end if;

  return jsonb_build_object(
    'id', v_doc.id,
    'title', v_doc.title,
    'kind', v_doc.kind,
    'doc_type', v_doc.doc_type,
    'campaign_id', v_doc.campaign_id,
    'theme', v_doc.theme,
    'paper_tone', v_doc.paper_tone,
    'page_dressing', v_doc.page_dressing,
    'updated_at', v_doc.updated_at,
    'chapters', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'position', c.position, 'title', c.title)
                                           order by c.position, c.created_at), '[]'::jsonb)
                   from public.scriptorium_chapters c where c.document_id = v_doc.id),
    'chapter', case when v_chapter.id is null then null else jsonb_build_object(
                 'id', v_chapter.id,
                 'title', v_chapter.title,
                 'content', v_content,
                 'art', (select coalesce(jsonb_agg(jsonb_build_object(
                                   'blockId', f.item -> 'anchor' ->> 'blockId',
                                   'src', f.item -> 'props' ->> 'src') order by f.ord), '[]'::jsonb)
                           -- Not an array (a malformed column): no art, never a failed read of the text.
                           from jsonb_array_elements(case when jsonb_typeof(v_doc.page_furniture) = 'array'
                                                          then v_doc.page_furniture else '[]'::jsonb end)
                                  with ordinality as f(item, ord)
                          where f.item ->> 'kind' = 'art'
                            and f.item -> 'anchor' ->> 'type' = 'block'
                            -- A missing id would match every block whose own id is null.
                            and coalesce(f.item -> 'anchor' ->> 'blockId', '') <> ''
                            and coalesce(f.item -> 'props' ->> 'src', '') <> ''
                            -- An edit whose bake is pending (a recipe, no bakedFor) still shows the
                            -- original or an older bake in `src`: withheld until the bake lands.
                            and not ((f.item -> 'props') ? 'illuminate'
                                     and coalesce(f.item -> 'props' ->> 'bakedFor', '') = '')
                            and jsonb_path_exists(
                                  v_content,
                                  '$.** ? (@.blockId == $id)',
                                  jsonb_build_object('id', f.item -> 'anchor' ->> 'blockId')))) end);
end;
$function$;
