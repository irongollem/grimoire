-- #1292 PR 6d part A: canon takes the audience value, and the party latch is deleted.
--
-- `canon_entries` and `canon_lore_passages` were the last tables on `player_visible_to uuid[]` plus the
-- `shared_with_party` latch that `stamp_shared_with_party` derived from the list and `reconcile_party_shares` widened
-- on every party change (PR 6b did the world tables, 6c the table tables). They now hold the one value the others hold:
--
--   audience         public.audience not null default 'nobody'    nobody | party | members
--   audience_members uuid[]          not null default '{}'        the named characters, only for 'members'
--   check ((audience = 'members') = (cardinality(audience_members) > 0))
--
-- The three questions CLAUDE.md asks before a column is added:
--   1. Where does this fact live today? In `player_visible_to` + `shared_with_party` on these same rows, nowhere else.
--   2. Why can no existing table hold it? It is a column on the row it describes, so no table is added.
--   3. What does it replace? Both columns on both tables and their four `zzz_shared_with_party_*` triggers, and with
--      the last latch table gone, the latch machinery itself: `stamp_shared_with_party`, `reconcile_party_shares`,
--      `party_shares_follow_members` with its five triggers on party_members and character_memorials, and the old
--      boolean overload of `in_audience`. Every reader and writer is moved in this file, so a stale
--      `= any (x.player_visible_to)` fails loudly.
--
-- Data. As 6b and 6c: `shared_with_party` true becomes 'party'; otherwise a non-empty list becomes 'members' with that
-- list; an empty list becomes 'nobody'. The same mapping is applied to the snapshots in `canon_trash`, so a deleted
-- entry restored after this keeps who it was shown to (the restore copies only keys the table still has, so it would
-- otherwise come back shown to nobody).
--
-- What "the party" now means for canon. A late joiner and a fallen character's player read a lore entry, a secret or a
-- passage shared with the party with no write (`in_audience` answers 'party' for any seated character), so the join no
-- longer rewrites canon rows. One thing the join did that is not a row's visibility stays: a truth told to all is
-- known to the newcomer, so `private.inherit_party_truths` logs it for them as an approximate reveal (the people who
-- had it keep their moment), which is what stops a later edit of that truth lighting it up as news.
-- A player's passage is guarded as before (`guard_player_passage`), minus the exemption the join needed to widen it.
-- The open book includes a lore entry or passage only when it is shared with the party itself: a list that names
-- everyone is 'members', as for every other table.
--
-- Canon is read by players only through definer functions, none of which returned the columns, so nothing a player
-- receives changes shape. Ring triggers and `live_sync_registry` are unchanged: no table is added.

alter table public.canon_entries
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.canon_lore_passages
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';

-- The mapping changes no one's row as far as the app is concerned: keep updated_at (an editor's optimistic lock), the
-- edited-by marks, the stamp triggers and the rings out of it.
alter table public.canon_entries disable trigger user;
alter table public.canon_lore_passages disable trigger user;
alter table public.canon_trash disable trigger user;

update public.canon_entries
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.canon_lore_passages
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;

-- A trash snapshot is `{entry: <row>, passages: [<row>...], ...}` as `to_jsonb` of the rows was when it was taken.
create function pg_temp.canon_audience(j jsonb) returns jsonb language sql as $f$
  select case when j ? 'player_visible_to' or j ? 'shared_with_party' then
    (j - 'player_visible_to' - 'shared_with_party') ||
    case
      when coalesce((j ->> 'shared_with_party')::boolean, false)
        then jsonb_build_object('audience', 'party', 'audience_members', '[]'::jsonb)
      when jsonb_array_length(coalesce(j -> 'player_visible_to', '[]'::jsonb)) > 0
        then jsonb_build_object('audience', 'members', 'audience_members', j -> 'player_visible_to')
      else jsonb_build_object('audience', 'nobody', 'audience_members', '[]'::jsonb)
    end
  else j end
$f$;
update public.canon_trash t
   set snapshot = jsonb_set(
         jsonb_set(t.snapshot, '{entry}', pg_temp.canon_audience(t.snapshot -> 'entry')),
         '{passages}',
         coalesce((select jsonb_agg(pg_temp.canon_audience(p)) from jsonb_array_elements(t.snapshot -> 'passages') p), '[]'::jsonb))
 where t.snapshot ? 'entry' and jsonb_typeof(t.snapshot -> 'passages') = 'array';

alter table public.canon_entries enable trigger user;
alter table public.canon_lore_passages enable trigger user;
alter table public.canon_trash enable trigger user;

alter table public.canon_entries add constraint canon_entries_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.canon_lore_passages add constraint canon_lore_passages_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));

-- Everything that named an old column goes before the columns do.
drop trigger canon_entries_record_reveals_update on public.canon_entries;
drop trigger canon_lore_passages_record_reveals_update on public.canon_lore_passages;
drop trigger zzz_shared_with_party_insert on public.canon_entries;
drop trigger zzz_shared_with_party_update on public.canon_entries;
drop trigger zzz_shared_with_party_insert on public.canon_lore_passages;
drop trigger zzz_shared_with_party_update on public.canon_lore_passages;
drop trigger party_members_shares_insert on public.party_members;
drop trigger party_members_shares_move on public.party_members;
drop trigger character_memorials_shares_insert on public.character_memorials;
drop trigger character_memorials_shares_update on public.character_memorials;
drop trigger character_memorials_shares_delete on public.character_memorials;

alter table public.canon_entries drop column player_visible_to, drop column shared_with_party;
alter table public.canon_lore_passages drop column player_visible_to, drop column shared_with_party;

-- ── Readers ────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.canon_entry_seen(p_entry_id uuid, p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce((
    select case e.part
      when 'truth' then
        e.knowledge = 'all'
        or (e.knowledge = 'some' and exists (
              select 1 from public.world_links l
               where l.from_canon_entry_id = e.id and l.type = 'known_to'
                 and (l.to_party_member_id = p_member
                      or exists (select 1 from public.faction_party_members m
                                  where m.faction_id = l.to_faction_id and m.party_member_id = p_member))))
      when 'premise' then e.premise_kind not in ('voice', 'look') and private.in_audience(e.audience, e.audience_members, p_member)
      when 'lore' then private.in_audience(e.audience, e.audience_members, p_member)
      when 'secret' then e.revealed_at is not null and private.in_audience(e.audience, e.audience_members, p_member)
      -- A backstory is its own character's, and whoever else the DM or its player told, or a member told any of its
      -- passages (a player shares their own passages with the party; each passage still reaches only whom it was told
      -- to, get_player_lore_passages).
      when 'backstory' then p_member = e.party_member_id or private.in_audience(e.audience, e.audience_members, p_member)
        or exists (select 1 from public.canon_lore_passages bp
                    where bp.entry_id = e.id and private.in_audience(bp.audience, bp.audience_members, p_member))
      else false
    end
      from public.canon_entries e
     where e.id = p_entry_id and p_member is not null), false)
$function$

;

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
       and private.in_audience(p.audience, p.audience_members, v_member)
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
     where l.campaign_id = p_campaign_id and private.in_audience(l.audience, l.audience_members, v_member)
    union all
    select 'handout', d.id, m.revealed_at, d.title
      from mine m join public.scriptorium_documents d on d.id = m.document_id
     where d.campaign_id = p_campaign_id and private.in_audience(d.audience, d.audience_members, v_member)
    union all
    -- A DM note or a Chronicle entry (a note filed under a session); the client tells them apart.
    select 'note', n.id, m.revealed_at, n.title
      from mine m join public.notes n on n.id = m.note_id
     where n.campaign_id = p_campaign_id and private.in_audience(n.audience, n.audience_members, v_member)
    union all
    select 'puzzle', p.id, m.revealed_at, p.name
      from mine m join public.puzzle_rooms p on p.id = m.puzzle_id
     where p.campaign_id = p_campaign_id and private.in_audience(p.audience, p.audience_members, v_member)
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
$function$

;

CREATE OR REPLACE FUNCTION public.get_player_lore_passages(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, entry_id uuid, sort_order integer, title text, body text, told_at timestamp with time zone, by_dm boolean, written_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_member uuid := private.reader_of(p_campaign_id, p_play_as_member_id);
begin
  -- A seatless reader reads nothing that needs a character.
  if v_member is null then
    return;
  end if;
  return query
  with   firsts as (
    select distinct on (p.entry_id) p.id from public.canon_lore_passages p
      join public.canon_entries e on e.id = p.entry_id and e.part = 'lore'
     where p.campaign_id = p_campaign_id
     order by p.entry_id, p.sort_order, p.created_at
  )
  select p.id, p.entry_id, p.sort_order, p.title, private.withhold_secret_blocks(p.body), p.told_at,
         private.passage_by_dm(p.author_id, p.campaign_id),
         p.created_at
    from public.canon_lore_passages p
   where p.campaign_id = p_campaign_id
     and private.canon_entry_seen(p.entry_id, v_member)
     and (p.id in (select f.id from firsts f) or private.in_audience(p.audience, p.audience_members, v_member))
   order by p.entry_id, p.sort_order, p.created_at;
end;
$function$

;

CREATE OR REPLACE FUNCTION private.open_book_snapshot(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_book public.open_books;
  v_campaign public.campaigns;
  v_places jsonb := '[]'::jsonb;
  v_folk jsonb := '[]'::jsonb;
  v_factions jsonb := '[]'::jsonb;
  v_pantheons jsonb := '[]'::jsonb;
  v_deities jsonb := '[]'::jsonb;
  v_lore jsonb := '[]'::jsonb;
  v_truths jsonb := '[]'::jsonb;
  v_sessions jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
  v_names jsonb := '{}'::jsonb;
  v_cited uuid[];
  v_entry_ids uuid[];
  v_ties jsonb := '[]'::jsonb;
  v_concealed uuid[];
begin
  select * into v_book from public.open_books where campaign_id = p_campaign_id;
  if not found then
    return null;
  end if;
  select * into v_campaign from public.campaigns where id = p_campaign_id;

  if 'atlas' = any (v_book.chapters) then
    -- As get_player_visible_locations: description and map only when shared, DM notes and audio never, and
    -- only the pins players may see.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', l.id,
             'parent_id', l.parent_id,
             'name', l.name,
             'location_type', l.location_type,
             'player_summary', l.player_summary,
             'description', case when l.is_description_shared then private.withhold_secret_blocks(l.description) end,
             'image_url', l.image_url,
             'tags', to_jsonb(l.tags),
             'is_level', l.is_level,
             'is_battle_map', l.is_battle_map,
             'npcs_shared', l.is_npcs_shared,
             'map', case when l.is_map_shared then jsonb_build_object(
                      'url', l.map_url,
                      'layer_url', l.map_layer_url,
                      'layer_calibration', l.map_layer_calibration,
                      'plan_size', l.plan_size,
                      'scale', l.map_scale) end,
             'pins', coalesce((
                      select jsonb_agg(pin)
                        from jsonb_array_elements(coalesce(l.map_pins, '[]'::jsonb)) pin
                       where coalesce((pin->>'visible_to_players')::boolean, false)), '[]'::jsonb)
           ) order by l.sort_order nulls last, l.name), '[]'::jsonb)
      into v_places
      from public.locations l
     where l.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'location', l.id,
             l.audience = 'party', v_book.include_shared);
  end if;

  if 'folk' = any (v_book.chapters) then
    -- As get_player_visible_npcs: only the fields the DM shares, the cover while a disguise holds, the cover the
    -- party knew once it falls, and no prose (players are never shown an NPC's appearance, personality or
    -- backstory). A person whose name is not shared has no page to be on.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id,
             'name', case when s.concealed and s.disguise_name is not null then s.disguise_name else s.name end,
             'race', case when 'race' = any (s.player_visible_fields) then s.race end,
             'occupation', case when 'occupation' = any (s.player_visible_fields) then s.occupation end,
             'status', s.status,
             'relationship', s.relationship,
             'portrait_url', case
                when not ('portrait' = any (s.player_visible_fields)) then null
                when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_url
                else s.portrait_url end,
             'portrait_focal_point', case
                when not ('portrait' = any (s.player_visible_fields)) then null
                when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_focal_point
                else s.portrait_focal_point end,
             'cutout_url', case when 'portrait' = any (s.player_visible_fields) and not s.concealed then s.cutout_url end,
             'location_id', case when 'location' = any (s.player_visible_fields) then s.location_id end,
             'former_name', case when s.unmasked then s.disguise_name end,
             'former_portrait_url', case when s.unmasked and 'portrait' = any (s.player_visible_fields) then s.disguise_portrait_url end
           ) order by s.name), '[]'::jsonb)
      into v_folk
      from (
        select n.*,
          ((n.disguise_name is not null or n.disguise_portrait_url is not null) and not n.is_revealed) as concealed,
          (n.is_revealed and n.unmasked_at is not null
            and (n.disguise_name is not null or n.disguise_portrait_url is not null)) as unmasked
          from public.npcs n
         where n.campaign_id = p_campaign_id
           and 'name' = any (n.player_visible_fields)
      ) s
     where private.open_book_takes(p_campaign_id, 'npc', s.id,
             s.audience = 'party'
             -- or shared with the party through the place they live, as the projection's arm (b)
             or exists (
               select 1 from public.locations l
                where l.id = s.location_id
                  and l.is_npcs_shared
                  and l.audience = 'party'),
             v_book.include_shared);
  end if;

  if 'factions' = any (v_book.chapters) then
    -- As get_player_visible_factions: descent is the party's to know, the succession custom is not.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', f.id,
             'name', f.name,
             'faction_type', f.faction_type,
             'description', private.withhold_secret_blocks(f.description),
             'emblem_url', f.emblem_url,
             'alignment', f.alignment,
             'tags', to_jsonb(f.tags),
             'party_standing', f.party_standing,
             'descent', f.descent
           ) order by f.name), '[]'::jsonb)
      into v_factions
      from public.factions f
     where f.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'faction', f.id,
             f.audience = 'party', v_book.include_shared);
  end if;

  if 'pantheon' = any (v_book.chapters) then
    -- The book reads pantheons and deities through the same audience rule as every other chapter (DM notes on them
    -- live in entity_notes, which the book never reads) and strips the secret blocks.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id,
             'name', p.name,
             'description', private.withhold_secret_blocks(p.description),
             'emblem_url', p.emblem_url,
             'tags', to_jsonb(p.tags)
           ) order by p.name), '[]'::jsonb)
      into v_pantheons
      from public.pantheons p
     where p.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'pantheon', p.id,
             p.audience = 'party', v_book.include_shared);

    select coalesce(jsonb_agg(jsonb_build_object(
             'id', d.id,
             'pantheon_id', d.pantheon_id,
             'name', d.name,
             'titles', d.titles,
             'alternate_names', to_jsonb(d.alternate_names),
             'alignment', d.alignment,
             'symbol', d.symbol,
             'symbol_image_url', d.symbol_image_url,
             'portrait_url', d.portrait_url,
             'portrait_focal_point', d.portrait_focal_point,
             'domains', to_jsonb(d.domains),
             'portfolio', d.portfolio,
             'description', private.withhold_secret_blocks(d.description),
             'tags', to_jsonb(d.tags)
           ) order by d.name), '[]'::jsonb)
      into v_deities
      from public.deities d
     where d.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'deity', d.id,
             d.audience = 'party', v_book.include_shared);
  end if;

  if 'lore' = any (v_book.chapters) then
    -- The canon (#1226): lore the whole party can read, told as far as the whole party has been told it (the first
    -- passage with the entry, a later one once every member has heard it), and the truths known to all. Never a
    -- secret, a force, an open question or a truth known only to some.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id,
             'title', e.title,
             'lore_kind', e.lore_kind,
             'world_date', case when e.world_year is not null then jsonb_build_object(
                             'year', e.world_year, 'month', e.world_month, 'day', e.world_day) end,
             'image_url', e.image_url,
             'body', private.withhold_secret_blocks(e.body),
             'passages', (
               select coalesce(jsonb_agg(jsonb_build_object(
                        'id', p.id,
                        'title', p.title,
                        'body', private.withhold_secret_blocks(p.body)
                      ) order by p.sort_order, p.created_at), '[]'::jsonb)
                 from public.canon_lore_passages p
                where p.entry_id = e.id
                  and (p.id = (select f.id from public.canon_lore_passages f where f.entry_id = e.id
                                order by f.sort_order, f.created_at limit 1)
                       or p.audience = 'party')),
             'created_at', e.created_at
           ) order by e.world_year nulls last, e.world_month nulls last, e.world_day nulls last, e.sort_order, e.title),
           '[]'::jsonb)
      into v_lore
      from public.canon_entries e
     where e.campaign_id = p_campaign_id
       and e.part = 'lore'
       and private.open_book_takes(p_campaign_id, 'canon', e.id,
             e.audience = 'party', v_book.include_shared);

    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title) order by e.sort_order, e.created_at),
           '[]'::jsonb)
      into v_truths
      from public.canon_entries e
     where e.campaign_id = p_campaign_id
       and e.part = 'truth' and e.knowledge = 'all'
       and private.open_book_takes(p_campaign_id, 'canon', e.id, true, v_book.include_shared);
  end if;

  if 'chronicle' = any (v_book.chapters) then
    -- The Chronicle: a note linked to a session is that session's chronicle entry (#1226 story 6), with the session.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', n.id,
             'title', n.title,
             'content', private.withhold_secret_blocks(n.content),
             'tags', to_jsonb(n.tags),
             'session', case when cs.id is not null then jsonb_build_object(
                          'number', cs.number, 'title', cs.title, 'played_on', cs.played_on) end,
             'date', case when n.session_start_year is not null then jsonb_build_object(
                       'year', n.session_start_year, 'month', n.session_start_month, 'day', n.session_start_day,
                       'end_year', n.session_end_year, 'end_month', n.session_end_month, 'end_day', n.session_end_day) end,
             'real_date', n.session_real_date,
             'created_at', n.created_at
           ) order by cs.number nulls last, n.session_real_date nulls last, n.created_at), '[]'::jsonb)
      into v_sessions
      from public.notes n
      left join public.campaign_sessions cs on cs.id = n.session_id
     where n.campaign_id = p_campaign_id
       and n.session_id is not null
       and private.open_book_takes(p_campaign_id, 'note', n.id,
             n.audience = 'party', v_book.include_shared);

    -- The calendar players already read (calendar_events_select): shown events and every session. Never the
    -- DM's links to quests, encounters or places.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id,
             'title', e.title,
             'description', private.withhold_secret_blocks(e.description),
             'event_type', e.event_type,
             'year', e.year, 'month', e.month, 'day', e.day,
             'festival_day', e.festival_day,
             'is_multi_day', e.is_multi_day,
             'end_year', e.end_year, 'end_month', e.end_month, 'end_day', e.end_day,
             'color', e.color
           ) order by e.year nulls last, e.month nulls last, e.day nulls last), '[]'::jsonb)
      into v_events
      from public.calendar_events e
     where e.campaign_id = p_campaign_id
       and (e.player_visible or e.event_type = 'session');
  end if;

  -- Rich text mentions people and places by id only (entityMention stores no label), so the book carries a
  -- name for every id its own pages cite, when the whole table can already read that name: the party's
  -- characters, people under their cover, places and factions. Only cited ids: an entry the DM took out keeps
  -- its name out of the book unless released text names it. A mention of anything else stays unnamed.
  -- Cited means an entityMention in the released text, nothing else: a place's parent_id, a pin or a file name
  -- also hold ids, and reading those would name a place the DM took out (#1085 audit).
  select coalesce(array_agg(distinct c.id), '{}'::uuid[])
    into v_cited
    from (
      select jsonb_path_query(v_places, '$[*].description') #>> '{}' as doc
      union all select jsonb_path_query(v_factions, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_pantheons, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_deities, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_lore, '$[*].body') #>> '{}'
      union all select jsonb_path_query(v_lore, '$[*].passages[*].body') #>> '{}'
      union all select jsonb_path_query(v_sessions, '$[*].content') #>> '{}'
      union all select jsonb_path_query(v_events, '$[*].description') #>> '{}'
    ) t
    cross join lateral unnest(private.open_book_mentions(t.doc)) as c(id);

  select coalesce(jsonb_object_agg(x.id::text, x.name), '{}'::jsonb)
    into v_names
    from (
      select pm.id, pm.name from public.party_members pm where pm.campaign_id = p_campaign_id
      union all
      select n.id,
             case when (n.disguise_name is not null or n.disguise_portrait_url is not null) and not n.is_revealed
                       and n.disguise_name is not null
                  then n.disguise_name else n.name end
        from public.npcs n
       where n.campaign_id = p_campaign_id
         and 'name' = any (n.player_visible_fields)
         and (n.audience = 'party'
              or exists (
                select 1 from public.locations l
                 where l.id = n.location_id
                   and l.is_npcs_shared
                   and l.audience = 'party'))
      union all
      select l.id, l.name from public.locations l
       where l.campaign_id = p_campaign_id and l.audience = 'party'
      union all
      select f.id, f.name from public.factions f
       where f.campaign_id = p_campaign_id and f.audience = 'party'
    ) x
   where x.name is not null
     and x.id = any (v_cited);

  -- World Web (#1084): the ties between two entries that are both in the book, as cross-references. The book
  -- never runs ahead of the table: a link only once the whole party knows it, a record by the rule the player
  -- projection already applies (a membership once the whole party knows it, never a disguised NPC's; a home only where
  -- the NPC's location is shared).
  -- A tie to anything not in this release is left out, so a reader can follow every one to its page.
  select coalesce(array_agg(distinct x.id), '{}'::uuid[]) into v_entry_ids
    from (
      select (e->>'id')::uuid as id from jsonb_array_elements(v_places) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_folk) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_factions) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_deities) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_lore) e
    ) x;

  -- A disguised NPC is in the book under the cover; the true one's allegiances and family stay out until it falls.
  select coalesce(array_agg(n.id), '{}'::uuid[]) into v_concealed
    from public.npcs n
   where n.campaign_id = p_campaign_id and not n.is_revealed
     and (n.disguise_name is not null or n.disguise_portrait_url is not null);

  select coalesce(jsonb_agg(jsonb_build_object(
           'source', t.source, 'type', t.type,
           'from_kind', t.from_kind, 'from_id', t.from_id, 'to_kind', t.to_kind, 'to_id', t.to_id,
           'told', t.told)
           order by t.source, t.type, t.from_id, t.to_id), '[]'::jsonb)
    into v_ties
    from (
      select 'link' as source, l.type, l.from_kind, l.from_id, l.to_kind, l.to_id, nullif(l.told, '') as told
        from public.world_links l
       where l.campaign_id = p_campaign_id and l.audience = 'party'
      union all
      select 'membership', 'member_of', 'npc', m.npc_id, 'faction', m.faction_id, null
        from public.faction_npcs m join public.factions f on f.id = m.faction_id
       where f.campaign_id = p_campaign_id
         and m.audience = 'party'
         and m.npc_id <> all (v_concealed)
      union all
      select 'npc_home', 'lives_in', 'npc', n.id, 'location', n.location_id, null
        from public.npcs n
       where n.campaign_id = p_campaign_id and n.location_id is not null and 'location' = any (n.player_visible_fields)
      union all
      select 'seat', 'seat', 'faction', f.id, 'location', f.seat_location_id, null
        from public.factions f where f.campaign_id = p_campaign_id and f.seat_location_id is not null
      union all
      select 'kin', k.kind || '_of', 'npc', k.from_npc_id, 'npc', k.to_npc_id, null
        from public.kin_links k
       where k.campaign_id = p_campaign_id and k.from_npc_id is not null and k.to_npc_id is not null
         and k.from_npc_id <> all (v_concealed) and k.to_npc_id <> all (v_concealed)
    ) t
   where t.from_id = any (v_entry_ids) and t.to_id = any (v_entry_ids);

  return jsonb_build_object(
    'v', 2,
    'book', jsonb_build_object(
      'title', v_book.title,
      'subtitle', v_book.subtitle,
      'cover_art', v_book.cover_art,
      'cover_image_url', v_book.cover_image_url,
      'leather', v_book.leather,
      'chapters', to_jsonb(v_book.chapters),
      'campaign_name', v_campaign.name),
    'calendar', jsonb_build_object(
      'calendar_id', v_campaign.calendar_id,
      'custom_calendar', v_campaign.custom_calendar,
      'current', jsonb_build_object('year', v_campaign.current_year, 'month', v_campaign.current_month, 'day', v_campaign.current_day)),
    'places', v_places,
    'folk', v_folk,
    'factions', v_factions,
    'pantheons', v_pantheons,
    'deities', v_deities,
    'lore', v_lore,
    'truths', v_truths,
    'sessions', v_sessions,
    'events', v_events,
    'names', v_names,
    'ties', v_ties,
    'stats', jsonb_build_object(
      'places', jsonb_array_length(v_places),
      'folk', jsonb_array_length(v_folk),
      'factions', jsonb_array_length(v_factions),
      'pantheons', jsonb_array_length(v_pantheons),
      'deities', jsonb_array_length(v_deities),
      'lore', jsonb_array_length(v_lore),
      'truths', jsonb_array_length(v_truths),
      'sessions', jsonb_array_length(v_sessions),
      'events', jsonb_array_length(v_events))
  );
end;
$function$

;

-- ── Writers and the reveal log ───────────────────────────────────────────────────────────────────────────────────
-- A player's passage: the same guard, minus the party-join exemption (a join no longer widens a passage), and the
-- named characters are checked on `audience_members`.
CREATE OR REPLACE FUNCTION private.guard_player_passage()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- A server write (the AI table telling a passage, a demo copy, a content move) has no signed-in user and is not a
  -- player's; the DM may do anything here.
  if (select auth.uid()) is null or private.is_campaign_dm(new.campaign_id) then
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
     or exists (select 1 from unnest(new.audience_members) m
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
$function$;

-- A passage told: who is in its audience at the table learned it now.
CREATE OR REPLACE FUNCTION private.record_passage_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.told_at is null then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.in_audience(new.audience, new.audience_members, pm.id)),
    p_canon_passage_id => new.id);
  return null;
end;
$function$;

create trigger canon_entries_record_reveals_update
  after update of audience, audience_members, revealed_at, knowledge on public.canon_entries
  for each row
  when (new.part = any (array['secret', 'truth', 'lore'])
        and (new.audience is distinct from old.audience
             or new.audience_members is distinct from old.audience_members
             or new.revealed_at is distinct from old.revealed_at
             or new.knowledge is distinct from old.knowledge))
  execute function private.record_canon_entry_reveals();
create trigger canon_lore_passages_record_reveals_update
  after update of audience, audience_members, told_at on public.canon_lore_passages
  for each row
  when (new.told_at is not null
        and (new.audience is distinct from old.audience
             or new.audience_members is distinct from old.audience_members
             or new.told_at is distinct from old.told_at))
  execute function private.record_passage_reveals();

-- ── The one thing a join did that is not visibility ──────────────────────────────────────────────────────────────
-- A truth told to all is known to a character who joins later: logged as inherited (approximate, at the truth's first
-- moment), so no later edit of the truth reads as news to them.
CREATE OR REPLACE FUNCTION private.inherit_party_truths(p_campaign_id uuid, p_joined uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_party uuid[];
begin
  -- A campaign being deleted takes its rows with it; touching them mid-cascade is not ours to do.
  if p_campaign_id is null or not exists (select 1 from public.campaigns c where c.id = p_campaign_id) then
    return;
  end if;
  -- Only the characters that just joined: everyone else already has these rows.
  select coalesce(array_agg(m), '{}') into v_party
    from unnest(private.active_party(p_campaign_id)) m
   where m = any (p_joined);
  if cardinality(v_party) = 0 then
    return;
  end if;
  perform private.log_reveals(p_campaign_id, v_party, p_canon_entry_id => e.id, p_inherited => true)
     from public.canon_entries e
    where e.campaign_id = p_campaign_id and e.part = 'truth' and e.knowledge = 'all' and e.revealed_at is not null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.party_inherits_truths()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_campaign uuid;
  v_joined uuid[];
begin
  if tg_op = 'UPDATE' then
    -- Attached to one campaign, detached from another (`attach_party_member_to_campaign` and its siblings).
    perform private.inherit_party_truths(new.campaign_id, array[new.id]);
    return null;
  end if;
  -- Statement-level for inserts, so a campaign copy inserting a party is handled once per campaign.
  for v_campaign, v_joined in select c.campaign_id, array_agg(c.id) from changed c where c.campaign_id is not null group by c.campaign_id loop
    perform private.inherit_party_truths(v_campaign, v_joined);
  end loop;
  return null;
end;
$function$;

create trigger party_members_inherit_truths_insert
  after insert on public.party_members
  referencing new table as changed
  for each statement execute function private.party_inherits_truths();
create trigger party_members_inherit_truths_move
  after update of campaign_id on public.party_members
  for each row when (new.campaign_id is distinct from old.campaign_id)
  execute function private.party_inherits_truths();

-- ── An inherited reveal is said in the call, not in a session setting ────────────────────────────────────────────
-- `log_reveals` used to learn that a reveal was inherited (logged at the thing's first moment, approximate) from the
-- `grimoire.party_join` setting, which each caller switched on and back off around the call. The latch's join was the
-- first such caller and is gone; the three that remain say it as an argument instead, so nothing set elsewhere can
-- leak into an ordinary share. A new trailing parameter would make a second overload, so the function is replaced.
drop function private.log_reveals(uuid, uuid[], uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid);

CREATE FUNCTION private.log_reveals(p_campaign_id uuid, p_members uuid[], p_npc_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid, p_document_id uuid DEFAULT NULL::uuid, p_note_id uuid DEFAULT NULL::uuid, p_puzzle_id uuid DEFAULT NULL::uuid, p_quest_beat_id uuid DEFAULT NULL::uuid, p_notice_board_id uuid DEFAULT NULL::uuid, p_notice_board_pin_id uuid DEFAULT NULL::uuid, p_discovered_monster_id uuid DEFAULT NULL::uuid, p_canon_entry_id uuid DEFAULT NULL::uuid, p_canon_passage_id uuid DEFAULT NULL::uuid, p_inherited boolean DEFAULT false)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into public.reveals (campaign_id, party_member_id, npc_id, location_id, document_id, note_id, puzzle_id,
    quest_beat_id, notice_board_id, notice_board_pin_id, discovered_monster_id, canon_entry_id, canon_passage_id,
    revealed_at, session_id, approximate)
  select p_campaign_id, pm.id, p_npc_id, p_location_id, p_document_id, p_note_id, p_puzzle_id, p_quest_beat_id,
         p_notice_board_id, p_notice_board_pin_id, p_discovered_monster_id, p_canon_entry_id, p_canon_passage_id,
         case when p_inherited then coalesce(f.revealed_at, now()) else now() end,
         case when p_inherited then f.session_id end,
         coalesce(p_inherited, false)
    from public.party_members pm
    left join lateral (
      -- Read only for an inherited reveal (a one-time filter, so an ordinary share never scans the log).
      select r.revealed_at, r.session_id from public.reveals r
       where p_inherited and r.campaign_id = p_campaign_id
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
$function$;

revoke execute on function private.log_reveals(uuid, uuid[], uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tell_party_canon_truth(p_entry_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_entry public.canon_entries%rowtype;
  v_member uuid;
  v_added integer;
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
    perform private.log_reveals(v_entry.campaign_id, array[v_member], p_canon_entry_id => v_entry.id, p_inherited => true);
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
$function$;

CREATE OR REPLACE FUNCTION private.record_faction_join_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_campaign uuid;
begin
  select f.campaign_id into v_campaign from public.factions f where f.id = new.faction_id;
  if v_campaign is null then
    return null;
  end if;
  perform private.log_reveals(v_campaign, array[new.party_member_id], p_canon_entry_id => e.id, p_inherited => true)
     from public.canon_entries e
    where e.campaign_id = v_campaign
      and e.part = 'truth' and e.knowledge = 'some' and e.revealed_at is not null
      and exists (select 1 from public.world_links l
                   where l.from_canon_entry_id = e.id and l.type = 'known_to' and l.to_faction_id = new.faction_id);
  return null;
end;
$function$;

-- Trigger and internal helpers: nobody calls them directly.
revoke execute on function private.inherit_party_truths(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function private.party_inherits_truths() from public, anon, authenticated;

-- ── The latch is gone ────────────────────────────────────────────────────────────────────────────────────────────
drop function private.party_shares_follow_members();
drop function private.reconcile_party_shares(uuid);
drop function private.stamp_shared_with_party();
drop function private.in_audience(boolean, uuid[], uuid);
drop function private.open_book_whole_party(uuid[], uuid[]);
