-- "New for you" for DM notes, Chronicle entries, puzzles and quests (#1292 PR 4b).
--
-- Each was "new" when it was edited after the player last read it, so any DM edit lit it again (the maintainer: "new"
-- means newly revealed). They join the reveals log: a note or puzzle is revealed when its audience widens; a quest
-- when one of its beats is newly shown (a newly shown beat makes its quest news again, the maintainer's call).
--
-- One Fact, One Place: three typed columns on `reveals`, the table built to take more kinds. What they replace is the
-- `updated_at` rule for these kinds, in the client.

-- ── 1. The columns ───────────────────────────────────────────────────────────
alter table public.reveals
  add column note_id uuid references public.notes (id) on delete cascade,
  add column puzzle_id uuid references public.puzzle_rooms (id) on delete cascade,
  add column quest_beat_id uuid references public.quest_beats (id) on delete cascade;
alter table public.reveals drop constraint reveals_one_thing;
alter table public.reveals add constraint reveals_one_thing
  check (num_nonnulls(npc_id, location_id, document_id, note_id, puzzle_id, quest_beat_id) = 1);
create unique index reveals_note_member_key       on public.reveals (note_id, party_member_id)       where note_id is not null;
create unique index reveals_puzzle_member_key     on public.reveals (puzzle_id, party_member_id)     where puzzle_id is not null;
create unique index reveals_quest_beat_member_key on public.reveals (quest_beat_id, party_member_id) where quest_beat_id is not null;

drop trigger zz_same_campaign_refs on public.reveals;
create trigger zz_same_campaign_refs
  before insert or update of npc_id, location_id, document_id, note_id, puzzle_id, quest_beat_id, party_member_id, session_id, campaign_id
  on public.reveals
  for each row execute function private.enforce_same_campaign_refs(
    'npc_id', 'npcs', 'owned', 'location_id', 'locations', 'owned', 'document_id', 'scriptorium_documents', 'owned',
    'note_id', 'notes', 'owned', 'puzzle_id', 'puzzle_rooms', 'owned', 'quest_beat_id', 'quest_beats', 'unowned',
    'party_member_id', 'party_members', 'owned', 'session_id', 'campaign_sessions', 'owned');

-- ── 2. What is already shared is history, not news ───────────────────────────
-- Logged at the thing's last edit and marked approximate: never news, never filed under a session. Unopened notes,
-- puzzles and quests shared before this go dark once, as people and places did (#1301).
insert into public.reveals (campaign_id, party_member_id, note_id, revealed_at, approximate)
select n.campaign_id, pm.id, n.id, n.updated_at, true
  from public.notes n join public.party_members pm on pm.campaign_id = n.campaign_id and pm.id = any (n.player_visible_to)
 where n.campaign_id is not null
on conflict do nothing;
insert into public.reveals (campaign_id, party_member_id, puzzle_id, revealed_at, approximate)
select p.campaign_id, pm.id, p.id, p.updated_at, true
  from public.puzzle_rooms p join public.party_members pm on pm.campaign_id = p.campaign_id and pm.id = any (p.player_visible_to)
 where p.campaign_id is not null
on conflict do nothing;
insert into public.reveals (campaign_id, party_member_id, quest_beat_id, revealed_at, approximate)
select b.campaign_id, pm.id, b.id, b.updated_at, true
  from public.quest_beats b join public.party_members pm on pm.campaign_id = b.campaign_id
 where b.campaign_id is not null and private.beat_seen_by(b.visibility, b.visible_to, pm.id)
on conflict do nothing;

-- ── 3. One writer, more kinds ────────────────────────────────────────────────
drop function private.log_reveals(uuid, uuid[], uuid, uuid, uuid);
create function private.log_reveals(p_campaign_id uuid, p_members uuid[],
  p_npc_id uuid default null, p_location_id uuid default null, p_document_id uuid default null,
  p_note_id uuid default null, p_puzzle_id uuid default null, p_quest_beat_id uuid default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.reveals (campaign_id, party_member_id, npc_id, location_id, document_id, note_id, puzzle_id,
    quest_beat_id, revealed_at, session_id, approximate)
  select p_campaign_id, pm.id, p_npc_id, p_location_id, p_document_id, p_note_id, p_puzzle_id, p_quest_beat_id,
         case when j.joining then coalesce(f.revealed_at, now()) else now() end,
         case when j.joining then f.session_id end,
         j.joining
    from public.party_members pm
   cross join (select coalesce(current_setting('grimoire.party_join', true), '') = 'on' as joining) j
    left join lateral (
      -- Read only for a joining character (a one-time filter, so an ordinary share never scans the log).
      select r.revealed_at, r.session_id from public.reveals r
       where j.joining and r.campaign_id = p_campaign_id
         and r.npc_id is not distinct from p_npc_id
         and r.location_id is not distinct from p_location_id
         and r.document_id is not distinct from p_document_id
         and r.note_id is not distinct from p_note_id
         and r.puzzle_id is not distinct from p_puzzle_id
         and r.quest_beat_id is not distinct from p_quest_beat_id
       order by r.revealed_at
       limit 1) f on true
   where pm.campaign_id = p_campaign_id and pm.id = any (p_members)
  on conflict do nothing;
$$;
revoke execute on function private.log_reveals(uuid, uuid[], uuid, uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;

create function private.record_note_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.campaign_id is null or cardinality(new.player_visible_to) = 0 then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id, new.player_visible_to, p_note_id => new.id);
  return null;
end;
$$;
create function private.record_puzzle_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.campaign_id is null or cardinality(new.player_visible_to) = 0 then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id, new.player_visible_to, p_puzzle_id => new.id);
  return null;
end;
$$;
-- A beat reaches the members who now see it (all of the party when its audience is open).
create function private.record_quest_beat_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.campaign_id is null or new.visibility = 'hidden' then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.beat_seen_by(new.visibility, new.visible_to, pm.id)),
    p_quest_beat_id => new.id);
  return null;
end;
$$;
revoke execute on function private.record_note_reveals(), private.record_puzzle_reveals(), private.record_quest_beat_reveals()
  from public, anon, authenticated;

create trigger notes_record_reveals
  after insert or update of player_visible_to on public.notes
  for each row execute function private.record_note_reveals();
create trigger puzzle_rooms_record_reveals
  after insert or update of player_visible_to on public.puzzle_rooms
  for each row execute function private.record_puzzle_reveals();
create trigger quest_beats_record_reveals
  after insert or update of visibility, visible_to on public.quest_beats
  for each row execute function private.record_quest_beat_reveals();

-- ── 4. What is new for me, with the new kinds ────────────────────────────────
create or replace function public.get_my_unread(p_campaign_id uuid, p_preview_member_id uuid default null)
returns table (kind text, entity_id uuid, revealed_at timestamptz, read_at timestamptz, title text)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    v_member := p_preview_member_id;
    v_owner := true;
  else
    if not exists (select 1 from public.campaign_members cm where cm.campaign_id = p_campaign_id and cm.user_id = v_uid) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    select cm.party_member_id, cm.seated_at, coalesce(pm.owner_user_id = v_uid, false)
      into v_member, v_seated, v_owner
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
    select r.npc_id, r.location_id, r.document_id, r.note_id, r.puzzle_id, r.quest_beat_id, r.revealed_at
      from public.reveals r
     where r.campaign_id = p_campaign_id
       and r.party_member_id = v_member
       and not r.approximate
       and (v_owner or r.revealed_at > coalesce(v_seated, '-infinity'::timestamptz))
  ),
  candidates as (
    select 'npc'::text as kind, n.id as entity_id, m.revealed_at, null::text as title
      from mine m join public.npcs n on n.id = m.npc_id
     where n.campaign_id = p_campaign_id
       and (v_member = any (n.player_visible_to)
            or exists (select 1 from public.locations l
                        where l.id = n.location_id and l.is_npcs_shared and v_member = any (l.player_visible_to)))
    union all
    select 'location', l.id, m.revealed_at, null::text
      from mine m join public.locations l on l.id = m.location_id
     where l.campaign_id = p_campaign_id and v_member = any (l.player_visible_to)
    union all
    select 'handout', d.id, m.revealed_at, d.title
      from mine m join public.scriptorium_documents d on d.id = m.document_id
     where d.campaign_id = p_campaign_id and v_member = any (d.player_visible_to)
    union all
    -- A DM note or a Chronicle entry (a note filed under a session); the client tells them apart.
    select 'note', n.id, m.revealed_at, n.title
      from mine m join public.notes n on n.id = m.note_id
     where n.campaign_id = p_campaign_id and v_member = any (n.player_visible_to)
    union all
    select 'puzzle', p.id, m.revealed_at, p.name
      from mine m join public.puzzle_rooms p on p.id = m.puzzle_id
     where p.campaign_id = p_campaign_id and v_member = any (p.player_visible_to)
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
  )
  select c.kind, c.entity_id, c.revealed_at, pri.read_at, c.title
    from candidates c
    left join public.player_read_items pri
      on pri.user_id = v_uid and pri.entity_type = c.kind and pri.entity_id = c.entity_id
   where pri.read_at is null or pri.read_at < c.revealed_at;
end;
$$;


revoke execute on function public.get_my_unread(uuid, uuid) from public, anon;
grant execute on function public.get_my_unread(uuid, uuid) to authenticated, service_role;
