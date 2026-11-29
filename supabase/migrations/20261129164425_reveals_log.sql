-- One log of what was revealed to whom: `reveals` replaces npc_reveals, location_reveals and handout_reveals
-- (#1292, family B; #1299 builds on it).
--
-- One Fact, One Place (CLAUDE.md):
--   1. Where the fact lives: three tables with the same columns (the thing, the character it was revealed to, the
--      campaign, when, the session, whether the time is approximate), each with its own writer trigger, session stamp,
--      same-campaign guard, ring triggers, policies and demo-registry row.
--   2. Why a table: it replaces those three. The kind of thing is which typed column is set (one-of check), so a later
--      kind (a lore entry, a monster, a quest) is one nullable column and one index, not a fourth table.
--   3. What it replaces: the three tables, dropped below with their triggers; their rows are copied first.
--
-- Decisions (#1292): a reveal is kept when the thing is unshared, and a re-share does not move it (the first moment
-- is the one remembered). No `updated_at`: a log row's moment is `revealed_at`, and a column nothing reads is a fact
-- stored for nobody (CLAUDE.md, Sanctioned Exceptions). This PR moves storage only: what a player sees is unchanged.

-- ── 1. The log ───────────────────────────────────────────────────────────────
create table public.reveals (
  id              uuid primary key default gen_random_uuid(),
  campaign_id     uuid not null references public.campaigns (id) on delete cascade,
  party_member_id uuid not null references public.party_members (id) on delete cascade,
  npc_id          uuid references public.npcs (id) on delete cascade,
  location_id     uuid references public.locations (id) on delete cascade,
  document_id     uuid references public.scriptorium_documents (id) on delete cascade,
  revealed_at     timestamptz not null default now(),
  session_id      uuid references public.campaign_sessions (id) on delete set null,
  approximate     boolean not null default false,
  constraint reveals_one_thing check (num_nonnulls(npc_id, location_id, document_id) = 1)
);

comment on table public.reveals is
  'What was revealed to which character, and when: one row per thing per character, the first moment kept. Written only by the reveal triggers on the things themselves.';

create unique index reveals_npc_member_key      on public.reveals (npc_id, party_member_id)      where npc_id is not null;
create unique index reveals_location_member_key on public.reveals (location_id, party_member_id) where location_id is not null;
create unique index reveals_document_member_key on public.reveals (document_id, party_member_id) where document_id is not null;
create index reveals_campaign_id_idx     on public.reveals (campaign_id);
create index reveals_party_member_id_idx on public.reveals (party_member_id);
create index reveals_session_id_idx      on public.reveals (session_id);

alter table public.reveals enable row level security;
-- The DM reads the campaign's; a player reads what was revealed to the character they sit at.
create policy reveals_select on public.reveals for select to authenticated using (
  private.is_campaign_dm(campaign_id)
  or exists (select 1 from public.campaign_members cm
              where cm.user_id = (select auth.uid())
                and cm.campaign_id = reveals.campaign_id
                and cm.party_member_id = reveals.party_member_id));
-- The DM files a reveal under a session (the column grant below allows nothing else).
create policy reveals_update on public.reveals for update to authenticated
  using (private.is_campaign_dm(campaign_id));

grant select on public.reveals to authenticated;
grant update (session_id) on public.reveals to authenticated;
grant select, insert, update, delete on public.reveals to service_role;

-- ── 2. One writer ────────────────────────────────────────────────────────────
-- Before the old tables go: the CLI runs this file statement by statement, so a writer still naming a dropped table
-- would fail every share made between the drop and its replacement.
-- The only insert into the log. Each source's trigger works out its audience and calls this. `on conflict do nothing`
-- keeps the first moment: an unshare deletes nothing and a re-share does not move it.
create function private.log_reveals(p_campaign_id uuid, p_members uuid[],
  p_npc_id uuid default null, p_location_id uuid default null, p_document_id uuid default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.reveals (campaign_id, party_member_id, npc_id, location_id, document_id)
  select p_campaign_id, pm.id, p_npc_id, p_location_id, p_document_id
    from public.party_members pm
   where pm.campaign_id = p_campaign_id and pm.id = any (p_members)
  on conflict do nothing;
$$;
revoke execute on function private.log_reveals(uuid, uuid[], uuid, uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_npc_reveals_from_npc()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Shared with nobody and living nowhere: the common case for a new NPC,
  -- and every NPC of a campaign copy, which inserts them one row at a time.
  if new.campaign_id is null
     or (cardinality(new.player_visible_to) = 0 and new.location_id is null) then
    return null;
  end if;
  -- The NPC's own audience, and the audience of the place it lives in when that place shares its people.
  perform private.log_reveals(new.campaign_id,
    new.player_visible_to || coalesce((select l.player_visible_to from public.locations l
                                         where l.id = new.location_id and l.is_npcs_shared), '{}'),
    p_npc_id => new.id);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_npc_reveals_from_location()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not new.is_npcs_shared or new.campaign_id is null then
    return null;
  end if;
  -- A place that shares its people reveals everyone living there to its audience.
  perform private.log_reveals(new.campaign_id, new.player_visible_to, p_npc_id => n.id)
     from public.npcs n
    where n.location_id = new.id and n.campaign_id = new.campaign_id;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_location_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.campaign_id is null or cardinality(new.player_visible_to) = 0 then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id, new.player_visible_to, p_location_id => new.id);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_handout_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.campaign_id is null or cardinality(new.player_visible_to) = 0 then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id, new.player_visible_to, p_document_id => new.id);
  return null;
end;
$function$;

-- ── 3. The readers ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_my_discoveries(p_campaign_id uuid)
 RETURNS TABLE(kind text, entity_id uuid, discovered_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with seat as (
    select cm.party_member_id
      from public.campaign_members cm
     where cm.campaign_id = p_campaign_id
       and cm.user_id = (select auth.uid())
       and cm.party_member_id is not null
  )
  -- The kind is which thing the row names. Handouts are left out until 'new for you' reads every kind (#1292 PR 4).
  select case when r.npc_id is not null then 'npc' else 'location' end::text,
         coalesce(r.npc_id, r.location_id),
         min(r.revealed_at)
    from public.reveals r
   where r.campaign_id = p_campaign_id
     and r.document_id is null
     and r.party_member_id in (select party_member_id from seat)
   group by r.npc_id, r.location_id;
$function$;

CREATE OR REPLACE FUNCTION private.file_unsessioned_moments(p_campaign_id uuid, p_session_id uuid, p_since timestamp with time zone)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'public', 'private'
AS $function$
  update public.reveals set session_id = p_session_id
   where campaign_id = p_campaign_id and session_id is null and not approximate and revealed_at > p_since;
  update public.discovered_monsters set session_id = p_session_id
   where campaign_id = p_campaign_id and session_id is null and discovered_at > p_since;
  update public.quest_beat_transitions set session_id = p_session_id
   where campaign_id = p_campaign_id and session_id is null and created_at > p_since;
$function$;

CREATE OR REPLACE FUNCTION public.merge_campaign_sessions(p_keep uuid, p_absorb uuid)
 RETURNS campaign_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_keep   public.campaign_sessions;
  v_absorb public.campaign_sessions;
begin
  -- Authorize before locking anything: a caller who may not merge these rows
  -- must not be able to hold locks on them either, even for a moment.
  -- One message for missing and foreign alike: a caller learns nothing about
  -- sessions in a campaign they do not run.
  select * into v_keep from public.campaign_sessions where id = p_keep;
  select * into v_absorb from public.campaign_sessions where id = p_absorb;
  if auth.uid() is null
     or v_keep.id is null
     or v_absorb.id is null
     or v_keep.campaign_id <> v_absorb.campaign_id
     or not coalesce(private.is_campaign_dm(v_keep.campaign_id), false) then
    raise exception 'Not authorized';
  end if;

  -- Both rows locked in one statement, in id order: two merges naming the same
  -- pair the other way round would otherwise each hold one row and wait on
  -- the other. Then read again, since a concurrent merge may have changed or
  -- removed either while this one waited.
  perform 1 from public.campaign_sessions where id in (p_keep, p_absorb) order by id for update;
  select * into v_keep from public.campaign_sessions where id = p_keep;
  select * into v_absorb from public.campaign_sessions where id = p_absorb;
  if v_keep.id is null or v_absorb.id is null then
    raise exception 'That session was merged or deleted in the meantime';
  end if;

  if v_keep.id = v_absorb.id then
    raise exception 'A session cannot be merged into itself';
  end if;
  if (v_keep.started_at is not null and v_keep.ended_at is null)
     or (v_absorb.started_at is not null and v_absorb.ended_at is null) then
    raise exception 'End the running session before merging it';
  end if;

  update public.notes                  set session_id = p_keep where session_id = p_absorb;
  update public.session_proposals      set session_id = p_keep where session_id = p_absorb;
  update public.encounter_state        set session_id = p_keep where session_id = p_absorb;
  update public.reveals                set session_id = p_keep where session_id = p_absorb;
  update public.discovered_monsters    set session_id = p_keep where session_id = p_absorb;
  update public.quest_beat_transitions set session_id = p_keep where session_id = p_absorb;
  update public.npc_memories           set session_id = p_keep where session_id = p_absorb;
  update public.party_member_memories  set session_id = p_keep where session_id = p_absorb;
  update public.character_caretakers   set session_id = p_keep where session_id = p_absorb;
  update public.agent_sessions         set campaign_session_id = p_keep where campaign_session_id = p_absorb;
  update public.story_facts            set session_id = p_keep where session_id = p_absorb;
  -- The canon (#1226): when a clue was found, a force's step reached or its clock ticked, a lore passage told.
  update public.canon_clues            set found_session_id = p_keep where found_session_id = p_absorb;
  update public.canon_force_steps      set reached_session_id = p_keep where reached_session_id = p_absorb;
  update public.canon_force_ticks      set session_id = p_keep where session_id = p_absorb;
  update public.canon_lore_passages    set told_session_id = p_keep where told_session_id = p_absorb;
  -- When a secret was revealed (#1258).
  update public.canon_entries          set revealed_session_id = p_keep where revealed_session_id = p_absorb;

  delete from public.campaign_sessions where id = p_absorb;

  update public.campaign_sessions
     set number     = coalesce(v_keep.number, v_absorb.number),
         title      = coalesce(nullif(btrim(v_keep.title), ''), nullif(btrim(v_absorb.title), '')),
         played_on  = coalesce(v_keep.played_on, v_absorb.played_on),
         started_at = case
                        when v_keep.started_at is null then v_absorb.started_at
                        when v_absorb.started_at is null then v_keep.started_at
                        else least(v_keep.started_at, v_absorb.started_at)
                      end,
         ended_at   = case
                        when v_keep.started_at is null then v_absorb.ended_at
                        when v_absorb.started_at is null then v_keep.ended_at
                        else greatest(v_keep.ended_at, v_absorb.ended_at)
                      end
   where id = p_keep
  returning * into v_keep;

  return v_keep;
end;
$function$;

-- ── 4. The rows move, exactly as they were ──────────────────────────────────
-- One `do` block, so the lock, the copy, the check and the drop are one transaction (the CLI runs a migration file
-- statement by statement): a share committed between the copy and the drop would otherwise be lost. After the writers
-- and readers above, so nothing still names a table this drops. Before any trigger exists on the log, because the
-- session stamp would file every unsorted reveal under whatever session is open, and the rings would wake every
-- campaign.
do $$
declare
  v_missing bigint;
begin
  lock table public.npc_reveals, public.location_reveals, public.handout_reveals in access exclusive mode;

  -- A share that reached the new writer before this lock already has its row; the old row is the earlier moment, so
  -- it wins (the first moment is the one remembered).
  insert into public.reveals (campaign_id, party_member_id, npc_id, revealed_at, session_id, approximate)
  select campaign_id, party_member_id, npc_id, revealed_at, session_id, approximate from public.npc_reveals
  on conflict (npc_id, party_member_id) where npc_id is not null do update
    set revealed_at = excluded.revealed_at, session_id = excluded.session_id, approximate = excluded.approximate;
  insert into public.reveals (campaign_id, party_member_id, location_id, revealed_at, session_id, approximate)
  select campaign_id, party_member_id, location_id, revealed_at, session_id, approximate from public.location_reveals
  on conflict (location_id, party_member_id) where location_id is not null do update
    set revealed_at = excluded.revealed_at, session_id = excluded.session_id, approximate = excluded.approximate;
  insert into public.reveals (campaign_id, party_member_id, document_id, revealed_at, session_id, approximate)
  select campaign_id, party_member_id, document_id, revealed_at, session_id, approximate from public.handout_reveals
  on conflict (document_id, party_member_id) where document_id is not null do update
    set revealed_at = excluded.revealed_at, session_id = excluded.session_id, approximate = excluded.approximate;

  -- Every old row arrived, with its moment.
  v_missing := (select count(*) from public.npc_reveals o where not exists (select 1 from public.reveals r
                  where r.npc_id = o.npc_id and r.party_member_id = o.party_member_id and r.revealed_at = o.revealed_at))
             + (select count(*) from public.location_reveals o where not exists (select 1 from public.reveals r
                  where r.location_id = o.location_id and r.party_member_id = o.party_member_id and r.revealed_at = o.revealed_at))
             + (select count(*) from public.handout_reveals o where not exists (select 1 from public.reveals r
                  where r.document_id = o.document_id and r.party_member_id = o.party_member_id and r.revealed_at = o.revealed_at));
  if v_missing <> 0 then
    raise exception 'reveals: % rows did not move', v_missing;
  end if;

  drop table public.npc_reveals, public.location_reveals, public.handout_reveals;
end $$;

delete from private.demo_campaign_tables where table_name in ('npc_reveals', 'location_reveals', 'handout_reveals');
insert into private.demo_campaign_tables (table_name, tier, parent_column, parent_table, copy, defer_columns, reason)
values ('reveals', 1, null, null, false, '{}',
        'play state: written by triggers as things are shared; a demo starts with nothing shared');

-- ── 5. The log's own triggers ────────────────────────────────────────────────
create trigger reveals_stamp_session
  before insert on public.reveals
  for each row execute function public.stamp_open_session();

create trigger zz_same_campaign_refs
  before insert or update of npc_id, location_id, document_id, party_member_id, session_id, campaign_id on public.reveals
  for each row execute function private.enforce_same_campaign_refs(
    'npc_id', 'npcs', 'owned', 'location_id', 'locations', 'owned', 'document_id', 'scriptorium_documents', 'owned',
    'party_member_id', 'party_members', 'owned', 'session_id', 'campaign_sessions', 'owned');

create trigger reveals_signal_insert after insert on public.reveals
  referencing new table as changed for each statement execute function public.signal_campaign_change();
create trigger reveals_signal_update after update on public.reveals
  referencing old table as left_rows new table as changed for each statement execute function public.signal_campaign_change();
create trigger reveals_signal_delete after delete on public.reveals
  referencing old table as changed for each statement execute function public.signal_campaign_change();

