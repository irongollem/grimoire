-- One session record, from scheduled to played (#1437 t8, n4).
--
-- Until now a planned evening was a `session_proposals` row and the evening
-- that was played a `campaign_sessions` row, joined afterwards by
-- `session_proposals.session_id` when the DM happened to start it from the
-- plan with the title unchanged. The audit found the DM retyping the title,
-- and the Sessions list not showing "The Heist" at all, because the two were
-- two records.
--
-- One Fact, One Place:
--
-- 1. Where does this fact live today? A session's title and its date lived on
--    both tables (`session_proposals.title` / `proposed_date` and
--    `campaign_sessions.title` / `played_on`), copied at Start and then free to
--    drift (the session form even showed "Scheduled as"). The plan's own facts
--    (time, length, status, the regular evening it stands for, the quorum, the
--    DM's note) lived only on the proposal.
-- 2. Why can no existing table hold it? It can: they are facts about one
--    session, so they become columns on `campaign_sessions`, and a planned
--    evening is simply a session that has not started yet
--    (`schedule_status is not null and started_at is null and played_on is
--    null`). There is no audience reason for two tables: players never read
--    `campaign_sessions` directly, they read it through `get_player_sessions`,
--    which now also hands them the plan. What stays apart is what really is a
--    different fact: the cadence (a rule, not a session), RSVPs and their
--    tokens (many per session), absences (keyed by date, because a regular
--    evening has no row until something happens to it).
-- 3. What does it replace? `session_proposals` is dropped here. Its rows are
--    folded in: linked ones onto their session, unlinked future ones as new
--    planned sessions keeping their id (so ICS UIDs, invite tokens and RSVPs
--    still name the same thing), cancelled regular evenings as dates in the new
--    `session_cadences.skipped_dates` (a deviation of the rule, not a session).
--    A past unlinked proposal (because of t8, nearly always an evening already
--    in the log under another row) joins the one held session of its campaign
--    played that day (its start's UTC date, or that date twelve hours earlier
--    for an evening west of UTC, else `played_on`); with no such session, or
--    several, it is not carried.
--    Cancelled one-offs are not carried either: a cancelled plan is no session.
--    `session_availability.session_proposal_id` becomes `session_id`, and
--    `session_proposal_invites` becomes `session_rsvp_invites` keyed by
--    `session_id`.

-- ---------------------------------------------------------------------------
-- The plan's columns on the session
-- ---------------------------------------------------------------------------

alter table public.campaign_sessions
  add column scheduled_on     date,
  add column scheduled_time   time without time zone,
  add column duration_minutes integer,
  add column schedule_status  text,
  add column replaces_date    date,
  add column min_attendance   integer,
  add column schedule_note    text,
  add constraint campaign_sessions_schedule_status_check
    check (schedule_status in ('proposed', 'confirmed', 'regular')),
  add constraint campaign_sessions_plan_has_a_date
    check ((schedule_status is null) = (scheduled_on is null)),
  add constraint campaign_sessions_regular_is_its_own_evening
    check (schedule_status is distinct from 'regular'
           or (replaces_date is not null and scheduled_on = replaces_date)),
  add constraint campaign_sessions_replaces_needs_a_plan
    check (replaces_date is null or scheduled_on is not null),
  add constraint campaign_sessions_duration_minutes_check
    check (duration_minutes is null or duration_minutes > 0),
  add constraint campaign_sessions_min_attendance_check
    check (min_attendance is null or min_attendance >= 1);

create unique index campaign_sessions_one_per_regular_evening
  on public.campaign_sessions (campaign_id, replaces_date)
  where replaces_date is not null;

comment on column public.campaign_sessions.scheduled_on is
  'The evening this session was planned for. Null for a session that was never planned. A session is planned (upcoming, or missed) while schedule_status is set and it has neither started_at nor played_on.';
comment on column public.campaign_sessions.schedule_status is
  'proposed (players are asked), confirmed (it is on), regular (a regular evening from session_cadences, given a row because it was named or played). Null when never planned.';
comment on column public.campaign_sessions.replaces_date is
  'The regular evening (from session_cadences) this session stands in for: renamed, moved to scheduled_on, or played. Null for an evening outside the cadence.';

alter table public.session_cadences
  add column skipped_dates date[] not null default '{}';

comment on column public.session_cadences.skipped_dates is
  'Regular evenings the DM cancelled. A deviation of the rule, so it lives on the rule; a moved or named evening is a campaign_sessions row with replaces_date instead.';

-- ---------------------------------------------------------------------------
-- Fold the proposals in
-- ---------------------------------------------------------------------------

-- Which session each carried proposal becomes. Its RSVPs and invites follow
-- the same map below.
create temp table proposal_target (
  proposal_id uuid primary key,
  session_id  uuid not null
);

-- Linked proposals: the plan joins the session it was started as.
insert into proposal_target (proposal_id, session_id)
select sp.id, sp.session_id
  from public.session_proposals sp
 where sp.session_id is not null and sp.status <> 'cancelled';

-- A past proposal that was never linked was, nearly always, played under a
-- second row because of t8. Where exactly one held session of its campaign
-- was played that day, and no linked proposal already claims it, the plan
-- (its RSVPs, note and quorum) joins that evening. No match, or several, and
-- nothing says which evening it was: it is not carried.
insert into proposal_target (proposal_id, session_id)
select distinct on (m.session_id) p.id, m.session_id
  from public.session_proposals p
  join lateral (
    select (array_agg(s.id))[1] as session_id, count(*) as n
      from public.campaign_sessions s
     where s.campaign_id = p.campaign_id
       and (s.started_at is not null or s.played_on is not null)
       -- An evening started west of UTC has a UTC date a day late, so the start
       -- twelve hours earlier counts too; still only one session may match.
       and p.proposed_date in (coalesce(s.started_at::date, s.played_on),
                               coalesce((s.started_at - interval '12 hours')::date, s.played_on))
  ) m on m.n = 1
 where p.session_id is null
   and p.status <> 'cancelled'
   and p.proposed_date < current_date
   and not exists (select 1 from proposal_target t where t.session_id = m.session_id)
 order by m.session_id, p.updated_at desc, p.id;

-- The plan joins its session. Where two proposals point at one session (a
-- merge), the newest wins.
update public.campaign_sessions s
   set scheduled_on     = p.proposed_date,
       scheduled_time   = p.proposed_time,
       -- The old table had no checks here, and its form could store a 0.
       duration_minutes = case when p.duration_minutes > 0 then p.duration_minutes else 240 end,
       schedule_status  = case when p.status = 'proposed' then 'confirmed' else p.status end,
       replaces_date    = p.replaces_date,
       min_attendance   = greatest(p.min_attendance, 1),
       schedule_note    = p.notes,
       title            = coalesce(nullif(btrim(s.title), ''),
                                   case when p.title in ('Session', coalesce(c.title, 'Session')) then null else p.title end)
  from (select distinct on (t.session_id) t.session_id as target, sp.*
          from proposal_target t
          join public.session_proposals sp on sp.id = t.proposal_id
         order by t.session_id, sp.updated_at desc, sp.id) p
  left join public.session_cadences c on c.campaign_id = p.campaign_id
 where s.id = p.target;

-- Unlinked plans still ahead become planned sessions, keeping their id.
insert into public.campaign_sessions
  (id, campaign_id, user_id, title, scheduled_on, scheduled_time, duration_minutes,
   schedule_status, replaces_date, min_attendance, schedule_note, created_at)
select p.id, p.campaign_id, p.user_id,
       -- 'Session' was the form's default and the rhythm's name its own: neither is a name.
       case when p.title in ('Session', coalesce(c.title, 'Session')) then null else p.title end,
       p.proposed_date, p.proposed_time,
       case when p.duration_minutes > 0 then p.duration_minutes else 240 end,
       p.status, p.replaces_date, greatest(p.min_attendance, 1), p.notes, p.created_at
  from public.session_proposals p
  left join public.session_cadences c on c.campaign_id = p.campaign_id
 where p.session_id is null
   and p.status <> 'cancelled'
   and p.proposed_date >= current_date;

insert into proposal_target (proposal_id, session_id)
select p.id, p.id
  from public.session_proposals p
 where p.session_id is null
   and p.status <> 'cancelled'
   and p.proposed_date >= current_date;

-- Cancelled regular evenings still ahead become skipped dates on the rule, and
-- so does any other evening a proposal moved away that no session row now
-- stands for (a move to a day that passed without being played, or the losing
-- one of two proposals on one merged session): the evening it replaced is
-- still gone.
update public.session_cadences c
   set skipped_dates = x.dates
  from (select p.campaign_id, array_agg(distinct p.replaces_date order by p.replaces_date) as dates
          from public.session_proposals p
         where p.replaces_date >= current_date
           and (p.status = 'cancelled'
                or not exists (select 1 from public.campaign_sessions s
                                where s.campaign_id = p.campaign_id and s.replaces_date = p.replaces_date))
         group by p.campaign_id) x
 where c.campaign_id = x.campaign_id;

-- ---------------------------------------------------------------------------
-- RSVPs: keyed by the session
-- ---------------------------------------------------------------------------

alter table public.session_availability
  add column session_id uuid references public.campaign_sessions (id) on delete cascade;

-- The re-key must not restamp updated_at: the dedupe below keeps the latest
-- answer by it.
alter table public.session_availability disable trigger session_availability_updated_at;

update public.session_availability a
   set session_id = t.session_id
  from proposal_target t
 where t.proposal_id = a.session_proposal_id;

delete from public.session_availability where session_id is null;

-- Two proposals folded onto one session can leave a player answering twice;
-- the latest answer stands.
delete from public.session_availability a
 using public.session_availability b
 where a.session_id = b.session_id
   and a.user_id = b.user_id
   and (a.updated_at, a.id) < (b.updated_at, b.id);

alter table public.session_availability enable trigger session_availability_updated_at;

drop trigger zz_same_campaign_refs on public.session_availability;
alter table public.session_availability drop column session_proposal_id;
alter table public.session_availability
  alter column session_id set not null,
  add constraint session_availability_session_id_user_id_key unique (session_id, user_id);

create trigger zz_same_campaign_refs
  before insert or update of session_id, campaign_id on public.session_availability
  for each row execute function private.enforce_same_campaign_refs('session_id', 'campaign_sessions', 'owned');

alter table public.session_proposal_invites rename to session_rsvp_invites;
alter table public.session_rsvp_invites rename constraint session_proposal_invites_pkey to session_rsvp_invites_pkey;
alter table public.session_rsvp_invites rename constraint session_proposal_invites_campaign_id_fkey to session_rsvp_invites_campaign_id_fkey;
alter table public.session_rsvp_invites rename constraint session_proposal_invites_user_id_fkey to session_rsvp_invites_user_id_fkey;
alter index public.session_proposal_invites_campaign_idx rename to session_rsvp_invites_campaign_idx;
alter index public.session_proposal_invites_token_key rename to session_rsvp_invites_token_key;
alter index public.session_proposal_invites_user_id_idx rename to session_rsvp_invites_user_id_idx;
alter trigger session_proposal_invites_updated_at on public.session_rsvp_invites rename to session_rsvp_invites_updated_at;

alter table public.session_rsvp_invites
  add column session_id uuid references public.campaign_sessions (id) on delete cascade;

alter table public.session_rsvp_invites disable trigger session_rsvp_invites_updated_at;

update public.session_rsvp_invites i
   set session_id = t.session_id
  from proposal_target t
 where t.proposal_id = i.session_proposal_id;

delete from public.session_rsvp_invites where session_id is null;

delete from public.session_rsvp_invites a
 using public.session_rsvp_invites b
 where a.session_id = b.session_id
   and a.user_id = b.user_id
   and (a.updated_at, a.id) < (b.updated_at, b.id);

alter table public.session_rsvp_invites enable trigger session_rsvp_invites_updated_at;

drop table proposal_target;

drop trigger zz_same_campaign_refs on public.session_rsvp_invites;
alter table public.session_rsvp_invites drop column session_proposal_id;
alter table public.session_rsvp_invites
  alter column session_id set not null,
  add constraint session_rsvp_invites_session_id_user_id_key unique (session_id, user_id);

create trigger zz_same_campaign_refs
  before insert or update of session_id, campaign_id on public.session_rsvp_invites
  for each row execute function private.enforce_same_campaign_refs('session_id', 'campaign_sessions', 'owned');

comment on table public.session_rsvp_invites is
  'One RSVP capability token per (planned session x player). Never readable by anon or authenticated: the token answers on that player''s behalf, so a DM who could read it could answer for their party. Reached only through the service_role RPCs below and the session-rsvp / session-rsvp-inbound Edge Functions.';

-- No client role reaches this table (deny-all, read through the RPCs below);
-- the grants it inherited from the old default are taken back.
revoke all on table public.session_rsvp_invites from anon, authenticated;
grant select, insert, update, delete on table public.session_rsvp_invites to service_role;

-- Any DM of the campaign could cancel a proposal; a plan is now a session row,
-- whose delete was its author's or the owner's. Any DM may delete a session
-- that never started and was never played (a plan, or an empty row), so a
-- co-DM's cancel does not silently do nothing. ORed into the one policy.
alter policy campaign_sessions_delete on public.campaign_sessions using (
  (((select auth.uid()) = user_id) and private.is_campaign_dm(campaign_id))
  or private.is_campaign_owner(campaign_id)
  or (private.is_campaign_dm(campaign_id) and started_at is null and played_on is null)
);

-- ---------------------------------------------------------------------------
-- The proposals table goes
-- ---------------------------------------------------------------------------

delete from private.demo_campaign_tables where table_name = 'session_proposals';
update private.demo_campaign_tables
   set table_name = 'session_rsvp_invites'
 where table_name = 'session_proposal_invites';

drop table public.session_proposals;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

-- Start session: start the planned row itself, or a new one. A regular
-- evening that has no row yet is started with p_cadence_date, which records
-- it as that evening so it is not offered as "next" again.
drop function public.start_campaign_session(uuid, integer, text, uuid);

create function public.start_campaign_session(
  p_campaign_id  uuid,
  p_session_id   uuid    default null,
  p_number       integer default null,
  p_title        text    default null,
  p_cadence_date date    default null
) returns public.campaign_sessions
  language plpgsql
  set search_path to 'public', 'private'
as $$
declare
  v_row   public.campaign_sessions;
  v_since timestamptz;
begin
  if auth.uid() is null or not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Not authorized';
  end if;

  -- Two DMs pressing Start at once: the second waits here, then finds the
  -- first one's session open and is handed it, rather than an error.
  perform pg_advisory_xact_lock(hashtextextended('start_campaign_session:' || p_campaign_id::text, 0));

  select * into v_row from public.campaign_sessions
   where campaign_id = p_campaign_id and started_at is not null and ended_at is null;
  if found then
    return v_row;
  end if;

  if p_session_id is not null and p_cadence_date is not null then
    raise exception 'Start a planned session or a regular evening, not both';
  end if;

  if p_session_id is not null then
    select * into v_row from public.campaign_sessions
     where id = p_session_id and campaign_id = p_campaign_id
     for update;
    if not found then
      raise exception 'Not authorized';
    end if;
    if v_row.started_at is not null or v_row.played_on is not null then
      raise exception 'That session has already been played';
    end if;
    update public.campaign_sessions
       set started_at      = now(),
           number          = p_number,
           title           = nullif(btrim(p_title), ''),
           schedule_status = case when schedule_status = 'proposed' then 'confirmed' else schedule_status end
     where id = p_session_id
    returning * into v_row;
  else
    if p_cadence_date is not null and exists (
      select 1 from public.campaign_sessions
       where campaign_id = p_campaign_id and replaces_date = p_cadence_date
    ) then
      raise exception 'That evening already has a session: start it instead';
    end if;
    insert into public.campaign_sessions
      (campaign_id, user_id, number, title, started_at, scheduled_on, replaces_date, schedule_status)
    values
      (p_campaign_id, auth.uid(), p_number, nullif(btrim(p_title), ''), now(),
       p_cadence_date, p_cadence_date, case when p_cadence_date is not null then 'regular' end)
    returning * into v_row;
  end if;

  -- What the DM shared since the last session ended (prep) was learned for
  -- this one. Never before the log began, never a reconstructed moment.
  select greatest(coalesce(max(ended_at), '-infinity'::timestamptz), private.session_log_began())
    into v_since
    from public.campaign_sessions
   where campaign_id = p_campaign_id and ended_at is not null;

  perform private.file_unsessioned_moments(p_campaign_id, v_row.id, v_since);

  if exists (
    select 1 from public.campaign_rules cr
     where cr.campaign_id = p_campaign_id and cr.rule_key = 'awareness_rolls' and cr.enabled
  ) then
    perform private.roll_awareness(
      p_campaign_id,
      array(
        select m.id from public.party_members m
         where m.campaign_id = p_campaign_id
           and not exists (
             select 1 from public.character_memorials cm
              where cm.party_member_id = m.id and cm.restored_at is null)),
      false);
  end if;

  return v_row;
end;
$$;

revoke all on function public.start_campaign_session(uuid, uuid, integer, text, date) from public, anon;
grant execute on function public.start_campaign_session(uuid, uuid, integer, text, date) to authenticated, service_role;

-- Players read sessions, planned ones included, through this.
drop function public.get_player_sessions(uuid);

create function public.get_player_sessions(p_campaign_id uuid)
returns table (
  id uuid, number integer, title text, played_on date,
  started_at timestamptz, ended_at timestamptz,
  scheduled_on date, scheduled_time time without time zone, duration_minutes integer,
  schedule_status text, replaces_date date, min_attendance integer, schedule_note text
)
  language plpgsql stable security definer
  set search_path to 'public', 'private'
as $$
begin
  if auth.uid() is null or not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not authorized';
  end if;
  return query
  select s.id, s.number, s.title, coalesce(s.started_at::date, s.played_on), s.started_at, s.ended_at,
         s.scheduled_on, s.scheduled_time, s.duration_minutes,
         s.schedule_status, s.replaces_date, s.min_attendance, s.schedule_note
    from public.campaign_sessions s
   where s.campaign_id = p_campaign_id;
end;
$$;

revoke all on function public.get_player_sessions(uuid) from public, anon;
grant execute on function public.get_player_sessions(uuid) to authenticated, service_role;

-- Merging two sessions moves their RSVPs too; the kept row takes the other's
-- plan when it has none of its own.
create or replace function public.merge_campaign_sessions(p_keep uuid, p_absorb uuid)
returns public.campaign_sessions
  language plpgsql security definer
  set search_path to 'public', 'private'
as $$
declare
  v_keep   public.campaign_sessions;
  v_absorb public.campaign_sessions;
  v_plan   public.campaign_sessions;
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
  -- RSVPs (#1437 n4): a player who answered for both keeps the kept row's answer.
  delete from public.session_availability a
   where a.session_id = p_absorb
     and exists (select 1 from public.session_availability k
                  where k.session_id = p_keep and k.user_id = a.user_id);
  update public.session_availability   set session_id = p_keep where session_id = p_absorb;
  delete from public.session_rsvp_invites a
   where a.session_id = p_absorb
     and exists (select 1 from public.session_rsvp_invites k
                  where k.session_id = p_keep and k.user_id = a.user_id);
  update public.session_rsvp_invites   set session_id = p_keep where session_id = p_absorb;
  -- The plan travels whole: mixing two plans' fields could break their checks.
  v_plan := case when v_keep.schedule_status is not null then v_keep else v_absorb end;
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
                      end,
         scheduled_on     = v_plan.scheduled_on,
         scheduled_time   = v_plan.scheduled_time,
         duration_minutes = v_plan.duration_minutes,
         schedule_status  = v_plan.schedule_status,
         replaces_date    = v_plan.replaces_date,
         min_attendance   = v_plan.min_attendance,
         schedule_note    = v_plan.schedule_note
   where id = p_keep
  returning * into v_keep;
  return v_keep;
end;
$$;

-- The RSVP RPCs, service_role only, now name a session.
drop function public.issue_session_rsvp_invites(uuid, uuid[]);

create function public.issue_session_rsvp_invites(p_session_id uuid, p_user_ids uuid[])
returns table (user_id uuid, token uuid, sequence integer)
  language plpgsql security definer
  set search_path to 'public'
as $$
#variable_conflict use_column
declare
  v_campaign_id uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'issue_session_rsvp_invites can only be called by service_role';
  end if;
  select s.campaign_id into v_campaign_id
    from public.campaign_sessions s
   where s.id = p_session_id;
  if v_campaign_id is null then
    return;
  end if;
  return query
  insert into public.session_rsvp_invites as sri (campaign_id, session_id, user_id)
  select v_campaign_id, p_session_id, cm.user_id
    from public.campaign_members cm
   where cm.campaign_id = v_campaign_id
     and cm.user_id = any (coalesce(p_user_ids, '{}'::uuid[]))
  on conflict (session_id, user_id) do update
    -- Re-issuing supersedes the copy already in the recipient's calendar; the
    -- token is deliberately NOT rotated, so a link from the first mail still
    -- works for someone who scrolled back to it.
    set sequence = sri.sequence + 1
  returning sri.user_id, sri.token, sri.sequence;
end;
$$;

comment on function public.issue_session_rsvp_invites(uuid, uuid[]) is
  'Mints (or re-issues) RSVP tokens for the named campaign members of one planned session. service_role only — the send-notification-email Edge Function is its one caller.';
revoke all on function public.issue_session_rsvp_invites(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.issue_session_rsvp_invites(uuid, uuid[]) to service_role;

create or replace function public.get_session_rsvp_invite(p_token uuid)
returns jsonb
  language plpgsql security definer
  set search_path to 'public'
as $$
declare
  v_row record;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'get_session_rsvp_invite can only be called by service_role';
  end if;
  if p_token is null then
    return null;
  end if;
  select c.name as campaign_name,
         s.title, s.scheduled_on, s.scheduled_time,
         (s.started_at is not null or s.played_on is not null) as played,
         sa.available
    into v_row
    from public.session_rsvp_invites sri
    join public.campaign_sessions s on s.id = sri.session_id
    join public.campaigns c on c.id = sri.campaign_id
    left join public.session_availability sa
      on sa.session_id = sri.session_id and sa.user_id = sri.user_id
   where sri.token = p_token;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'campaign_name', v_row.campaign_name,
    'title', v_row.title,
    'scheduled_on', v_row.scheduled_on,
    'scheduled_time', v_row.scheduled_time,
    'is_past', coalesce(v_row.played or v_row.scheduled_on < current_date, false),
    'available', v_row.available
  );
end;
$$;

create or replace function public.record_session_rsvp(p_token uuid, p_available boolean)
returns jsonb
  language plpgsql security definer
  set search_path to 'public'
as $$
declare
  v_invite record;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'record_session_rsvp can only be called by service_role';
  end if;
  if p_token is null or p_available is null then
    return null;
  end if;
  select sri.id, sri.campaign_id, sri.session_id, sri.user_id
    into v_invite
    from public.session_rsvp_invites sri
   where sri.token = p_token;
  if not found then
    return null;
  end if;
  insert into public.session_availability (session_id, campaign_id, user_id, available)
  values (v_invite.session_id, v_invite.campaign_id, v_invite.user_id, p_available)
  on conflict (session_id, user_id) do update
    set available = excluded.available;
  update public.session_rsvp_invites
     set responded_at = now()
   where id = v_invite.id;
  return jsonb_build_object('recorded', true, 'available', p_available)
         || coalesce(public.get_session_rsvp_invite(p_token), '{}'::jsonb);
end;
$$;

comment on function public.record_session_rsvp(uuid, boolean) is
  'Records one player''s availability for a planned session from their RSVP token — the one-click link or the METHOD:REPLY their mail app sent. service_role only; null for an unknown token.';

-- Hand-over: the proposals line is gone, the rest is unchanged.
CREATE OR REPLACE FUNCTION private.move_campaign_content(p_campaign_id uuid, p_from uuid, p_to uuid, p_scoped_homebrew boolean, p_player_rows boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prev_move  text := current_setting('grimoire.content_move', true);
  v_prev_quota text := current_setting('grimoire.bypass_quota', true);
begin
  -- The author guard (private.guard_content_author) lets this through, and
  -- re-stamped rows are not new rows to count against anyone's quota.
  perform set_config('grimoire.content_move', 'on', true);
  perform set_config('grimoire.bypass_quota', 'on', true);

  update public.calendar_events       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.class_features        set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.crafting_recipes      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.custom_classes        set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.custom_subclasses     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.deities               set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.encounter_state       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.encounters            set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.factions              set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.items                 set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.kin_links             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.world_links           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.location_roads        set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.story_facts           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_entries         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_clues           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_force_steps     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_force_ticks     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_entry_quests    set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_peoples      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_arcs             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_trash            set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitats      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitat_places set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitat_life  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_clades set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species_forms set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species_links set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_species_yields set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_habitat_species set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.canon_lore_passages   set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  -- Who wrote a passage moves with it (#1226 story 10): the journal tells a DM's passage from the player's
  -- by its author, so a passage the outgoing owner wrote must stay the DM's words.
  update public.canon_lore_passages   set author_id = p_to where campaign_id = p_campaign_id and author_id = p_from;
  update public.note_sorting          set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.notice_board_pins     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.notice_boards         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.locations             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.loot_tables           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.notes                 set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.npc_inventory         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.npc_sets              set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.npcs                  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.pantheons             set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.puzzle_rooms          set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.quests                set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.roll_tables           set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.rules                 set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.scriptorium_documents set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_broadcast  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_pages      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_playlists  set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.soundboard_pads       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.sounds                set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.species               set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.spells                set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  update public.campaign_sessions     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;

  -- What a member writes as a player (their own character, its inventory and
  -- companions, journal entries on items). A seat that
  -- rotates has written these before it took the chair, so handing the chair
  -- back leaves them where they are; a transfer and a deleted account move
  -- them, the first because the outgoing owner wrote them as DM, the second
  -- because otherwise they cascade away.
  if p_player_rows then
    update public.companions         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.party_inventory    set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.party_members      set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.item_entries       set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  end if;

  -- Rows that carry an author but no campaign_id, scoped by their parent.
  update public.faction_npcs f set user_id = p_to
   where f.user_id = p_from
     and exists (select 1 from public.factions x where x.id = f.faction_id and x.campaign_id = p_campaign_id);
  update public.faction_party_members f set user_id = p_to
   where f.user_id = p_from
     and exists (select 1 from public.factions x where x.id = f.faction_id and x.campaign_id = p_campaign_id);
  update public.store_items si set user_id = p_to
   where si.user_id = p_from
     and exists (select 1 from public.locations l where l.id = si.location_id and l.campaign_id = p_campaign_id);
  update public.location_doors d set user_id = p_to
   where d.user_id = p_from
     and exists (select 1 from public.locations l where l.id = d.from_location_id and l.campaign_id = p_campaign_id);
  update public.location_map_regions r set user_id = p_to
   where r.user_id = p_from
     and exists (select 1 from public.locations l where l.id = r.site_location_id and l.campaign_id = p_campaign_id);
  update public.location_placements lp set user_id = p_to
   where lp.user_id = p_from
     and exists (select 1 from public.locations l where l.id = lp.location_id and l.campaign_id = p_campaign_id);
  update public.location_state_events e set user_id = p_to
   where e.user_id = p_from
     and exists (select 1 from public.locations l where l.id = e.location_id and l.campaign_id = p_campaign_id);

  if p_scoped_homebrew then
    update public.monsters         set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.traps            set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.dungeon_maps     set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
    update public.dungeon_features set user_id = p_to where campaign_id = p_campaign_id and user_id = p_from;
  end if;

  perform set_config('grimoire.content_move', coalesce(v_prev_move, ''), true);
  perform set_config('grimoire.bypass_quota', coalesce(v_prev_quota, ''), true);
end;
$function$;

-- The demo copy leaves planned evenings behind: they are scheduling with
-- real players, like the cadence and the RSVPs.
CREATE OR REPLACE FUNCTION private.copy_demo_template(p_template uuid, p_owner uuid, p_version text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  c_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  v_template_owner uuid;
  v_new_campaign   uuid := gen_random_uuid();
  v_campaign       jsonb;
  v_location       jsonb;
  v_bad            text;
  v_count          bigint;
  v_cols           text;
  v_ins            text;
  v_sel            text;
  v_progress       boolean;
  r                record;
  m                record;
begin
  select user_id into v_template_owner from public.campaigns where id = p_template;
  if v_template_owner is null then
    raise exception 'The demo template does not exist';
  end if;

  perform set_config('grimoire.bypass_quota', 'on', true);
  perform set_config('grimoire.copying_campaign', 'on', true);

  drop table if exists pg_temp.demo_rows;
  drop table if exists pg_temp.demo_map;
  create temp table demo_rows (
    seq      bigserial primary key,
    tbl      text not null,
    old_id   uuid,
    new_id   uuid,
    data     jsonb not null,
    deferred jsonb not null default '{}',
    done     boolean not null default false,
    err      text
  ) on commit drop;
  create temp table demo_map (old_id uuid primary key, new_id uuid not null) on commit drop;

  -- 1. Collect. Tier 1 by campaign, then tier 2 through its parent.
  for r in
    select d.table_name,
           exists (select 1 from pg_attribute a
                    where a.attrelid = format('public.%I', d.table_name)::regclass
                      and a.attname = 'id' and a.atttypid = 'uuid'::regtype
                      and not a.attisdropped) as has_id
      from private.demo_campaign_tables d
     where d.tier = 1 and d.copy
     order by d.table_name
  loop
    execute format(
      'insert into pg_temp.demo_rows (tbl, old_id, data) select %L, %s, to_jsonb(x) from public.%I x where x.campaign_id = $1',
      r.table_name, case when r.has_id then 'x.id' else 'null::uuid' end, r.table_name
    ) using p_template;
  end loop;

  -- A planned evening is scheduling with real players (#1437 n4): only the
  -- sessions that were played or run are part of the template.
  delete from pg_temp.demo_rows
   where tbl = 'campaign_sessions'
     and data ->> 'schedule_status' is not null
     and data ->> 'started_at' is null
     and data ->> 'played_on' is null;

  insert into pg_temp.demo_map (old_id, new_id)
  select old_id, gen_random_uuid() from pg_temp.demo_rows where old_id is not null;

  for r in
    select d.table_name, d.parent_column,
           exists (select 1 from pg_attribute a
                    where a.attrelid = format('public.%I', d.table_name)::regclass
                      and a.attname = 'id' and a.atttypid = 'uuid'::regtype
                      and not a.attisdropped) as has_id
      from private.demo_campaign_tables d
     where d.tier = 2 and d.copy and not private.is_demo_embedding_table(d.table_name)
     order by d.table_name
  loop
    execute format(
      'insert into pg_temp.demo_rows (tbl, old_id, data) select %L, %s, to_jsonb(x) from public.%I x where x.%I in (select old_id from pg_temp.demo_map)',
      r.table_name, case when r.has_id then 'x.id' else 'null::uuid' end, r.table_name, r.parent_column
    );
  end loop;

  -- A spell a feature gives is not copied: the copied characters' own features give it again at the end.
  delete from pg_temp.demo_rows where tbl = 'character_spells' and data ->> 'granted_by_feature' is not null;

  insert into pg_temp.demo_map (old_id, new_id)
  select old_id, gen_random_uuid() from pg_temp.demo_rows where old_id is not null
  on conflict (old_id) do nothing;

  insert into pg_temp.demo_map (old_id, new_id) values (p_template, v_new_campaign), (v_template_owner, p_owner)
  on conflict (old_id) do nothing;

  select to_jsonb(c) into v_campaign from public.campaigns c where c.id = p_template;

  -- 2. Validate. The template becomes readable by every user who loads it, so
  --    it must not carry anyone else's identity or point into the author's
  --    other content. Both checks fail loudly, and publish_demo_version() runs
  --    this copy as a dry run, so a bad template is refused at publish time
  --    rather than discovered by the next new user.
  select count(*) into v_count
    from (select data from pg_temp.demo_rows union all select v_campaign) d
   cross join lateral regexp_matches(d.data::text, c_uuid, 'g') x
    join auth.users u on u.id = x[1]::uuid
   where not exists (select 1 from pg_temp.demo_map mm where mm.old_id = u.id);
  if v_count > 0 then
    raise exception 'The demo template references another account; remove its players and invites first';
  end if;

  -- A reference into a table the demo copies must be to a row the demo copies.
  select string_agg(distinct d.tbl || '.' || a.attname, ', ') into v_bad
    from pg_temp.demo_rows d
    join pg_class cl on cl.relname = d.tbl and cl.relnamespace = 'public'::regnamespace
    join pg_constraint con on con.conrelid = cl.oid and con.contype = 'f'
    join pg_class ref on ref.oid = con.confrelid and ref.relnamespace = 'public'::regnamespace
    join pg_attribute a on a.attrelid = cl.oid and a.attnum = any (con.conkey) and a.atttypid = 'uuid'::regtype
   where (ref.relname = 'campaigns'
          or ref.relname in (select table_name from private.demo_campaign_tables where copy))
     and d.data ->> a.attname is not null
     and not exists (select 1 from pg_temp.demo_map mm where mm.old_id = (d.data ->> a.attname)::uuid);
  if v_bad is not null then
    raise exception 'The demo template points at rows outside itself (%)', v_bad;
  end if;

  -- And a reference to a user-owned table the demo does not copy (a Scriptorium
  -- document, a tile pack) would hand the loader an id they cannot read.
  for r in
    select distinct cl.relname as tbl, a.attname as col, ref.relname as ref_tbl
      from pg_constraint con
      join pg_class cl on cl.oid = con.conrelid and cl.relnamespace = 'public'::regnamespace
      join pg_class ref on ref.oid = con.confrelid and ref.relnamespace = 'public'::regnamespace
      join pg_attribute a on a.attrelid = cl.oid and a.attnum = any (con.conkey) and a.atttypid = 'uuid'::regtype
     where con.contype = 'f'
       and cl.relname in (select table_name from private.demo_campaign_tables where copy)
       and ref.relname <> 'campaigns'
       and ref.relname not in (select table_name from private.demo_campaign_tables where copy)
       and exists (select 1 from pg_attribute ua
                    where ua.attrelid = ref.oid and ua.attname = 'user_id' and not ua.attisdropped)
  loop
    execute format(
      'select count(*) from pg_temp.demo_rows d join public.%I t on t.id = (d.data ->> %L)::uuid where d.tbl = %L and t.user_id is not null',
      r.ref_tbl, r.col, r.tbl
    ) into v_count;
    if v_count > 0 then
      raise exception 'The demo template points at its author''s own content outside the campaign (%.%)', r.tbl, r.col;
    end if;
  end loop;

  -- 3. Remap every copied row, and the campaign row, through the id map.
  update pg_temp.demo_rows d set new_id = mm.new_id
    from pg_temp.demo_map mm where mm.old_id = d.old_id;

  for r in select seq, data from pg_temp.demo_rows loop
    update pg_temp.demo_rows
       set data = private.remap_demo_ids(r.data::text, v_template_owner)::jsonb
     where seq = r.seq;
  end loop;

  v_campaign := private.remap_demo_ids(v_campaign::text, v_template_owner)::jsonb;
  v_location := v_campaign -> 'current_location_id';

  -- Stamp provenance, restart the clocks, and set the cycle-breaking columns
  -- aside to restore once every row exists.
  update pg_temp.demo_rows d
     set data = d.data
                || case when d.data ? 'demo_source' then jsonb_build_object('demo_source', p_version) else '{}'::jsonb end
                || case when d.data ? 'created_at' then jsonb_build_object('created_at', now()) else '{}'::jsonb end
                || case when d.data ? 'updated_at' then jsonb_build_object('updated_at', now()) else '{}'::jsonb end
   -- Every row, but a WHERE is still required: PostgREST sessions load
   -- pg_safeupdate, which rejects an UPDATE without one -- even on a temp table.
   where d.seq is not null;

  update pg_temp.demo_rows d
     set deferred = (select coalesce(jsonb_object_agg(col, d.data -> col), '{}'::jsonb)
                       from unnest(t.defer_columns) col
                      where d.data ->> col is not null),
         data = d.data || (select coalesce(jsonb_object_agg(col, null), '{}'::jsonb)
                             from unnest(t.defer_columns) col
                            where d.data ->> col is not null)
    from private.demo_campaign_tables t
   where t.table_name = d.tbl and cardinality(t.defer_columns) > 0;

  -- 4. The campaign row. Built from the template, minus everything that is the
  --    author's rather than the campaign's: the Spotify client, the
  --    iCal feed token (a capability URL), the template flags, and the AI
  --    choice. `ai_enabled` is the owner's consent under the AI Act (see
  --    context/compliance/ai-act.md §4) -- only the owner may give it, so the
  --    copy starts unchosen and asks its new owner, whatever the author picked.
  --    The picture provider choice goes with it. AI provenance on the content itself
  --    is copied verbatim: that marks what the content is, not who consented.
  v_campaign := v_campaign || jsonb_build_object(
    'id', v_new_campaign,
    'user_id', p_owner,
    'demo_template', false,
    'demo_version', null,
    'demo_source', p_version,
    'is_archived', false,
    'ical_token', gen_random_uuid(),
    'spotify_client_id', null,
    'ai_enabled', null,
    'image_provider', null,
    'current_location_id', null,
    'created_at', now(),
    'updated_at', now()
  );
  insert into public.campaigns
  select * from jsonb_populate_record(null::public.campaigns, v_campaign);

  -- The campaigns insert trigger enables the default sources; the template's
  -- own set is copied below instead.
  delete from public.campaign_enabled_sources where campaign_id = v_new_campaign;

  -- 5. Insert in passes until every row lands.
  loop
    v_progress := false;
    for r in
      select d.tbl,
             exists (select 1 from pg_constraint con
                      where con.contype = 'f'
                        and con.conrelid = format('public.%I', d.tbl)::regclass
                        and con.confrelid = con.conrelid) as self_ref
        from pg_temp.demo_rows d
       where not d.done
       group by d.tbl
       order by d.tbl
    loop
      -- The columns a row may be written with: never a generated column (world_links' from_id/to_id) or an identity
      -- column the table generates itself. `select x.*` wrote them too, and Postgres refuses that.
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
             string_agg('x.' || quote_ident(a.attname), ', ' order by a.attnum)
        into v_ins, v_sel
        from pg_attribute a
       where a.attrelid = format('public.%I', r.tbl)::regclass and a.attnum > 0 and not a.attisdropped
         and a.attgenerated = '' and a.attidentity <> 'a';
      begin
        execute format(
          'insert into public.%I (%s) select %s from pg_temp.demo_rows d cross join lateral jsonb_populate_record(null::public.%I, d.data) x where d.tbl = %L and not d.done',
          r.tbl, v_ins, v_sel, r.tbl, r.tbl
        );
        update pg_temp.demo_rows set done = true, err = null where tbl = r.tbl and not done;
        v_progress := true;
      exception when others then
        update pg_temp.demo_rows set err = sqlerrm where tbl = r.tbl and not done;
        -- A table that references itself cannot go in one statement when a
        -- child precedes its parent; take it a row at a time.
        if r.self_ref then
          for m in select seq, data from pg_temp.demo_rows where tbl = r.tbl and not done order by seq loop
            begin
              execute format(
                'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) x',
                r.tbl, v_ins, v_sel, r.tbl
              ) using m.data;
              update pg_temp.demo_rows set done = true, err = null where seq = m.seq;
              v_progress := true;
            exception when others then
              update pg_temp.demo_rows set err = sqlerrm where seq = m.seq;
            end;
          end loop;
        end if;
      end;
    end loop;

    exit when not exists (select 1 from pg_temp.demo_rows where not done);

    if not v_progress then
      raise exception 'The demo template could not be copied: %',
        (select string_agg(distinct tbl || ': ' || err, '; ') from pg_temp.demo_rows where not done);
    end if;
  end loop;

  -- 6. Restore the deferred references.
  for r in select tbl, new_id, deferred from pg_temp.demo_rows where deferred <> '{}'::jsonb loop
    select string_agg(format('%I = src.%I', k, k), ', ') into v_cols
      from jsonb_object_keys(r.deferred) k;
    execute format(
      'update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) src where t.id = $2',
      r.tbl, v_cols, r.tbl
    ) using r.deferred, r.new_id;
  end loop;

  -- 7. The embeddings, table to table. They hold nothing to remap but their
  --    parent's id, and routing 1,536-float vectors through jsonb and the text
  --    remap above was most of the copy's time: 7 to 14 seconds against the
  --    8-second statement timeout every logged-in request runs under (#917).
  for r in
    select d.table_name, d.parent_column
      from private.demo_campaign_tables d
     where d.tier = 2 and d.copy and private.is_demo_embedding_table(d.table_name)
     order by d.table_name
  loop
    execute format(
      'insert into public.%1$I (%2$I, embedding, embedding_model, source_hash) '
      'select mm.new_id, e.embedding, e.embedding_model, e.source_hash '
      'from public.%1$I e join pg_temp.demo_map mm on mm.old_id = e.%2$I',
      r.table_name, r.parent_column
    );
  end loop;

  -- 8. The Open Book (#1085), when the template has one: its settings and the author's per-entry choices, so a
  --    new user can open a book that is already laid out. Never its releases, and never public: the copy starts
  --    closed, with no release, unindexed, under an address of its own (the template's is unique and is the
  --    author's). Releasing it is the new owner's act. An entry choice about a row the copy left out is dropped.
  insert into public.open_books (campaign_id, slug, title, subtitle, cover_art, cover_image_url, leather, chapters,
                                 include_shared, allow_pdf, indexable, is_open, live_release_id)
  select v_new_campaign,
         'demo-' || left(replace(v_new_campaign::text, '-', ''), 12),
         b.title, b.subtitle, b.cover_art, b.cover_image_url, b.leather, b.chapters,
         b.include_shared, b.allow_pdf, false, false, null
    from public.open_books b
   where b.campaign_id = p_template;

  insert into public.open_book_entries (campaign_id, entity_type, entity_id, included)
  select v_new_campaign, e.entity_type, mm.new_id, e.included
    from public.open_book_entries e
    join pg_temp.demo_map mm on mm.old_id = e.entity_id
   where e.campaign_id = p_template
     and exists (select 1 from public.open_books b where b.campaign_id = v_new_campaign);

  if v_location is not null and v_location <> 'null'::jsonb then
    update public.campaigns set current_location_id = (v_location #>> '{}')::uuid where id = v_new_campaign;
  end if;

  perform set_config('grimoire.copying_campaign', 'off', true);

  -- The characters are whole now, so what their features give them can be read.
  perform private.try_sync_feature_spells(pm.id) from public.party_members pm where pm.campaign_id = v_new_campaign;
  perform set_config('grimoire.bypass_quota', 'off', true);

  return v_new_campaign;
end;
$function$;
