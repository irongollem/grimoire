-- #1292 PR 6a: the two tables whose audience was "NULL means everyone" take the audience value.
--
-- `discovered_monsters.visible_to` and `quest_beats.visible_to` were uuid[] where NULL read "the whole party", an
-- empty array "nobody" and a list "these characters". Every reader (client and SQL) re-derived the three cases from
-- the array, and "the party" could not be told apart from "everyone I named at the time". Each table now holds one
-- audience value:
--
--   audience         public.audience not null default 'party'     nobody | party | members
--   audience_members uuid[]          not null default '{}'        the named characters, only for 'members'
--   check ((audience = 'members') = (cardinality(audience_members) > 0))
--
-- 'party' is stored as itself, so a character who joins later, or whose player stays after the character falls, is
-- admitted without a write (#1292 decision 2: a fallen character's player keeps reading what the party was told).
--
-- The three questions CLAUDE.md asks before a column is added:
--   1. Where does this fact live today? In `visible_to` on these same two rows, and nowhere else. The latch tables'
--      `player_visible_to` is a different table's fact (PRs 6b-6d).
--   2. Why can no existing table hold it? It is a column on the row it describes, so no table is added. The enum is
--      the shared type the 15 latch tables take in 6b-6d, so the value is defined once.
--   3. What does it replace? `visible_to` on both tables, dropped here with every reader moved in this file. It is
--      dropped rather than kept beside the new pair so that a stale `= any (x.visible_to)` fails loudly.
--
-- Data. NULL becomes 'party', '{}' becomes 'nobody', any list becomes 'members' with that list. A list equal to the
-- whole current party stays 'members': a DM who ticked every box may have meant "these five", and a guess here would
-- widen who reads a row. `quest_beats.visibility` is the beat's stage and stays.
--
-- The rule. `private.in_audience(audience, members, member)` sits beside the boolean overload, which the latch
-- tables keep until PR 6d. Total: a null member (a seat-less account) reads nothing, whatever the audience. 'party'
-- admits any member it is handed; it does not itself check the member belongs to the row's campaign, because every
-- caller derives the member from `private.reader_of(campaign)` or from `party_members` rows of the row's own
-- campaign (`log_reveals` recipients, the handout's `p_members`), so a member of another campaign never arrives.
--
-- Ring triggers and `live_sync_registry` are unchanged: no table is added.

create type public.audience as enum ('nobody', 'party', 'members');

alter table public.discovered_monsters
  add column audience public.audience not null default 'party',
  add column audience_members uuid[] not null default '{}';
alter table public.quest_beats
  add column audience public.audience not null default 'party',
  add column audience_members uuid[] not null default '{}';

-- The mapping changes no one's row as far as the app is concerned: keep updated_at (an editor's optimistic lock)
-- and the rings out of it. NULL rows already hold the default and are not touched.
alter table public.discovered_monsters disable trigger user;
alter table public.quest_beats disable trigger user;

update public.discovered_monsters
   set audience = case when cardinality(visible_to) = 0 then 'nobody'::public.audience else 'members'::public.audience end,
       audience_members = case when cardinality(visible_to) = 0 then '{}'::uuid[] else visible_to end
 where visible_to is not null;
update public.quest_beats
   set audience = case when cardinality(visible_to) = 0 then 'nobody'::public.audience else 'members'::public.audience end,
       audience_members = case when cardinality(visible_to) = 0 then '{}'::uuid[] else visible_to end
 where visible_to is not null;

alter table public.discovered_monsters enable trigger user;
alter table public.quest_beats enable trigger user;

alter table public.discovered_monsters
  add constraint discovered_monsters_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.quest_beats
  add constraint quest_beats_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));

-- Everything that named the old column goes before the column does.
drop policy discovered_monsters_select on public.discovered_monsters;
drop trigger discovered_monsters_record_reveals on public.discovered_monsters;
drop trigger quest_beats_record_reveals on public.quest_beats;
drop trigger quest_beats_first_seen_announcement on public.quest_beats;

alter table public.discovered_monsters drop column visible_to;
alter table public.quest_beats drop column visible_to;

-- ── The rule ──────────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.in_audience(p_audience public.audience, p_members uuid[], p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    case p_audience
      when 'party' then p_member is not null
      when 'members' then p_member = any (p_members)
      else false
    end, false)
$function$;

-- ── beat_seen_by: the stage and the audience ──────────────────────────────────────────────────────────────────
DROP FUNCTION private.beat_seen_by(text, uuid[], uuid);
CREATE OR REPLACE FUNCTION private.beat_seen_by(p_visibility text, p_audience public.audience, p_audience_members uuid[], p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- Total: no member (a seat-less account) sees nothing.
  select p_visibility <> 'hidden' and p_member is not null
     and private.in_audience(p_audience, p_audience_members, p_member);
$function$;

-- ── The policy ────────────────────────────────────────────────────────────────────────────────────────────────
create policy discovered_monsters_select on public.discovered_monsters for select using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(audience, audience_members, private.reader_of(campaign_id))));

-- ── Readers and writers, each restated whole from its newest definition ──────────────────────────────────────
CREATE OR REPLACE FUNCTION private.record_discovery_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.in_audience(new.audience, new.audience_members, pm.id)),
    p_discovered_monster_id => new.id);
  return null;
end;
$function$;


CREATE OR REPLACE FUNCTION private.record_quest_beat_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.campaign_id is null or new.visibility = 'hidden' then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.beat_seen_by(new.visibility, new.audience, new.audience_members, pm.id)),
    p_quest_beat_id => new.id);
  return null;
end;
$function$;


CREATE OR REPLACE FUNCTION private.quest_shown_to(p_quest_id uuid, p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.quest_beats b
     where b.quest_id = p_quest_id and private.beat_seen_by(b.visibility, b.audience, b.audience_members, p_member)
  );
$function$;


CREATE OR REPLACE FUNCTION private.is_objective_player_visible(p_objective_id uuid, p_quest_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
      from public.quests q
     where q.id = p_quest_id
       and private.reader_of(q.campaign_id) is not null
       and case
         when exists (
           select 1 from public.quest_consequences c
            where c.target_objective_id = p_objective_id and c.action = 'raise' and c.on_beat_id is not null
         ) then exists (
           select 1 from public.quest_consequences c
             join public.quest_beats b on b.id = c.on_beat_id
            where c.target_objective_id = p_objective_id and c.action = 'raise'
              and private.beat_seen_by(b.visibility, b.audience, b.audience_members, private.reader_of(q.campaign_id))
         )
         else private.quest_shown_to(q.id, private.reader_of(q.campaign_id))
       end
  );
$function$;


CREATE OR REPLACE FUNCTION public.get_player_discoveries(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF discovered_monsters
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reader uuid;
begin
  if not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  return query
    select dm.*
      from public.discovered_monsters dm
     where dm.campaign_id = p_campaign_id
       and private.in_audience(dm.audience, dm.audience_members, v_reader)
     order by dm.discovered_at desc;
end;
$function$;


CREATE OR REPLACE FUNCTION public.get_player_visible_monsters(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF monsters
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

declare
  v_reader uuid := private.reader_of(p_campaign_id, p_play_as_member_id);
begin
  return query
  with discovered as (
    select dm.monster_id,
           bool_or(dm.reveal_stats) as reveal_stats
    from discovered_monsters dm
    where dm.campaign_id = p_campaign_id
      and dm.monster_id is not null
      and private.in_audience(dm.audience, dm.audience_members, v_reader)
    group by dm.monster_id
  ),
  pinned as (
    select pf.monster_id
    from pinned_forms pf
    where pf.campaign_id = p_campaign_id
      and pf.monster_id is not null
      and pf.party_member_id = v_reader
  ),
  visible as (
    select monster_id, bool_or(reveal_stats) as reveal_stats
    from (
      select monster_id, reveal_stats from discovered
      union all
      select monster_id, true as reveal_stats from pinned
    ) u
    group by monster_id
  )
  select
    m.id,
    m.user_id,
    m.name,
    m.monster_type,
    m.size,
    m.alignment,
    m.habitat,
    m.source,
    m.tags,
    case when v.reveal_stats then m.stat_block - 'tactics' else null::jsonb end,  -- stat_block gated by reveal_stats, never the DM's tactics
    null::text,                                                       -- notes (DM-only)
    m.created_at,
    m.updated_at,
    m.image_url,
    null::text,                                                       -- description (DM-only)
    m.portrait_focal_point,
    m.open5e_import,
    m.source_title,
    m.source_url,
    null::uuid,                                                       -- lair_location_id (DM-only)
    m.ruleset,
    m.conceptual_key,
    m.source_document_key,
    m.source_record_key,
    m.source_revision,
    m.source_license,
    m.provenance,
    m.ai_provenance,
    null::uuid,                                                       -- campaign_id (DM-only scope)
    null::text,                                                       -- demo_source (#912): a quota marker, nothing for players
    m.cutout_url                                                      -- cutout_url (#917): same art as image_url
  from monsters m
  join visible v on v.monster_id = m.id
  where private.is_campaign_member(p_campaign_id);
end;
$function$;


CREATE OR REPLACE FUNCTION public.get_player_visible_quest_beats(p_campaign_id uuid, p_quest_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, quest_id uuid, campaign_id uuid, visibility text, kind text, presentation_hint text, player_text text, story_order integer, attachments jsonb, visits jsonb, updated_at timestamp with time zone, staged_at_location_id uuid, thread_id uuid, thread_label text, is_current boolean, payoff jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$

declare
  v_member uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- The reader: the seat, or the character a DM plays (reader_of refuses a non-DM that names one, and a character of
  -- another campaign).
  v_member := private.reader_of(p_campaign_id, p_play_as_member_id);

  return query
  with recursive scoped as (
    select b.id, b.quest_id, b.is_improvised, b.kind
    from public.quest_beats b
    join public.quests q on q.id = b.quest_id and q.campaign_id = b.campaign_id
    where b.campaign_id = p_campaign_id
      and (p_quest_id is null or b.quest_id = p_quest_id)
      and private.quest_shown_to(b.quest_id, v_member)
  ),
  roots as (
    select s.id
    from scoped s
    where not exists (
        select 1 from public.quest_beat_edges e where e.target_beat_id = s.id
      )
      and not s.is_improvised
      and s.kind is distinct from 'archived'
  ),
  walk as (
    select r.id as beat_id, 0 as depth, array[r.id] as seen
    from roots r
    union all
    select e.target_beat_id, w.depth + 1, w.seen || e.target_beat_id
    from walk w
    join public.quest_beat_edges e on e.source_beat_id = w.beat_id
    where not (e.target_beat_id = any(w.seen))
  ),
  depths as (
    select w.beat_id, max(w.depth) as depth
    from walk w
    group by w.beat_id
  ),

  -- ── Which thread a beat belongs to, on the player's side ─────────────────
  --
  -- Every quest has a "Main" thread from the day it is created (the
  -- create_quest_main_thread trigger), used both as the fallback and as the
  -- column a thread folds into until it has said something the party heard.
  main_threads as (
    select t.quest_id, t.id as main_thread_id
    from public.quest_threads t
    where t.campaign_id = p_campaign_id
      and (p_quest_id is null or t.quest_id = p_quest_id)
      and t.label = 'Main'
  ),
  -- The thread that actually walked into a beat, first. Asserts count — a
  -- beat recorded as already played is a real arrival. `seq`, not
  -- `created_at`: two transitions in one transaction share a timestamp.
  first_visit_thread as (
    select distinct on (tr.to_quest_id, tr.to_beat_id)
      tr.to_quest_id as quest_id, tr.to_beat_id as beat_id, tr.thread_id
    from public.quest_beat_transitions tr
    where tr.campaign_id = p_campaign_id
      and tr.thread_id is not null
      and tr.to_beat_id is not null
      and (p_quest_id is null or tr.to_quest_id = p_quest_id)
    order by tr.to_quest_id, tr.to_beat_id, tr.seq asc
  ),
  -- For a beat nobody has visited yet (revealed early, or rumoured ahead of
  -- the party), whichever live cursor can still reach it forward claims it.
  -- A waiting thread can still reach beyond its converge point; a closed or
  -- merged one reaches nowhere new.
  live_cursors as (
    select s.quest_id, s.thread_id, s.current_beat_id
    from public.quest_runtime_state s
    join public.quest_threads t on t.id = s.thread_id
    where s.campaign_id = p_campaign_id
      and (p_quest_id is null or s.quest_id = p_quest_id)
      and s.current_beat_id is not null
      and t.status in ('live', 'waiting')
  ),
  reach as (
    select lc.quest_id, lc.thread_id, lc.current_beat_id as beat_id, array[lc.current_beat_id] as seen
    from live_cursors lc
    union all
    select r.quest_id, r.thread_id, e.target_beat_id, r.seen || e.target_beat_id
    from reach r
    join public.quest_beat_edges e
      on e.source_beat_id = r.beat_id and e.quest_id = r.quest_id
    where not (e.target_beat_id = any(r.seen))
  ),
  -- Two live threads reaching the same beat: the senior one (oldest, Main
  -- when it qualifies) wins — deterministic, and keeps a foreshadowed beat
  -- out of a thread that only glimpses it from a spur.
  forward_thread as (
    select distinct on (r.quest_id, r.beat_id)
      r.quest_id, r.beat_id, r.thread_id
    from reach r
    join public.quest_threads t on t.id = r.thread_id
    order by r.quest_id, r.beat_id, t.created_at asc, t.id asc
  ),
  raw_assign as (
    select
      b.id as beat_id, b.quest_id,
      coalesce(fv.thread_id, ft.thread_id, mt.main_thread_id) as raw_thread_id
    from public.quest_beats b
    join scoped s on s.id = b.id
    left join first_visit_thread fv on fv.quest_id = b.quest_id and fv.beat_id = b.id
    left join forward_thread ft on ft.quest_id = b.quest_id and ft.beat_id = b.id
    left join main_threads mt on mt.quest_id = b.quest_id
    where private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member)
  ),
  -- A thread earns its own column once at least one beat assigned to it is
  -- revealed. All rumour or hidden means a layer opened in secret: it stays
  -- folded into Main until it says something the party has heard.
  earned_threads as (
    select distinct ra.quest_id, ra.raw_thread_id
    from raw_assign ra
    join public.quest_beats b on b.id = ra.beat_id
    where b.visibility = 'revealed' and private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member) and ra.raw_thread_id is not null
  ),
  assign as (
    select
      ra.beat_id,
      case when et.raw_thread_id is not null then ra.raw_thread_id else mt.main_thread_id end as thread_id
    from raw_assign ra
    left join earned_threads et on et.quest_id = ra.quest_id and et.raw_thread_id = ra.raw_thread_id
    left join main_threads mt on mt.quest_id = ra.quest_id
  )

  select
    b.id,
    b.quest_id,
    b.campaign_id,
    b.visibility,
    b.kind,
    b.presentation_hint,
    -- The one change in this version: the text passes the secret-block strip.
    private.withhold_secret_blocks(case b.visibility when 'rumored' then b.rumor_text when 'revealed' then b.reveal_text end),
    coalesce(d.depth, 1000000)::integer,
    case when b.visibility = 'revealed' then coalesce((
      select jsonb_agg(safe.summary order by safe.sort_order, safe.created_at, safe.attachment_id)
      from (
        select a.id attachment_id, a.sort_order, a.created_at,
          jsonb_strip_nulls(jsonb_build_object(
            'attachment_id', a.id, 'type', qr.ref_type, 'ref_id', qr.ref_id,
            'role', nullif(a.role, '')
          )) summary
        from public.quest_beat_attachments a
        join public.quest_refs qr on qr.quest_id = a.quest_id and qr.is_player_visible and (
          (a.attachment_type = 'quest_ref' and qr.id::text = a.ref_id)
          or (a.attachment_type in ('encounter', 'npc', 'faction', 'item', 'monster')
            and qr.ref_type = a.attachment_type
            and qr.ref_id::text = a.ref_id)
        )
        where a.beat_id = b.id
      ) safe
    ), '[]'::jsonb) else '[]'::jsonb end,
    coalesce((
      select jsonb_agg(jsonb_build_object('visit_id', t.id, 'visited_at', t.created_at) order by t.created_at, t.id)
      from public.quest_beat_transitions t
      where t.campaign_id = b.campaign_id and t.to_quest_id = b.quest_id and t.to_beat_id = b.id
    ), '[]'::jsonb),
    b.updated_at,
    case when b.visibility = 'revealed' then b.staged_at_location_id end,
    a.thread_id,
    th.label,
    exists (
      select 1
      from public.quest_runtime_state s2
      join public.quest_threads t2 on t2.id = s2.thread_id
      where s2.campaign_id = b.campaign_id
        and s2.quest_id = b.quest_id
        and s2.current_beat_id = b.id
        and t2.status in ('live', 'waiting')
    ),
    case when b.visibility = 'revealed' then coalesce((
      select jsonb_agg(entry.item order by entry.item_group, entry.sort_at, entry.tiebreak)
      from (
        -- Knowledge the party learned here: journal entries a grant_knowledge
        -- rule wrote from an event on one of this beat's arrival transitions.
        select 1 as item_group, ev.created_at as sort_at, ev.id as tiebreak,
          jsonb_build_object('kind', 'knowledge', 'text', pje.content) as item
        from public.quest_consequence_events ev
        join public.quest_beat_transitions trx on trx.id = ev.transition_id
        join public.player_journal_entries pje on pje.id = ev.journal_entry_id
        where trx.campaign_id = b.campaign_id
          and trx.to_quest_id = b.quest_id
          and trx.to_beat_id = b.id
          and ev.journal_entry_id is not null

        union all

        -- Loot dispatched from this beat. Only dispatched rows: loot still
        -- held is DM prep, not yet part of the party's story. The delivery
        -- ladder collapses to the two states a player acts on.
        select 2, l.dispatched_at, l.id,
          jsonb_build_object(
            'kind', 'loot',
            'label', coalesce(nullif(l.label, ''), i.name, li.name, l.payload ->> 'loot_table_name', 'Loot'),
            'state', computed.state,
            'claimed_by', case when computed.state = 'claimed' then computed.claimed_by else null end,
            'message_id', l.dispatch_message_id
          )
        from public.loot_placements l
        left join public.items i on i.id = l.item_id
        left join public.library_items li on li.id = l.library_item_id
        left join public.campaign_messages m on m.id = l.dispatch_message_id
        cross join lateral (
          select
            case
              when m.id is null then 'claimed'
              when l.kind = 'item' and coalesce((m.metadata ->> 'quantity_remaining')::integer, l.quantity) <= 0 then 'claimed'
              when l.kind = 'currency' and m.metadata ->> 'claimed_by_user_id' is not null then 'claimed'
              when l.kind = 'loot_chest' and jsonb_array_length(coalesce(m.metadata -> 'claims', '[]'::jsonb)) >= coalesce((m.metadata ->> 'claims_total')::integer, 0) then 'claimed'
              else 'claimable'
            end as state,
            case
              when l.kind = 'currency' then m.metadata ->> 'claimed_by_name'
              else (
                select string_agg(distinct coalesce(claim ->> 'name', claim ->> 'claimed_by_name'), ', ')
                from jsonb_array_elements(coalesce(m.metadata -> 'claims', '[]'::jsonb)) claim
              )
            end as claimed_by
        ) computed
        where l.beat_id = b.id and l.dispatched_at is not null
      ) entry
    ), '[]'::jsonb) else '[]'::jsonb end
  from public.quest_beats b
  join scoped s on s.id = b.id
  left join depths d on d.beat_id = b.id
  left join assign a on a.beat_id = b.id
  left join public.quest_threads th on th.id = a.thread_id
  where private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member)
  order by 8, b.canvas_x, b.created_at, b.id;
end;
$function$;


CREATE OR REPLACE FUNCTION public.get_my_unread(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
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
  if not exists (select 1 from public.campaign_members cm where cm.campaign_id = p_campaign_id and cm.user_id = v_uid) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- The reader: the seat, or the character a DM plays (reader_of refuses a non-DM that names one, and a character of
  -- another campaign). What is news to it depends on when the caretaker's player took the seat and whether they own
  -- the character, which only this read needs, so it stays here.
  v_member := private.reader_of(p_campaign_id, p_play_as_member_id);
  if p_play_as_member_id is not null then
    v_owner := true;
  else
    select cm.seated_at, coalesce(pm.owner_user_id = v_uid, false)
      into v_seated, v_owner
      from public.campaign_members cm
      join public.party_members pm on pm.id = cm.party_member_id
     where cm.campaign_id = p_campaign_id and cm.user_id = v_uid
     limit 1;
  end if;
  if v_member is null then
    return;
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
       and private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member)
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
       and private.in_audience(dm.audience, dm.audience_members, v_member)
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


CREATE OR REPLACE FUNCTION private.apply_handout_reveals(p_campaign_id uuid, p_content text, p_members uuid[], p_dry_run boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_doc jsonb;
  v_attrs jsonb;
  v_reveal jsonb;
  v_type text;
  v_uuid uuid;
  v_off boolean;
  v_fields text[];
  v_new_fields text[];
  v_new_to uuid[];
  v_owner uuid;
  v_name text;
  v_flag boolean;
  v_revealed jsonb := '[]'::jsonb;
  v_withheld jsonb := '[]'::jsonb;
  r_npc record;
  r_loc record;
  r_quest record;
  r_disc record;
  r_shared record;
begin
  if p_members is null or cardinality(p_members) = 0 then
    return jsonb_build_object('revealed', v_revealed, 'withheld', v_withheld);
  end if;

  v_doc := coalesce(nullif(p_content, '')::jsonb, '{}'::jsonb);
  select c.user_id into v_owner from public.campaigns c where c.id = p_campaign_id;

  -- Document order, each embed node once (the result is collapsed to one line
  -- per entity after the loop): the share dialog lists what it reveals in the
  -- order the DM reads it on the page.
  for v_attrs in
    select t.attrs
      from (select e -> 'attrs' as attrs, min(ord) as first_at
              from jsonb_path_query(v_doc, 'strict $.**') with ordinality as q(e, ord)
             where jsonb_typeof(e) = 'object' and e ->> 'type' = 'entityEmbed'
             group by e -> 'attrs') t
     order by t.first_at
  loop
    v_type := v_attrs ->> 'entityType';
    v_reveal := case when jsonb_typeof(v_attrs -> 'reveal') = 'object' then v_attrs -> 'reveal' end;
    -- jsonb comparisons, never ::boolean casts: a malformed value in the
    -- document must reveal less, not abort a quest's Advance mid-transition.
    v_off := v_reveal -> 'off' = 'true'::jsonb;
    v_off := coalesce(v_off, false);
    -- A library monster's id is text; anything else is a uuid or nothing.
    -- (private.try_uuid exists but is closed to clients, and this runs as one.)
    begin
      v_uuid := (v_attrs ->> 'entityId')::uuid;
    exception when invalid_text_representation then
      v_uuid := null;
    end;

    -- ── npc: who (player_visible_to) and what (player_visible_fields) ──
    if v_type = 'npc' then
      select n.id, n.name, n.player_visible_to, n.player_visible_fields, n.disguise_name, n.is_revealed
        into r_npc
        from public.npcs n
       where n.id = v_uuid and n.campaign_id = p_campaign_id;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if v_reveal ? 'fields' and jsonb_typeof(v_reveal -> 'fields') = 'array' then
        select coalesce(array_agg(f), '{}') into v_fields
          from jsonb_array_elements_text(v_reveal -> 'fields') f
         where f in ('name', 'portrait', 'race', 'occupation', 'location');
      else
        v_fields := array['name']
          || case when v_attrs -> 'showArt' is distinct from 'false'::jsonb then array['portrait'] else '{}'::text[] end;
      end if;

      -- No fields is no reveal (effectiveEmbedReveal says the same): sharing
      -- an NPC with nothing of it visible would only add an invisible entry.
      if v_off or cardinality(v_fields) = 0 then
        if not (r_npc.player_visible_to @> p_members) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_npc.id, 'name', r_npc.name, 'reason', 'not_revealed');
        end if;
        continue;
      end if;

      v_new_fields := array(select distinct x from unnest(r_npc.player_visible_fields || v_fields) x order by 1);
      v_new_to := array(select distinct x from unnest(r_npc.player_visible_to || p_members) x);

      if not (r_npc.player_visible_fields @> v_fields and r_npc.player_visible_to @> p_members) then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', r_npc.id, 'name', r_npc.name, 'fields', to_jsonb(v_fields),
          -- A disguised NPC is revealed as its cover: the projection shows the
          -- disguise until the DM unmasks it, so say so before the DM confirms.
          'seen_as', case when r_npc.disguise_name is not null and not r_npc.is_revealed then r_npc.disguise_name end);
        if not p_dry_run then
          update public.npcs
             set player_visible_to = v_new_to, player_visible_fields = v_new_fields
           where id = r_npc.id;
        end if;
      end if;

    -- ── location: shared, and optionally its description ──
    elsif v_type = 'location' then
      select l.id, l.name, l.player_visible_to, l.is_description_shared
        into r_loc
        from public.locations l
       where l.id = v_uuid and l.campaign_id = p_campaign_id;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if v_off then
        if not (r_loc.player_visible_to @> p_members) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_loc.id, 'name', r_loc.name, 'reason', 'not_revealed');
        end if;
        continue;
      end if;
      v_flag := coalesce(v_reveal -> 'description' = 'true'::jsonb, false);
      if not (r_loc.player_visible_to @> p_members) or (v_flag and not r_loc.is_description_shared) then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', r_loc.id, 'name', r_loc.name, 'description', v_flag);
        if not p_dry_run then
          update public.locations
             set player_visible_to = array(select distinct x from unnest(player_visible_to || p_members) x),
                 is_description_shared = is_description_shared or v_flag
           where id = r_loc.id;
        end if;
      end if;

    -- ── quest: a handout can start one ──
    -- What unlock_quest does (undiscovered -> active, a hidden entry beat
    -- becomes its rumour), plus the recipients, which unlock_quest alone never
    -- adds: a quest nobody may see is not one the party has heard of.
    elsif v_type = 'quest' then
      select q.id, q.title, q.status, q.entry_beat_id
        into r_quest
        from public.quests q
       where q.id = v_uuid and q.campaign_id = p_campaign_id;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if v_off then
        if not private.quest_shown_to_all(r_quest.id, p_members) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_quest.id, 'name', r_quest.title, 'reason', 'not_revealed');
        end if;
        continue;
      end if;
      if not private.quest_shown_to_all(r_quest.id, p_members) or r_quest.status = 'undiscovered' then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', r_quest.id, 'name', r_quest.title,
          'starts', r_quest.status = 'undiscovered');
        if not p_dry_run then
          perform private.reveal_quest(p_campaign_id, r_quest.id, p_members);
        end if;
      end if;

    -- ── monster: discovered, optionally with its stats ──
    elsif v_type = 'monster' then
      if v_uuid is not null then
        select m.name into v_name
          from public.monsters m
         where m.id = v_uuid
           and (m.campaign_id = p_campaign_id or (m.campaign_id is null and m.user_id = v_owner));
      else
        select lm.name into v_name from public.library_monsters lm where lm.id = v_attrs ->> 'entityId';
      end if;
      if v_name is null then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;

      select d.id, d.audience, d.audience_members, d.reveal_stats into r_disc
        from public.discovered_monsters d
       where d.campaign_id = p_campaign_id
         and (case when v_uuid is not null then d.monster_id = v_uuid
                   else d.library_monster_id = v_attrs ->> 'entityId' end);

      if v_off then
        if r_disc.id is null or not coalesce((select bool_and(private.in_audience(r_disc.audience, r_disc.audience_members, m)) from unnest(p_members) m), true) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'name', v_name, 'reason', 'not_revealed');
        end if;
        continue;
      end if;

      v_flag := coalesce(v_reveal -> 'stats' = 'true'::jsonb, false);
      -- 'Already told' is asked of the one rule, per recipient: a party-wide discovery has told them all.
      if r_disc.id is null
         or not coalesce((select bool_and(private.in_audience(r_disc.audience, r_disc.audience_members, m)) from unnest(p_members) m), true)
         or (v_flag and not r_disc.reveal_stats) then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', v_attrs ->> 'entityId', 'name', v_name, 'stats', v_flag);
        if not p_dry_run then
          if r_disc.id is null then
            insert into public.discovered_monsters (campaign_id, monster_id, library_monster_id, audience, audience_members, reveal_stats)
            values (p_campaign_id, v_uuid,
                    case when v_uuid is null then v_attrs ->> 'entityId' end,
                    'members', p_members, v_flag);
          else
            update public.discovered_monsters
               set audience = case when audience = 'party' then 'party'::public.audience else 'members'::public.audience end,
                   audience_members = case when audience = 'party' then '{}'::uuid[]
                                           else array(select distinct x from unnest(audience_members || p_members) x) end,
                   reveal_stats = reveal_stats or v_flag
             where id = r_disc.id;
          end if;
        end if;
      end if;

    -- ── deity, faction: shared with the recipients, as a place is ──
    -- No sub-options: a player reads a shared deity's row directly and a shared
    -- faction through get_player_visible_factions, both keyed on
    -- player_visible_to alone. A faction row may have no campaign; one outside
    -- this campaign is never touched.
    elsif v_type in ('deity', 'faction') then
      if v_type = 'deity' then
        select d.id, d.name, d.player_visible_to into r_shared
          from public.deities d
         where d.id = v_uuid and d.campaign_id = p_campaign_id;
      else
        select f.id, f.name, f.player_visible_to into r_shared
          from public.factions f
         where f.id = v_uuid and f.campaign_id = p_campaign_id;
      end if;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if r_shared.player_visible_to @> p_members then
        continue;
      end if;
      if v_off then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_shared.id, 'name', r_shared.name, 'reason', 'not_revealed');
        continue;
      end if;
      v_revealed := v_revealed || jsonb_build_object('type', v_type, 'id', r_shared.id, 'name', r_shared.name);
      if not p_dry_run then
        if v_type = 'deity' then
          update public.deities
             set player_visible_to = array(select distinct x from unnest(player_visible_to || p_members) x)
           where id = r_shared.id;
        else
          update public.factions
             set player_visible_to = array(select distinct x from unnest(player_visible_to || p_members) x)
           where id = r_shared.id;
        end if;
      end if;

    -- ── item: never revealed by paper; the party sees it once it has it ──
    elsif v_type = 'item' then
      select i.name into v_name from public.items i where i.id = v_uuid;
      v_withheld := v_withheld || jsonb_build_object(
        'type', v_type, 'id', v_attrs ->> 'entityId', 'name', v_name, 'reason', 'found_only');
    end if;
    -- spell, species, subclass: rules text a campaign's players can already
    -- read; nothing to reveal.
  end loop;

  -- One line per entity. The loop above runs once per embed node (each has its
  -- own blockId in attrs), so an NPC linked twice would otherwise be listed
  -- twice: duplicate rows in the share dialog and a doubled pending count.
  -- An entity some other embed of it reveals is not also "withheld".
  v_revealed := (
    select coalesce(jsonb_agg(s.x order by s.o), '[]'::jsonb)
      from (select distinct on (t.x ->> 'type', t.x ->> 'id') t.x, t.o
              from jsonb_array_elements(v_revealed) with ordinality t(x, o)
             order by t.x ->> 'type', t.x ->> 'id', t.o) s);
  v_withheld := (
    select coalesce(jsonb_agg(s.x order by s.o), '[]'::jsonb)
      from (select distinct on (t.x ->> 'type', t.x ->> 'id') t.x, t.o
              from jsonb_array_elements(v_withheld) with ordinality t(x, o)
             where not exists (
               select 1 from jsonb_array_elements(v_revealed) r
                where r ->> 'type' = t.x ->> 'type' and r ->> 'id' = t.x ->> 'id')
             order by t.x ->> 'type', t.x ->> 'id', t.o) s);

  return jsonb_build_object('revealed', v_revealed, 'withheld', v_withheld);
end;
$function$;


CREATE OR REPLACE FUNCTION private.quest_first_seen_announcement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_quest public.quests%rowtype;
begin
  -- Only a beat the whole party sees is told to the whole table.
  if new.visibility = 'hidden' or new.audience <> 'party'
     or (old.visibility <> 'hidden' and old.audience = 'party')
     or exists (select 1 from public.quest_beats b
                 where b.quest_id = new.quest_id and b.id <> new.id
                   and b.visibility <> 'hidden' and b.audience = 'party') then
    return null;
  end if;
  select * into v_quest from public.quests where id = new.quest_id;
  if found then
    insert into public.campaign_messages (campaign_id, user_id, recipient_user_id, sender_name, message, type, metadata)
    values (v_quest.campaign_id, v_quest.user_id, null, null,
            '📋 Quest shared: "' || coalesce(nullif(btrim(v_quest.title), ''), 'Untitled Quest') || '"', 'system',
            jsonb_build_object('entity_type', 'quest', 'entity_id', v_quest.id));
  end if;
  return null;
end;
$function$;


CREATE OR REPLACE FUNCTION private.reveal_quest(p_campaign_id uuid, p_quest_id uuid, p_members uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- The beat first: activating the quest fires quests_active_rumors_entry,
  -- which would show a still-hidden entry beat to the whole party before the
  -- members could be named.
  update public.quest_beats b
     set visibility = case when b.visibility = 'hidden' then 'rumored' else b.visibility end,
         -- p_members null is the whole party; a hidden beat takes exactly the members; a beat the party already sees
         -- stays the party's; otherwise the members are added to those it was shown to.
         audience = case when p_members is null or (b.visibility <> 'hidden' and b.audience = 'party') then 'party'::public.audience
                         when cardinality(p_members) > 0
                              or (b.visibility <> 'hidden' and cardinality(b.audience_members) > 0) then 'members'::public.audience
                         else 'nobody'::public.audience end,
         audience_members = case when p_members is null or (b.visibility <> 'hidden' and b.audience = 'party') then '{}'::uuid[]
                                when b.visibility = 'hidden' then p_members
                                else array(select distinct x from unnest(b.audience_members || p_members) x) end
    from public.quests q
   where q.id = p_quest_id and q.campaign_id = p_campaign_id and b.id = q.entry_beat_id;
  update public.quests
     set status = 'active'::quest_status_enum
   where id = p_quest_id and campaign_id = p_campaign_id and status = 'undiscovered';
end;
$function$;


create trigger discovered_monsters_record_reveals
  after insert or update of audience, audience_members on public.discovered_monsters
  for each row execute function private.record_discovery_reveals();
create trigger quest_beats_record_reveals
  after insert or update of visibility, audience, audience_members on public.quest_beats
  for each row execute function private.record_quest_beat_reveals();
create trigger quest_beats_first_seen_announcement
  after update of visibility, audience, audience_members on public.quest_beats
  for each row execute function private.quest_first_seen_announcement();
