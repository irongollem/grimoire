-- "New for you" for the canon: what the DM told a character (#1292 PR 4e).
--
-- A truth, a secret, a lore entry and a lore or backstory passage reach a character at a moment the canon does not
-- keep per character: `canon_entries.revealed_at` and `canon_lore_passages.told_at` say THAT a thing was told (the
-- campaign's state: a hidden secret has none, a truth told later reaches more people), not when THIS character
-- learned it. So the fact "when did this character learn it" joins the log, like every other kind.
--
-- One Fact, One Place (CLAUDE.md):
--   1. Where the fact lives today: nowhere. `revealed_at` / `told_at` are the campaign's state, one value per row,
--      which a character who learns it later cannot read their own moment from; `world_links` (known_to) and
--      `player_visible_to` say who may see it, not since when.
--   2. Why `reveals`: it already holds "which character learned which thing, and when" for every other kind. Two typed
--      columns (`canon_entry_id`, `canon_passage_id`), two indexes. No new table. `revealed_at` / `told_at` stay: they
--      are the state (is it told), read by the DM's screens, the clue finder and the AI table.
--   3. What it replaces: nothing is dropped. `get_player_canon.revealed_at` is a candidate once the client reads
--      the log instead (the overseer decides after the client change).
--
-- Rules, written once here (the design is the decision record on #1292):
--   * A secret is news when the character comes to see it (revealed and shared with them); hiding keeps the row, so
--     showing it again does not light it again.
--   * A truth is news only once TOLD (`revealed_at` set), and for the characters who see it then, or when a later
--     `known_to` link names them, or knowledge goes some -> all. An untold truth is nobody's news.
--   * A lore entry is news when the character enters its audience; a passage when it is told to them (told, and in its
--     audience), or its audience widens to them.
--   * Inherited, never news: a late joiner's shares, a new faction member's truths (approximate rows).
--   * The state columns are stamped by the server: a moment is not edited.

-- ── 1. Two typed columns on the log ──────────────────────────────────────────
alter table public.reveals
  add column canon_entry_id   uuid references public.canon_entries (id) on delete cascade,
  add column canon_passage_id uuid references public.canon_lore_passages (id) on delete cascade;
alter table public.reveals drop constraint reveals_one_thing;
alter table public.reveals add constraint reveals_one_thing
  check (num_nonnulls(npc_id, location_id, document_id, note_id, puzzle_id, quest_beat_id,
                      notice_board_id, notice_board_pin_id, discovered_monster_id,
                      canon_entry_id, canon_passage_id) = 1);
create unique index reveals_canon_entry_member_key on public.reveals (canon_entry_id, party_member_id)
  where canon_entry_id is not null;
create unique index reveals_canon_passage_member_key on public.reveals (canon_passage_id, party_member_id)
  where canon_passage_id is not null;

drop trigger zz_same_campaign_refs on public.reveals;
create trigger zz_same_campaign_refs
  before insert or update of npc_id, location_id, document_id, note_id, puzzle_id, quest_beat_id, notice_board_id,
    notice_board_pin_id, discovered_monster_id, canon_entry_id, canon_passage_id, party_member_id, session_id,
    campaign_id
  on public.reveals
  for each row execute function private.enforce_same_campaign_refs(
    'npc_id', 'npcs', 'owned', 'location_id', 'locations', 'owned', 'document_id', 'scriptorium_documents', 'owned',
    'note_id', 'notes', 'owned', 'puzzle_id', 'puzzle_rooms', 'owned', 'quest_beat_id', 'quest_beats', 'unowned',
    'notice_board_id', 'notice_boards', 'owned', 'notice_board_pin_id', 'notice_board_pins', 'owned',
    'discovered_monster_id', 'discovered_monsters', 'unowned',
    'canon_entry_id', 'canon_entries', 'owned', 'canon_passage_id', 'canon_lore_passages', 'owned',
    'party_member_id', 'party_members', 'owned', 'session_id', 'campaign_sessions', 'owned');

-- ── 2. History: everything a character can read today, approximate ───────────
-- Before the writer triggers exist, so none of it is news. A told truth, a seen secret or lore entry, at the moment
-- it was told (the entry's own time, else its last edit); a told passage at told_at. An UNTOLD truth is not a row:
-- telling it later must be news, and `on conflict do nothing` would keep an approximate row in its way.
insert into public.reveals (campaign_id, party_member_id, canon_entry_id, revealed_at, approximate)
select e.campaign_id, pm.id, e.id, coalesce(e.revealed_at, e.updated_at), true
  from public.canon_entries e
  join public.party_members pm on pm.campaign_id = e.campaign_id
 where e.part in ('truth', 'secret', 'lore')
   and (e.part <> 'truth' or e.revealed_at is not null)
   and private.canon_entry_seen(e.id, pm.id)
on conflict do nothing;

insert into public.reveals (campaign_id, party_member_id, canon_passage_id, revealed_at, approximate)
select p.campaign_id, pm.id, p.id, p.told_at, true
  from public.canon_lore_passages p
  join public.party_members pm on pm.campaign_id = p.campaign_id and pm.id = any (p.player_visible_to)
 where p.told_at is not null
on conflict do nothing;

-- ── 3. The server keeps the moment ───────────────────────────────────────────
-- A client's clock, or a second save, must not move when something was told: the first moment is the one kept.
-- null -> set is stamped now(); set -> a different set value is put back; set -> null passes (Hide / take back).
-- Only a signed-in client's write is held to it. A server write (a data fix, a demo copy, a migration, the dev
-- scripts) has no signed-in user and sets the time it means, as inserts always may.
create function private.keep_moment_server_side()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_col text := tg_argv[0];
  v_old timestamptz := (to_jsonb(old) ->> v_col)::timestamptz;
  v_new timestamptz := (to_jsonb(new) ->> v_col)::timestamptz;
begin
  if (select auth.uid()) is null or v_new is null or v_new is not distinct from v_old then
    return new;
  end if;
  new := jsonb_populate_record(new, jsonb_build_object(v_col, coalesce(v_old, now())));
  return new;
end;
$$;
revoke execute on function private.keep_moment_server_side() from public, anon, authenticated;

create trigger canon_entries_server_clock
  before update of revealed_at on public.canon_entries
  for each row when (new.revealed_at is distinct from old.revealed_at)
  execute function private.keep_moment_server_side('revealed_at');
create trigger canon_lore_passages_server_clock
  before update of told_at on public.canon_lore_passages
  for each row when (new.told_at is distinct from old.told_at)
  execute function private.keep_moment_server_side('told_at');

-- A player's own passage is told when written, at the server's now(), whatever time they sent.
create or replace function private.guard_player_passage()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A server write (the AI table telling a passage, a demo copy, a content move) has no signed-in user and is not a
  -- player's; the DM may do anything here.
  -- The party changing (#1259) widens a passage told to the whole party to the newcomer: the server's write, not the
  -- signed-in player's, though it runs in their transaction when they join.
  if (select auth.uid()) is null or private.is_campaign_dm(new.campaign_id)
     or current_setting('grimoire.party_join', true) = 'on' then
    return new;
  end if;
  -- Where a passage comes out is the DM's to set: a player may not place one, nor move a place the DM set, but may
  -- still edit the words of a passage the DM placed.
  if new.author_id is distinct from (select auth.uid())
     or (tg_op = 'INSERT' and (new.location_id is not null or new.npc_id is not null or new.quest_beat_id is not null))
     or (tg_op = 'UPDATE' and (new.location_id is distinct from old.location_id
                               or new.npc_id is distinct from old.npc_id
                               or new.quest_beat_id is distinct from old.quest_beat_id))
     or (tg_op = 'UPDATE' and new.author_id is distinct from old.author_id)
     or exists (select 1 from unnest(new.player_visible_to) m
                 where not exists (select 1 from public.party_members pm
                                    where pm.id = m and pm.campaign_id = new.campaign_id)) then
    raise exception using errcode = '42501', message = 'A player writes only their own passages, told to their party';
  end if;
  -- Told when written: a player's passage is told to whoever it is shared with, at once, at the server's time.
  if tg_op = 'INSERT' or new.told_at is null then
    new.told_at := now();
  end if;
  return new;
end;
$$;

-- ── 4. A passage by the DM ───────────────────────────────────────────────────
-- The author test `get_player_lore_passages` carried inline, now one function: "News" counts only what the DM wrote
-- into the story, never a player's own writing. No author, the campaign's owner or a DM member is the DM's.
create function private.passage_by_dm(p_author_id uuid, p_campaign_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    p_author_id is null
    or exists (select 1 from public.campaigns c where c.id = p_campaign_id and c.user_id = p_author_id)
    or exists (select 1 from public.campaign_members cm
                where cm.campaign_id = p_campaign_id and cm.user_id = p_author_id and cm.role = 'dm'),
    -- Never NULL as written; if an edit ever made it so, an unknown author is not the DM (fail closed).
    false);
$$;
revoke execute on function private.passage_by_dm(uuid, uuid) from public, anon, authenticated;

-- ── 5. One writer, two more columns ──────────────────────────────────────────
drop function private.log_reveals(uuid, uuid[], uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid);
create function private.log_reveals(p_campaign_id uuid, p_members uuid[],
  p_npc_id uuid default null, p_location_id uuid default null, p_document_id uuid default null,
  p_note_id uuid default null, p_puzzle_id uuid default null, p_quest_beat_id uuid default null,
  p_notice_board_id uuid default null, p_notice_board_pin_id uuid default null,
  p_discovered_monster_id uuid default null,
  p_canon_entry_id uuid default null, p_canon_passage_id uuid default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.reveals (campaign_id, party_member_id, npc_id, location_id, document_id, note_id, puzzle_id,
    quest_beat_id, notice_board_id, notice_board_pin_id, discovered_monster_id, canon_entry_id, canon_passage_id,
    revealed_at, session_id, approximate)
  select p_campaign_id, pm.id, p_npc_id, p_location_id, p_document_id, p_note_id, p_puzzle_id, p_quest_beat_id,
         p_notice_board_id, p_notice_board_pin_id, p_discovered_monster_id, p_canon_entry_id, p_canon_passage_id,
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
         and r.discovered_monster_id is not distinct from p_discovered_monster_id
         and r.canon_entry_id is not distinct from p_canon_entry_id
         and r.canon_passage_id is not distinct from p_canon_passage_id
       order by r.revealed_at
       limit 1) f on true
   where pm.campaign_id = p_campaign_id and pm.id = any (p_members)
  on conflict do nothing;
$$;
revoke execute on function private.log_reveals(uuid, uuid[], uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid,
  uuid, uuid) from public, anon, authenticated;

-- ── 6. The writers ───────────────────────────────────────────────────────────
-- An entry reaches every character who sees it now, once it counts as told (see the header). `canon_entry_seen` is
-- the one rule for who sees what, so a truth known to a faction, to a character, to all, a secret and a lore entry all
-- come out of the same call. Called by the entry's own triggers and by the `known_to` link trigger.
create function private.log_canon_entry_reveals(p_entry_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.log_reveals(e.campaign_id,
           array(select pm.id from public.party_members pm
                  where pm.campaign_id = e.campaign_id and private.canon_entry_seen(e.id, pm.id)),
           p_canon_entry_id => e.id)
    from public.canon_entries e
   where e.id = p_entry_id
     and e.part in ('secret', 'truth', 'lore')
     and (e.part <> 'truth' or e.revealed_at is not null);
$$;
revoke execute on function private.log_canon_entry_reveals(uuid) from public, anon, authenticated;

create function private.record_canon_entry_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.log_canon_entry_reveals(new.id);
  return null;
end;
$$;
revoke execute on function private.record_canon_entry_reveals() from public, anon, authenticated;

create trigger canon_entries_record_reveals_insert
  after insert on public.canon_entries
  for each row when (new.part in ('secret', 'truth', 'lore'))
  execute function private.record_canon_entry_reveals();
create trigger canon_entries_record_reveals_update
  after update of player_visible_to, revealed_at, knowledge on public.canon_entries
  for each row when (new.part in ('secret', 'truth', 'lore')
                     and (new.player_visible_to is distinct from old.player_visible_to
                          or new.revealed_at is distinct from old.revealed_at
                          or new.knowledge is distinct from old.knowledge))
  execute function private.record_canon_entry_reveals();

-- A passage reaches everyone in its audience once told. A widened audience (or a passage told later) adds the
-- newcomers; `on conflict do nothing` leaves the people who already had it.
create function private.record_passage_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.told_at is null then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id, new.player_visible_to, p_canon_passage_id => new.id);
  return null;
end;
$$;
revoke execute on function private.record_passage_reveals() from public, anon, authenticated;

create trigger canon_lore_passages_record_reveals_insert
  after insert on public.canon_lore_passages
  for each row when (new.told_at is not null)
  execute function private.record_passage_reveals();
create trigger canon_lore_passages_record_reveals_update
  after update of player_visible_to, told_at on public.canon_lore_passages
  for each row when (new.told_at is not null
                     and (new.player_visible_to is distinct from old.player_visible_to
                          or new.told_at is distinct from old.told_at))
  execute function private.record_passage_reveals();

-- A later `known_to` link names a character or a faction: whoever now sees the truth through it learns it now.
-- Once per statement and entry, not per link row: telling a truth to several characters or factions writes several
-- links in one statement, and each entry's audience is worked out once. An update counts only where the link's
-- target or type changed (a statement trigger cannot take a column list beside its transition tables).
create function private.record_canon_known_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.log_canon_entry_reveals(e.id)
       from (select distinct n.from_canon_entry_id as id from changed n
              where n.type = 'known_to' and n.from_canon_entry_id is not null) e;
  else
    perform private.log_canon_entry_reveals(e.id)
       from (select distinct n.from_canon_entry_id as id
               from changed n join left_rows o on o.id = n.id
              where n.type = 'known_to' and n.from_canon_entry_id is not null
                and (o.to_party_member_id, o.to_faction_id, o.type)
                    is distinct from (n.to_party_member_id, n.to_faction_id, n.type)) e;
  end if;
  return null;
end;
$$;
revoke execute on function private.record_canon_known_reveals() from public, anon, authenticated;

create trigger world_links_record_canon_reveals_insert
  after insert on public.world_links
  referencing new table as changed
  for each statement execute function private.record_canon_known_reveals();
create trigger world_links_record_canon_reveals_update
  after update on public.world_links
  referencing old table as left_rows new table as changed
  for each statement execute function private.record_canon_known_reveals();

-- A character who joins a faction inherits the truths it knows: approximate, so never news.
create function private.record_faction_join_reveals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_prev text := current_setting('grimoire.party_join', true);
begin
  select f.campaign_id into v_campaign from public.factions f where f.id = new.faction_id;
  if v_campaign is null then
    return null;
  end if;
  perform set_config('grimoire.party_join', 'on', true);
  perform private.log_reveals(v_campaign, array[new.party_member_id], p_canon_entry_id => e.id)
     from public.canon_entries e
    where e.campaign_id = v_campaign
      and e.part = 'truth' and e.knowledge = 'some' and e.revealed_at is not null
      and exists (select 1 from public.world_links l
                   where l.from_canon_entry_id = e.id and l.type = 'known_to' and l.to_faction_id = new.faction_id);
  perform set_config('grimoire.party_join', coalesce(v_prev, ''), true);
  return null;
end;
$$;
revoke execute on function private.record_faction_join_reveals() from public, anon, authenticated;

create trigger faction_party_members_record_canon_reveals
  after insert on public.faction_party_members
  for each row execute function private.record_faction_join_reveals();

-- ── 7. Restated: a late joiner also inherits the truths told to all ──────────
-- Told knowledge='all' truths touch no row when someone joins (nothing is widened), so the join logs them itself,
-- approximate. Otherwise as `20261125222311`.
create or replace function private.reconcile_party_shares(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_party uuid[];
  v_prev text := current_setting('grimoire.party_join', true);
  t text;
  v_in_campaign text;
begin
  -- A campaign being deleted takes its rows with it; touching them mid-cascade is not ours to do.
  if p_campaign_id is null or not exists (select 1 from public.campaigns c where c.id = p_campaign_id) then
    return;
  end if;
  v_party := private.active_party(p_campaign_id);
  if cardinality(v_party) = 0 then
    return;
  end if;

  perform set_config('grimoire.party_join', 'on', true);
  foreach t in array array[
    'canon_entries', 'canon_lore_passages', 'crafting_recipes', 'deities', 'faction_npcs', 'faction_party_members',
    'factions', 'locations', 'notes', 'npc_memories', 'npcs', 'pantheons', 'puzzle_rooms', 'scriptorium_documents',
    'world_links'
  ] loop
    v_in_campaign := case
      when t in ('faction_npcs', 'faction_party_members') then
        'exists (select 1 from public.factions f where f.id = x.faction_id and f.campaign_id = $1)'
      else 'x.campaign_id = $1'
    end;
    -- Shared with the whole party: the whole party now includes the newcomer.
    execute format(
      'update public.%I x
          set player_visible_to = array(select distinct m from unnest(x.player_visible_to || $2) m order by m)
        where %s and x.shared_with_party and not ($2 <@ x.player_visible_to)', t, v_in_campaign)
      using p_campaign_id, v_party;
    -- Shared with everyone still at the table: that is the whole party now. The stamp sets the flag from the array.
    execute format(
      'update public.%I x
          set shared_with_party = true
        where %s and not x.shared_with_party and $2 <@ x.player_visible_to', t, v_in_campaign)
      using p_campaign_id, v_party;
  end loop;
  -- A truth told to all is known to the newcomer too: inherited, so approximate (the people who had it keep theirs).
  perform private.log_reveals(p_campaign_id, v_party, p_canon_entry_id => e.id)
     from public.canon_entries e
    where e.campaign_id = p_campaign_id and e.part = 'truth' and e.knowledge = 'all' and e.revealed_at is not null;
  perform set_config('grimoire.party_join', coalesce(v_prev, ''), true);
end;
$$;

-- ── 8. Restated: a player telling the party is a telling ─────────────────────
-- Stamps `revealed_at` when the truth was untold, after the links, so one write logs everyone who now knows it. The
-- teller already held it: an approximate row for them first, so their own telling is not news to them.
create or replace function public.tell_party_canon_truth(p_entry_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.canon_entries%rowtype;
  v_member uuid;
  v_added integer;
  v_prev text := current_setting('grimoire.party_join', true);
begin
  select * into v_entry from public.canon_entries where id = p_entry_id;
  if v_entry.id is null or v_entry.part <> 'truth' or v_entry.knowledge is distinct from 'some' then
    raise exception using errcode = '42501', message = 'Not a truth you can tell';
  end if;
  select cm.party_member_id into v_member from public.campaign_members cm
   where cm.campaign_id = v_entry.campaign_id and cm.user_id = (select auth.uid()) and cm.party_member_id is not null
   limit 1;
  if v_member is null or not private.canon_entry_seen(p_entry_id, v_member) then
    raise exception using errcode = '42501', message = 'Not a truth you can tell';
  end if;
  insert into public.world_links (user_id, campaign_id, from_kind, from_canon_entry_id, to_kind, to_party_member_id, type)
  select v_entry.user_id, v_entry.campaign_id, 'canon', v_entry.id, 'party_member', pm.id, 'known_to'
    from public.party_members pm
   where pm.campaign_id = v_entry.campaign_id
     and not exists (select 1 from public.world_links l
                      where l.from_canon_entry_id = v_entry.id and l.type = 'known_to' and l.to_party_member_id = pm.id);
  get diagnostics v_added = row_count;
  if v_entry.revealed_at is null then
    perform set_config('grimoire.party_join', 'on', true);
    perform private.log_reveals(v_entry.campaign_id, array[v_member], p_canon_entry_id => v_entry.id);
    perform set_config('grimoire.party_join', coalesce(v_prev, ''), true);
    -- Told now, and in the open session if one is running, as the DM's Tell button files it.
    update public.canon_entries e
       set revealed_at = now(),
           revealed_session_id = (select s.id from public.campaign_sessions s
                                   where s.campaign_id = e.campaign_id and s.started_at is not null and s.ended_at is null
                                   limit 1)
     where e.id = p_entry_id and e.revealed_at is null;
  end if;
  return v_added;
end;
$$;
revoke execute on function public.tell_party_canon_truth(uuid) from public, anon;
grant execute on function public.tell_party_canon_truth(uuid) to authenticated, service_role;

-- ── 9. Restated: the author test is the shared one ───────────────────────────
create or replace function public.get_player_lore_passages(p_campaign_id uuid, p_preview_member_id uuid default null)
returns table (id uuid, entry_id uuid, sort_order integer, title text, body text, told_at timestamptz, by_dm boolean,
               written_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with me (member) as (
    select cm.party_member_id from public.campaign_members cm
     where cm.campaign_id = p_campaign_id and cm.user_id = (select auth.uid()) and cm.party_member_id is not null
       and p_preview_member_id is null
    union
    select p_preview_member_id
     where p_preview_member_id is not null and private.is_campaign_dm(p_campaign_id)
       and exists (select 1 from public.party_members pm
                    where pm.id = p_preview_member_id and pm.campaign_id = p_campaign_id)
  ),
  firsts as (
    select distinct on (p.entry_id) p.id from public.canon_lore_passages p
      join public.canon_entries e on e.id = p.entry_id and e.part = 'lore'
     where p.campaign_id = p_campaign_id
     order by p.entry_id, p.sort_order, p.created_at
  )
  select p.id, p.entry_id, p.sort_order, p.title, private.withhold_secret_blocks(p.body), p.told_at,
         private.passage_by_dm(p.author_id, p.campaign_id),
         p.created_at
    from public.canon_lore_passages p
    join me on true
   where p.campaign_id = p_campaign_id
     and private.canon_entry_seen(p.entry_id, me.member)
     and (p.id in (select f.id from firsts f) or me.member = any (p.player_visible_to))
   order by p.entry_id, p.sort_order, p.created_at
$$;
revoke execute on function public.get_player_lore_passages(uuid, uuid) from public, anon;
grant execute on function public.get_player_lore_passages(uuid, uuid) to authenticated, service_role;

-- ── 10. The reader: three canon kinds ────────────────────────────────────────
-- The kinds are the markers the client already keeps for these (`canon_told`, `canon_lore`, `canon_backstory`).
--   canon_told      a truth or a secret that was told and that I see; a secret that became a told truth I also see
--                   is that truth's news, not its own.
--   canon_lore      a lore entry newly shared with me, or a DM-told passage of it newly told to me (one dot per entry).
--   canon_backstory a DM-told passage newly told to me on MY OWN backstory. Another character's shared backstory and
--                   my own writing are never news. Unnamed: the Canon names it.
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
       and v_member = any (p.player_visible_to)
       and private.passage_by_dm(p.author_id, p.campaign_id)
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
    union all
    -- A monster the party discovered, revealed to this character. Unnamed: the Bestiary names it.
    select 'discovery', dm.id, m.revealed_at, null::text
      from mine m join public.discovered_monsters dm on dm.id = m.discovered_monster_id
     where dm.campaign_id = p_campaign_id
       and (dm.visible_to is null or v_member = any (dm.visible_to))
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
$$;

revoke execute on function public.get_my_unread(uuid, uuid) from public, anon;
grant execute on function public.get_my_unread(uuid, uuid) to authenticated, service_role;
