-- "New for you" for notice boards and the notices on them (#1292 PR 4c).
--
-- A board was "new" when the newest of its notices changed after the player last looked (an `updated_at` the player
-- read function made up for the purpose), so editing a notice lit the board again. Now a board is news when it went
-- up for the character, or when a notice went up on it since (a notice going up is a reveal; the maintainer's call).
--
-- One Fact, One Place: two typed columns on `reveals`. They replace the made-up `updated_at` that
-- `get_player_notice_boards` returned for the dot, dropped below.

alter table public.reveals
  add column notice_board_id uuid references public.notice_boards (id) on delete cascade,
  add column notice_board_pin_id uuid references public.notice_board_pins (id) on delete cascade;
alter table public.reveals drop constraint reveals_one_thing;
alter table public.reveals add constraint reveals_one_thing
  check (num_nonnulls(npc_id, location_id, document_id, note_id, puzzle_id, quest_beat_id,
                      notice_board_id, notice_board_pin_id) = 1);
create unique index reveals_notice_board_member_key     on public.reveals (notice_board_id, party_member_id)     where notice_board_id is not null;
create unique index reveals_notice_board_pin_member_key on public.reveals (notice_board_pin_id, party_member_id) where notice_board_pin_id is not null;

drop trigger zz_same_campaign_refs on public.reveals;
create trigger zz_same_campaign_refs
  before insert or update of npc_id, location_id, document_id, note_id, puzzle_id, quest_beat_id, notice_board_id,
    notice_board_pin_id, party_member_id, session_id, campaign_id
  on public.reveals
  for each row execute function private.enforce_same_campaign_refs(
    'npc_id', 'npcs', 'owned', 'location_id', 'locations', 'owned', 'document_id', 'scriptorium_documents', 'owned',
    'note_id', 'notes', 'owned', 'puzzle_id', 'puzzle_rooms', 'owned', 'quest_beat_id', 'quest_beats', 'unowned',
    'notice_board_id', 'notice_boards', 'owned', 'notice_board_pin_id', 'notice_board_pins', 'owned',
    'party_member_id', 'party_members', 'owned', 'session_id', 'campaign_sessions', 'owned');

-- What is up already is history, not news (approximate), as for the other kinds.
insert into public.reveals (campaign_id, party_member_id, notice_board_id, revealed_at, approximate)
select b.campaign_id, pm.id, b.id, b.updated_at, true
  from public.notice_boards b join public.party_members pm on pm.campaign_id = b.campaign_id
 where b.is_revealed and b.campaign_id is not null
on conflict do nothing;
insert into public.reveals (campaign_id, party_member_id, notice_board_pin_id, revealed_at, approximate)
select p.campaign_id, pm.id, p.id, p.updated_at, true
  from public.notice_board_pins p
  join public.notice_boards b on b.id = p.board_id and b.is_revealed
  join public.party_members pm on pm.campaign_id = p.campaign_id
 where p.status <> 'draft' and p.campaign_id is not null
on conflict do nothing;

drop function private.log_reveals(uuid, uuid[], uuid, uuid, uuid, uuid, uuid, uuid);
create function private.log_reveals(p_campaign_id uuid, p_members uuid[],
  p_npc_id uuid default null, p_location_id uuid default null, p_document_id uuid default null,
  p_note_id uuid default null, p_puzzle_id uuid default null, p_quest_beat_id uuid default null,
  p_notice_board_id uuid default null, p_notice_board_pin_id uuid default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.reveals (campaign_id, party_member_id, npc_id, location_id, document_id, note_id, puzzle_id,
    quest_beat_id, notice_board_id, notice_board_pin_id, revealed_at, session_id, approximate)
  select p_campaign_id, pm.id, p_npc_id, p_location_id, p_document_id, p_note_id, p_puzzle_id, p_quest_beat_id,
         p_notice_board_id, p_notice_board_pin_id,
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
         and r.notice_board_id is not distinct from p_notice_board_id
         and r.notice_board_pin_id is not distinct from p_notice_board_pin_id
       order by r.revealed_at
       limit 1) f on true
   where pm.campaign_id = p_campaign_id and pm.id = any (p_members)
  on conflict do nothing;
$$;
revoke execute on function private.log_reveals(uuid, uuid[], uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;

-- A board goes up for the whole party; a notice goes up on a board that is up.
create function private.record_notice_board_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.campaign_id is null or not new.is_revealed or (tg_op = 'UPDATE' and old.is_revealed) then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm where pm.campaign_id = new.campaign_id),
    p_notice_board_id => new.id);
  -- The notices on it go up with it: one put up while the board was hidden was never revealed, so it is news now. One
  -- already revealed keeps its first moment (the log's conflict rule).
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm where pm.campaign_id = new.campaign_id),
    p_notice_board_pin_id => p.id)
    from public.notice_board_pins p
   where p.board_id = new.id and p.status <> 'draft';
  return null;
end;
$$;
create function private.record_notice_board_pin_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A notice is revealed when it goes up, or when it is moved onto another board; a notice the character already saw
  -- keeps its first moment (the log's conflict rule), so only a move off a hidden board is news.
  if new.campaign_id is null or new.status = 'draft'
     or (tg_op = 'UPDATE' and old.status <> 'draft' and old.board_id is not distinct from new.board_id) then
    return null;
  end if;
  if not exists (select 1 from public.notice_boards b where b.id = new.board_id and b.is_revealed) then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm where pm.campaign_id = new.campaign_id),
    p_notice_board_pin_id => new.id);
  return null;
end;
$$;
revoke execute on function private.record_notice_board_reveals(), private.record_notice_board_pin_reveals()
  from public, anon, authenticated;

create trigger notice_boards_record_reveals
  after insert or update of is_revealed on public.notice_boards
  for each row execute function private.record_notice_board_reveals();
create trigger notice_board_pins_record_reveals
  after insert or update of status, board_id on public.notice_board_pins
  for each row execute function private.record_notice_board_pin_reveals();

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
    select r.npc_id, r.location_id, r.document_id, r.note_id, r.puzzle_id, r.quest_beat_id,
           r.notice_board_id, r.notice_board_pin_id, r.revealed_at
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

-- The player's boards no longer carry a made-up `updated_at` for the dot; "new" is `get_my_unread`.
CREATE OR REPLACE FUNCTION public.get_player_notice_boards(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if (select auth.uid()) is null or not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id,
             'name', b.name,
             'surface', b.surface,
             'presented_at', b.presented_at,
             'scatter', b.scatter,
             -- only the places the caller's character may see: an undiscovered place stays undiscovered
             'location_ids', coalesce((select jsonb_agg(lp.location_id)
                                         from public.location_placements lp
                                         join public.locations l on l.id = lp.location_id
                                        where lp.notice_board_id = b.id
                                          and private.my_party_member_id(p_campaign_id) = any (l.player_visible_to)), '[]'::jsonb),
             'pins', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', p.id,
                        'style', p.style,
                        'headline', p.headline,
                        'body', p.body,
                        'reward', p.reward,
                        'image_url', p.image_url,
                        'seal', p.seal,
                        'size', p.size,
                        'x', p.x,
                        'y', p.y,
                        'sort_order', p.sort_order,
                        'status', p.status,
                        'updated_at', p.updated_at,
                        -- that it offers something, never what, until it is taken
                        'offers', p.quest_id is not null or p.handout_id is not null,
                        'taken_by_name', pm.name,
                        'taken_at', p.taken_at,
                        'taken_session_number', p.taken_session_number,
                        'quest_id', case when p.status = 'taken' then p.quest_id end,
                        'handout_id', case when p.status = 'taken' then p.handout_id end
                      -- up notices in the DM's order, then the taken stubs: the order the DM's list arranges, and
                      -- inReadingOrder (src/lib/noticeBoard/readingOrder.ts) on the client
                      ) order by p.status = 'taken', p.sort_order, p.created_at)
                 from public.notice_board_pins p
                 left join public.party_members pm on pm.id = p.taken_by
                where p.board_id = b.id and p.status <> 'draft'), '[]'::jsonb)
           ) order by b.name)
      from public.notice_boards b
     where b.campaign_id = p_campaign_id and b.is_revealed), '[]'::jsonb);
end;
$function$;
