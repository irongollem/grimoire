-- A session's recap is named by the session (#1437; maintainer's decision, 13 Dec 2026).
--
-- notes.session_id carried two meanings: "written during this session" and "this session's recap / chronicle
-- entry" (#1226), so a second note on a session could be seen nowhere. session_id keeps the first meaning, any
-- number of notes may carry it, and the second gets its own pointer.
--
-- 1. Where does the fact live today? Nowhere of its own: it is read as "the first note with this session_id".
-- 2. Why no existing column? One recap per session, so it belongs on the session's row; a flag on notes could
--    name two.
-- 3. What does it replace? That first-match read, in every reader (moved in the same change).
--
-- Production on 13 Dec: 23 sessions with a note, none with two, so the fill is one to one. Where another
-- environment has several, the earliest written is taken.

alter table public.campaign_sessions
  add column recap_note_id uuid references public.notes(id) on delete set null;

comment on column public.campaign_sessions.recap_note_id is
  'The session''s own note: its recap and chronicle entry. notes.session_id only says a note was written during a session.';

-- Serves the foreign key, and holds a note to being one session's recap.
create unique index campaign_sessions_recap_note_id_key
  on public.campaign_sessions (recap_note_id) where recap_note_id is not null;

update public.campaign_sessions s
   set recap_note_id = n.id
  from (select distinct on (n.session_id) n.session_id, n.id
          from public.notes n
          join public.campaign_sessions c on c.id = n.session_id and c.campaign_id = n.campaign_id
         order by n.session_id, n.created_at, n.id) n
 where s.id = n.session_id;

create trigger zz_same_campaign_refs
  before insert or update of recap_note_id, campaign_id on public.campaign_sessions
  for each row execute function private.enforce_same_campaign_refs('recap_note_id', 'notes', 'owned');

-- A note moved off its session stops being that session's recap; there is no other way to say "not the recap".
-- Definer, because who may move a note and who may update a session differ: its owner may take it out of the
-- campaign after losing the DM seat (notes' update policy), and RLS would then skip the pointer without a word. It
-- only ever clears a pointer to the very row whose update the caller was just allowed.
create function private.unset_recap_on_note_move() returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $$
begin
  update public.campaign_sessions
     set recap_note_id = null
   where recap_note_id = new.id
     and id is distinct from new.session_id;
  return null;
end;
$$;

revoke execute on function private.unset_recap_on_note_move() from public, anon, authenticated;

create trigger notes_unset_recap
  after update of session_id on public.notes
  for each row when (old.session_id is distinct from new.session_id)
  execute function private.unset_recap_on_note_move();

-- The demo copy inserts sessions before notes, so the pointer is set after both exist.
update private.demo_campaign_tables
   set defer_columns = array_append(defer_columns, 'recap_note_id')
 where table_name = 'campaign_sessions';

create or replace function public.merge_campaign_sessions(p_keep uuid, p_absorb uuid) RETURNS public.campaign_sessions
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $$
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
         -- The kept session's recap stands; the absorbed one fills a gap. The other stays linked by session_id.
         recap_note_id = coalesce(v_keep.recap_note_id, v_absorb.recap_note_id),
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
