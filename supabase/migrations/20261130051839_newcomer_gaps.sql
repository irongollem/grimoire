-- #1292 6e: when a character joins, the DM is offered what the others were told and this one was not.
--
-- The decision (issue #1292): "A share kept from one character is not handed to their replacement. Instead, when a
-- character joins, the DM gets a prompt: what was shared with every other character but not this one ('Brakka doesn't
-- know: X, Y; share or keep?'), per item or all at once. It's computed on demand, so nothing is stored."
--
-- No table or column is created, so the three questions CLAUDE.md asks of a new table are answered once:
--   1. Where does this fact live today? In `audience` + `audience_members` on every shareable row, read in place.
--   2. Why can no existing table hold it? Nothing is held: a gap is a question asked of those columns each time.
--   3. What does it replace? Nothing. The explicit-audience rule of #1259 stands (nothing is widened on a join);
--      this only lets the DM do the widening, per row, on purpose.
--
-- A GAP for a character is a row of their campaign with audience 'members' that does not list them while every OTHER
-- active character (`private.active_party`, at least one) is listed. A row for 'party' reaches them already; a row for
-- nobody, or for some of the others, was a choice about them or about someone else, not an oversight.
--
-- Both functions are SECURITY DEFINER, for two reasons RLS cannot meet: `private.log_reveals` (the inherited log below)
-- is not executable by `authenticated`, and a caller who cannot see the character at all (a stranger) must be
-- refused with 42501 like a player, not handed an empty list that reads as "no gaps". The DM check is therefore
-- the first act of each, derived from `auth.uid()` through `private.is_campaign_dm` (total: never NULL), before
-- anything is read or written. Both are in supabase/tests/definer_refusal_registry.test.sql.

-- The tables that hold an audience, in one place. A table that gains `audience_members` and is not listed here fails
-- supabase/tests/newcomer_gaps.test.sql, so a new shareable table cannot be silently missing from the DM's prompt.
create or replace function private.newcomer_kinds()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'canon_entries', 'canon_lore_passages', 'crafting_recipes', 'deities', 'discovered_monsters',
    'faction_npcs', 'faction_party_members', 'factions', 'locations', 'notes', 'npc_memories', 'npcs',
    'pantheons', 'puzzle_rooms', 'quest_beats', 'scriptorium_documents', 'world_links'
  ]::text[];
$$;

-- THE rule, written once: this row is shared with every other character and not with this one. Total, never NULL:
-- a missing list or audience is "not a gap".
create or replace function private.is_newcomer_gap(
  p_audience public.audience, p_members uuid[], p_others uuid[], p_member uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_audience = 'members'
    and not (p_member = any (coalesce(p_members, '{}'::uuid[])))
    and cardinality(coalesce(p_others, '{}'::uuid[])) > 0
    and coalesce(p_others, '{}'::uuid[]) <@ coalesce(p_members, '{}'::uuid[]),
    false);
$$;

-- What the DM reads for a passage or a memory: its text without markup, one line, short.
create or replace function private.newcomer_excerpt(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when length(s) > 60 then left(s, 59) || '…'
    else s
  end
  from (select btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')) as s) t;
$$;

-- The name of whatever a link or a membership points at (ids are uuids, so at most one table matches).
create or replace function private.newcomer_entity_name(p_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select n.name from public.npcs n where n.id = p_id),
    (select m.name from public.party_members m where m.id = p_id),
    (select f.name from public.factions f where f.id = p_id),
    (select l.name from public.locations l where l.id = p_id),
    (select d.name from public.deities d where d.id = p_id),
    (select i.name from public.items i where i.id = p_id),
    (select c.title from public.canon_entries c where c.id = p_id),
    'Unknown');
$$;

-- Every audience row of a campaign that is a gap for p_member, with its label and the page it lives on. The gap
-- rule is applied in each branch's own WHERE, so the labels (several lookups a row) are only worked out for rows
-- that are gaps, not for every audience row of the campaign.
create or replace function private.newcomer_rows(p_campaign_id uuid, p_others uuid[], p_member uuid)
returns table (kind text, id uuid, label text, parent_kind text, parent_id uuid)
language sql
stable
set search_path = ''
as $$
  select 'canon_entries', e.id, coalesce(nullif(e.title, ''), 'Untitled'), null::text, null::uuid
    from public.canon_entries e where e.campaign_id = p_campaign_id
     and private.is_newcomer_gap(e.audience, e.audience_members, p_others, p_member)
  union all
  select 'canon_lore_passages', p.id,
         coalesce(nullif(e.title, ''), 'Untitled') || ': ' || private.newcomer_excerpt(p.body),
         'canon_entries', p.entry_id
    from public.canon_lore_passages p
    join public.canon_entries e on e.id = p.entry_id
   where p.campaign_id = p_campaign_id
     and private.is_newcomer_gap(p.audience, p.audience_members, p_others, p_member)
  union all
  select 'crafting_recipes', r.id, coalesce(nullif(r.name, ''), 'Untitled'), null, null
    from public.crafting_recipes r where r.campaign_id = p_campaign_id
     and private.is_newcomer_gap(r.audience, r.audience_members, p_others, p_member)
  union all
  select 'deities', d.id, coalesce(nullif(d.name, ''), 'Untitled'), null, null
    from public.deities d where d.campaign_id = p_campaign_id
     and private.is_newcomer_gap(d.audience, d.audience_members, p_others, p_member)
  union all
  select 'discovered_monsters', dm.id,
         coalesce(nullif(m.name, ''), nullif(lm.name, ''), 'Unknown creature'), null, null
    from public.discovered_monsters dm
    left join public.monsters m on m.id = dm.monster_id
    left join public.library_monsters lm on lm.id = dm.library_monster_id
   where dm.campaign_id = p_campaign_id
     and private.is_newcomer_gap(dm.audience, dm.audience_members, p_others, p_member)
  union all
  select 'faction_npcs', fn.id, private.newcomer_entity_name(fn.npc_id) || ' in ' || coalesce(nullif(f.name, ''), 'Untitled'),
         'factions', fn.faction_id
    from public.faction_npcs fn
    join public.factions f on f.id = fn.faction_id
   where f.campaign_id = p_campaign_id
     and private.is_newcomer_gap(fn.audience, fn.audience_members, p_others, p_member)
  union all
  select 'faction_party_members', fp.id, private.newcomer_entity_name(fp.party_member_id) || ' in ' || coalesce(nullif(f.name, ''), 'Untitled'),
         'factions', fp.faction_id
    from public.faction_party_members fp
    join public.factions f on f.id = fp.faction_id
   where f.campaign_id = p_campaign_id
     and private.is_newcomer_gap(fp.audience, fp.audience_members, p_others, p_member)
  union all
  select 'factions', f.id, coalesce(nullif(f.name, ''), 'Untitled'), null, null
    from public.factions f where f.campaign_id = p_campaign_id
     and private.is_newcomer_gap(f.audience, f.audience_members, p_others, p_member)
  union all
  select 'locations', l.id, coalesce(nullif(l.name, ''), 'Untitled'), null, null
    from public.locations l where l.campaign_id = p_campaign_id
     and private.is_newcomer_gap(l.audience, l.audience_members, p_others, p_member)
  union all
  select 'notes', n.id, coalesce(nullif(n.title, ''), 'Untitled'), null, null
    from public.notes n where n.campaign_id = p_campaign_id
     and private.is_newcomer_gap(n.audience, n.audience_members, p_others, p_member)
  union all
  select 'npc_memories', nm.id,
         coalesce(nullif(n.name, ''), 'Untitled') || ': ' || private.newcomer_excerpt(nm.body),
         'npcs', nm.npc_id
    from public.npc_memories nm
    join public.npcs n on n.id = nm.npc_id
   where nm.campaign_id = p_campaign_id
     and private.is_newcomer_gap(nm.audience, nm.audience_members, p_others, p_member)
  union all
  select 'npcs', n.id, coalesce(nullif(n.name, ''), 'Untitled'), null, null
    from public.npcs n where n.campaign_id = p_campaign_id
     and private.is_newcomer_gap(n.audience, n.audience_members, p_others, p_member)
  union all
  select 'pantheons', pa.id, coalesce(nullif(pa.name, ''), 'Untitled'), null, null
    from public.pantheons pa where pa.campaign_id = p_campaign_id
     and private.is_newcomer_gap(pa.audience, pa.audience_members, p_others, p_member)
  union all
  select 'puzzle_rooms', pz.id, coalesce(nullif(pz.name, ''), 'Untitled'), null, null
    from public.puzzle_rooms pz where pz.campaign_id = p_campaign_id
     and private.is_newcomer_gap(pz.audience, pz.audience_members, p_others, p_member)
  union all
  select 'quest_beats', b.id, coalesce(nullif(b.title, ''), 'Untitled'), 'quests', b.quest_id
    from public.quest_beats b where b.campaign_id = p_campaign_id
     and private.is_newcomer_gap(b.audience, b.audience_members, p_others, p_member)
  union all
  select 'scriptorium_documents', sd.id, coalesce(nullif(sd.title, ''), 'Untitled'), null, null
    from public.scriptorium_documents sd where sd.campaign_id = p_campaign_id
     and private.is_newcomer_gap(sd.audience, sd.audience_members, p_others, p_member)
  union all
  select 'world_links', w.id,
         private.newcomer_entity_name(w.from_id) || ' → ' || private.newcomer_entity_name(w.to_id),
         case w.from_kind
           when 'npc' then 'npcs' when 'party_member' then 'party_members' when 'faction' then 'factions'
           when 'location' then 'locations' when 'deity' then 'deities' when 'item' then 'items'
           when 'canon' then 'canon_entries' end,
         w.from_id
    from public.world_links w where w.campaign_id = p_campaign_id
     and private.is_newcomer_gap(w.audience, w.audience_members, p_others, p_member);
$$;

create or replace function public.get_newcomer_gaps(p_party_member_id uuid)
returns table (kind text, id uuid, label text, parent_kind text, parent_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  v_others uuid[];
begin
  select pm.campaign_id into v_campaign from public.party_members pm where pm.id = p_party_member_id;
  if v_campaign is null then
    return;
  end if;
  if not coalesce(private.is_campaign_dm(v_campaign), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- A fallen character is not someone to share with.
  if exists (select 1 from public.character_memorials cm
              where cm.party_member_id = p_party_member_id and cm.restored_at is null) then
    return;
  end if;
  v_others := array_remove(private.active_party(v_campaign), p_party_member_id);

  return query
    select r.kind, r.id, r.label, r.parent_kind, r.parent_id
      from private.newcomer_rows(v_campaign, v_others, p_party_member_id) r
     order by r.kind, r.label, r.id;
end;
$$;

create or replace function public.share_with_newcomer(p_party_member_id uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign uuid;
  r record;
  v_changed integer := 0;
  v_rows integer;
begin
  select pm.campaign_id into v_campaign from public.party_members pm where pm.id = p_party_member_id;
  if v_campaign is null then
    return 0;
  end if;
  if not coalesce(private.is_campaign_dm(v_campaign), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be an array of {kind, id}' using errcode = '22023';
  end if;
  -- Refuse a kind we do not know before changing anything.
  for r in select distinct i.kind from jsonb_to_recordset(p_items) as i(kind text, id uuid) loop
    if r.kind is null or not (r.kind = any (private.newcomer_kinds())) then
      raise exception 'Unknown kind %', r.kind using errcode = '22023';
    end if;
  end loop;

  -- Only what is still a gap is shared (the same rule as the prompt, re-asked); anything else is ignored.
  for r in
    select g.kind, g.id
      from public.get_newcomer_gaps(p_party_member_id) g
      join (select distinct i.kind, i.id from jsonb_to_recordset(p_items) as i(kind text, id uuid)) want
        on want.kind = g.kind and want.id = g.id
  loop
    -- A late joiner's inherited shares are not news: log the reveal as inherited first, so the first insert wins
    -- and the update trigger's own log (a plain reveal) does nothing.
    case r.kind
      when 'npcs' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_npc_id => r.id, p_inherited => true);
      when 'locations' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_location_id => r.id, p_inherited => true);
      when 'scriptorium_documents' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_document_id => r.id, p_inherited => true);
      when 'notes' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_note_id => r.id, p_inherited => true);
      when 'puzzle_rooms' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_puzzle_id => r.id, p_inherited => true);
      when 'quest_beats' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_quest_beat_id => r.id, p_inherited => true);
      when 'discovered_monsters' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_discovered_monster_id => r.id, p_inherited => true);
      when 'canon_entries' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_canon_entry_id => r.id, p_inherited => true);
      when 'canon_lore_passages' then
        perform private.log_reveals(v_campaign, array[p_party_member_id], p_canon_passage_id => r.id, p_inherited => true);
      else
        null; -- the other kinds keep no reveal log
    end case;

    -- A gap names every other active character, so adding this one names the whole party: the row becomes the
    -- party's (a character who joins later reads it with no write). Nothing else is ever written here.
    -- `r.kind` is one of private.newcomer_kinds() (checked above), so %I names a real table.
    execute format(
      $f$update public.%I t set audience = 'party'::public.audience, audience_members = '{}'::uuid[] where t.id = $1$f$,
      r.kind)
      using r.id;
    get diagnostics v_rows = row_count;
    v_changed := v_changed + v_rows;
  end loop;

  return v_changed;
end;
$$;

revoke execute on function public.get_newcomer_gaps(uuid) from public, anon;
grant execute on function public.get_newcomer_gaps(uuid) to authenticated, service_role;
revoke execute on function public.share_with_newcomer(uuid, jsonb) from public, anon;
grant execute on function public.share_with_newcomer(uuid, jsonb) to authenticated, service_role;
