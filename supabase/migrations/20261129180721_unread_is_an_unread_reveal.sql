-- "New for you" is an unread reveal: people, places and handouts (#1292 PR 4a; #1299 builds on it).
--
-- The maintainer (29 Nov 2026): "new" means newly revealed to you; a DM's edit to something already shared does not
-- light the dot again. A thing is new for a player when a reveal of it to their character (`reveals`) is later than
-- their read marker for it (`player_read_items`), it is still shared with them, the reveal was not inherited, and, for
-- a character the player does not own, it came after they sat down at it.
--
-- One Fact, One Place (CLAUDE.md):
--   * `campaign_members.seated_at` is new: when this user sat at this character. Nothing records it today
--     (`joined_at` is the campaign, not the seat). A column on the row it describes. It replaces nothing.
--   * The read marker stays the one place a read lives (`player_read_items`), now on the server's clock.
--   * `get_my_unread` replaces `get_my_discoveries` (dropped), which returned the reveal times for the client to
--     compare against the markers itself.

-- ── 1. When a user sat at the character ──────────────────────────────────────
alter table public.campaign_members add column seated_at timestamptz;
comment on column public.campaign_members.seated_at is
  'When this user sat at party_member_id. A reveal before it is not news to them unless they own the character.';
-- Existing seats keep everything they could see before: their join time is the earliest honest value.
update public.campaign_members set seated_at = joined_at where party_member_id is not null;

create function private.stamp_seated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.party_member_id is null then
    new.seated_at := null;
  elsif tg_op = 'INSERT' or new.party_member_id is distinct from old.party_member_id then
    new.seated_at := now();
  end if;
  return new;
end;
$$;
revoke execute on function private.stamp_seated_at() from public, anon, authenticated;

create trigger campaign_members_stamp_seated_at
  before insert or update of party_member_id on public.campaign_members
  for each row execute function private.stamp_seated_at();

-- ── 2. A read is stamped by the server ───────────────────────────────────────
-- The client sent its own clock, so a phone running behind left a thing unread for good once the rule compares a
-- read with a reveal the server timed.
create function private.stamp_read_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.read_at := now();
  return new;
end;
$$;
revoke execute on function private.stamp_read_at() from public, anon, authenticated;

create trigger player_read_items_stamp_read_at
  before insert or update on public.player_read_items
  for each row execute function private.stamp_read_at();

-- ── 3. An inherited share is not news ────────────────────────────────────────
-- When a character joins and the party's shares are extended to it (`reconcile_party_shares`, which sets
-- `grimoire.party_join`), each reveal is written as a copy of that thing's first reveal in the campaign, marked
-- `approximate`: the character was not at the table for that moment. An approximate reveal is never news, and is not
-- filed under the open session.
comment on column public.reveals.approximate is
  'The character was not at the table for this moment (an inherited share, or a time reconstructed later). Never news.';

create or replace function private.log_reveals(p_campaign_id uuid, p_members uuid[],
  p_npc_id uuid default null, p_location_id uuid default null, p_document_id uuid default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.reveals (campaign_id, party_member_id, npc_id, location_id, document_id, revealed_at, session_id, approximate)
  select p_campaign_id, pm.id, p_npc_id, p_location_id, p_document_id,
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
       order by r.revealed_at
       limit 1) f on true
   where pm.campaign_id = p_campaign_id and pm.id = any (p_members)
  on conflict do nothing;
$$;

-- The session stamp files a moment the character was at the table for, never an inherited one.
drop trigger reveals_stamp_session on public.reveals;
create trigger reveals_stamp_session
  before insert on public.reveals
  for each row when (not new.approximate) execute function public.stamp_open_session();

-- ── 4. What is new for me ────────────────────────────────────────────────────
-- One read for the player's dots and the Hearth: each person, place and handout revealed to their character that they
-- have not read since, still shared with them. A definer, because the things themselves are read by players only
-- through their projections; it authorizes first and never takes a user id. A DM previewing a member passes its id and
-- sees that member's set; the read markers are always the caller's own, so a preview marks nothing for the player.
create function public.get_my_unread(p_campaign_id uuid, p_preview_member_id uuid default null)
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
    select r.npc_id, r.location_id, r.document_id, r.revealed_at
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

drop function public.get_my_discoveries(uuid);
