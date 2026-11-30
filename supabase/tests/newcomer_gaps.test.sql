begin;

create extension if not exists pgtap with schema extensions;
select plan(36);

-- #1292 6e: when a character joins, the DM is offered what every other character was told and this one was not
-- (get_newcomer_gaps) and may share it (share_with_newcomer). Computed on demand; nothing is stored.
--
-- Campaign 10: the DM, Tansy, Bram, Fen (fallen), Newt (the newcomer) and Pip (fallen, so someone to share with no
-- longer). One row of every kind that holds an audience is shared with Tansy and Bram only (a gap for Newt), plus the
-- rows that are NOT gaps: shared with some of the others, with the party, with nobody, with a fallen character in
-- Bram's place. Campaign 20: a lone character, who has no "other" to have been told alongside.

create function pg_temp.u(n int) returns uuid language sql as $$
  select ('1292f000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select pg_temp.u(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'newcomer-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 5) n;
-- 1 dm · 2 Tansy's player · 3 Bram's player · 4 stranger · 5 Newt's player

insert into public.campaigns (id, user_id, name, game_system) values
  (pg_temp.u(10), pg_temp.u(1), 'The Kind Country', 'dnd5e-2014'),
  (pg_temp.u(20), pg_temp.u(1), 'Alone', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  (pg_temp.u(11), pg_temp.u(2), pg_temp.u(2), pg_temp.u(10), 'Tansy', '2014'),
  (pg_temp.u(12), pg_temp.u(3), pg_temp.u(3), pg_temp.u(10), 'Bram', '2014'),
  (pg_temp.u(13), pg_temp.u(1), null, pg_temp.u(10), 'Fen', '2014'),
  (pg_temp.u(14), pg_temp.u(5), pg_temp.u(5), pg_temp.u(10), 'Newt', '2014'),
  (pg_temp.u(15), pg_temp.u(1), null, pg_temp.u(10), 'Pip', '2014'),
  (pg_temp.u(21), pg_temp.u(1), null, pg_temp.u(20), 'Solo', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  (pg_temp.u(10), pg_temp.u(1), 'dm', 'DM', null),
  (pg_temp.u(20), pg_temp.u(1), 'dm', 'DM', null),
  (pg_temp.u(10), pg_temp.u(2), 'player', 'T', pg_temp.u(11)),
  (pg_temp.u(10), pg_temp.u(3), 'player', 'B', pg_temp.u(12)),
  (pg_temp.u(10), pg_temp.u(5), 'player', 'N', pg_temp.u(14))
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;
insert into public.character_memorials (party_member_id, campaign_id, owner_user_id, kind, character_name, campaign_name) values
  (pg_temp.u(13), pg_temp.u(10), pg_temp.u(1), 'fallen', 'Fen', 'The Kind Country'),
  (pg_temp.u(15), pg_temp.u(10), pg_temp.u(1), 'fallen', 'Pip', 'The Kind Country');

-- Shared with Tansy and Bram, the two active characters other than Newt: one row of every kind.
create temp table tb as select array[pg_temp.u(11), pg_temp.u(12)]::uuid[] as m;

insert into public.npcs (id, user_id, campaign_id, name, audience, audience_members) values
  (pg_temp.u(100), pg_temp.u(1), pg_temp.u(10), 'npc-all', 'members', (select m from tb)),
  (pg_temp.u(101), pg_temp.u(1), pg_temp.u(10), 'npc-some', 'members', array[pg_temp.u(11)]),
  (pg_temp.u(102), pg_temp.u(1), pg_temp.u(10), 'npc-party', 'party', '{}'),
  (pg_temp.u(103), pg_temp.u(1), pg_temp.u(10), 'npc-nobody', 'nobody', '{}'),
  -- Fen has fallen: listing her does not stand in for Bram, so this is NOT a gap...
  (pg_temp.u(104), pg_temp.u(1), pg_temp.u(10), 'npc-fen-for-bram', 'members', array[pg_temp.u(11), pg_temp.u(13)]),
  -- ...and Fen being absent from a list that names the two active others does not block one.
  (pg_temp.u(105), pg_temp.u(1), pg_temp.u(10), 'npc-with-fen', 'members', array[pg_temp.u(11), pg_temp.u(12), pg_temp.u(13)]),
  -- Newt is already told this one, with Tansy and Bram: not a gap for Newt.
  (pg_temp.u(106), pg_temp.u(1), pg_temp.u(10), 'npc-newt-has', 'members', array[pg_temp.u(11), pg_temp.u(12), pg_temp.u(14)]);
insert into public.canon_entries (id, campaign_id, user_id, part, title, audience, audience_members) values
  (pg_temp.u(110), pg_temp.u(10), pg_temp.u(1), 'lore', 'lore-all', 'members', (select m from tb));
insert into public.canon_lore_passages (id, user_id, campaign_id, entry_id, body, sort_order, author_id, told_at, audience, audience_members) values
  (pg_temp.u(111), pg_temp.u(1), pg_temp.u(10), pg_temp.u(110), '<p>The   bridge was <b>never</b> built.</p>', 0, pg_temp.u(1), now(), 'members', (select m from tb));
insert into public.crafting_recipes (id, user_id, campaign_id, name, audience, audience_members) values
  (pg_temp.u(112), pg_temp.u(1), pg_temp.u(10), 'recipe-all', 'members', (select m from tb));
insert into public.deities (id, user_id, campaign_id, name, audience, audience_members) values
  (pg_temp.u(113), pg_temp.u(1), pg_temp.u(10), 'deity-all', 'members', (select m from tb));
insert into public.monsters (id, user_id, name) values (pg_temp.u(114), pg_temp.u(1), 'monster-all');
insert into public.discovered_monsters (id, campaign_id, monster_id, audience, audience_members) values
  (pg_temp.u(115), pg_temp.u(10), pg_temp.u(114), 'members', (select m from tb));
insert into public.factions (id, user_id, campaign_id, name, audience, audience_members) values
  (pg_temp.u(116), pg_temp.u(1), pg_temp.u(10), 'faction-all', 'members', (select m from tb));
insert into public.faction_npcs (id, user_id, faction_id, npc_id, role, audience, audience_members) values
  (pg_temp.u(117), pg_temp.u(1), pg_temp.u(116), pg_temp.u(100), 'spy', 'members', (select m from tb));
insert into public.faction_party_members (id, user_id, faction_id, party_member_id, role, audience, audience_members) values
  (pg_temp.u(118), pg_temp.u(1), pg_temp.u(116), pg_temp.u(11), 'member', 'members', (select m from tb));
insert into public.locations (id, user_id, campaign_id, name, location_type, audience, audience_members) values
  (pg_temp.u(119), pg_temp.u(1), pg_temp.u(10), 'place-all', 'town', 'members', (select m from tb));
insert into public.notes (id, user_id, campaign_id, title, audience, audience_members) values
  (pg_temp.u(120), pg_temp.u(1), pg_temp.u(10), 'note-all', 'members', (select m from tb));
insert into public.npc_memories (id, campaign_id, npc_id, kind, body, audience, audience_members) values
  (pg_temp.u(121), pg_temp.u(10), pg_temp.u(100), 'learned', '<p>Saw the king leave.</p>', 'members', (select m from tb));
insert into public.pantheons (id, user_id, campaign_id, name, audience, audience_members) values
  (pg_temp.u(122), pg_temp.u(1), pg_temp.u(10), 'pantheon-all', 'members', (select m from tb));
insert into public.puzzle_rooms (id, user_id, campaign_id, name, audience, audience_members) values
  (pg_temp.u(123), pg_temp.u(1), pg_temp.u(10), 'puzzle-all', 'members', (select m from tb));
insert into public.quests (id, user_id, campaign_id, title, status) values (pg_temp.u(124), pg_temp.u(1), pg_temp.u(10), 'quest-x', 'active');
insert into public.quest_beats (id, quest_id, campaign_id, title, visibility, audience, audience_members) values
  (pg_temp.u(125), pg_temp.u(124), pg_temp.u(10), 'beat-all', 'revealed', 'members', (select m from tb));
insert into public.scriptorium_documents (id, user_id, campaign_id, title, audience, audience_members) values
  (pg_temp.u(126), pg_temp.u(1), pg_temp.u(10), 'doc-all', 'members', (select m from tb));
insert into public.world_links (id, user_id, campaign_id, from_kind, from_npc_id, to_kind, to_npc_id, type, audience, audience_members) values
  (pg_temp.u(127), pg_temp.u(1), pg_temp.u(10), 'npc', pg_temp.u(100), 'npc', pg_temp.u(101), 'ally', 'members', (select m from tb));
-- Campaign 20: Solo is the only character. A row for someone else is no "everyone but Solo".
insert into public.notes (id, user_id, campaign_id, title, audience, audience_members) values
  (pg_temp.u(130), pg_temp.u(1), pg_temp.u(20), 'note-for-a-ghost', 'members', array[pg_temp.u(99)]);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_user), true);
$$;
-- The sqlstate a statement raises, or 'ok' when it runs.
create function pg_temp.raises(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
create function pg_temp.items(p_pairs text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', split_part(x, '/', 1), 'id', split_part(x, '/', 2))), '[]'::jsonb) from unnest(p_pairs) x;
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ── Coverage: every table that holds an audience is one the prompt knows ───────────────────────────────────────
select is(
  (select array_agg(c.table_name::text order by c.table_name::text) from information_schema.columns c
     join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'audience_members'),
  (select array_agg(k order by k) from unnest(private.newcomer_kinds()) k),
  'every public table with audience_members is a kind the newcomer prompt covers (fails when a table gains the column and private.newcomer_kinds() is not extended)');

set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));

-- ── The canonical case: what Tansy and Bram were told and the replacement was not ──────────────────────────────
select is(
  (select array_agg(distinct g.kind order by g.kind) from public.get_newcomer_gaps(pg_temp.u(14)) g),
  (select array_agg(k order by k) from unnest(private.newcomer_kinds()) k),
  'the DM is offered a row of every kind shared with all the others and not Newt (fails when a kind is dropped from the union)');
select is(
  (select string_agg(g.label, ' | ' order by g.label) from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind = 'npcs'),
  'npc-all | npc-with-fen',
  'a row shared with every active other is a gap even when a fallen character is also listed; one that names a fallen character in an active one''s place is not; neither are some-of-the-others, party, nobody, or one Newt already has (fails when the rule is loosened or tightened)');
select is(
  (select count(*)::int from public.get_newcomer_gaps(pg_temp.u(14))), 18,
  'eighteen gaps in all: one per kind and the second npc');
select is(
  (select g.label from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind = 'canon_lore_passages'),
  'lore-all: The bridge was never built.',
  'a lore passage reads as its entry''s title and a markup-free excerpt');
select is(
  (select g.label from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind = 'npc_memories'),
  'npc-all: Saw the king leave.',
  'an NPC memory reads as the NPC and an excerpt');
select is(
  (select g.label from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind = 'world_links'),
  'npc-all → npc-some',
  'a world link reads "A → B"');
select is(
  (select g.label from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind = 'faction_npcs'),
  'npc-all in faction-all',
  'a faction NPC reads "Name in Faction"');
select is(
  (select g.label from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind = 'faction_party_members'),
  'Tansy in faction-all',
  'a faction character reads "Name in Faction"');
select results_eq(
  $$ select g.kind, g.parent_kind, g.parent_id from public.get_newcomer_gaps(pg_temp.u(14)) g
      where g.kind in ('canon_lore_passages', 'npc_memories', 'quest_beats', 'world_links', 'faction_npcs', 'faction_party_members', 'npcs')
      order by g.kind $$,
  $$ values ('canon_lore_passages', 'canon_entries', pg_temp.u(110)),
            ('faction_npcs', 'factions', pg_temp.u(116)),
            ('faction_party_members', 'factions', pg_temp.u(116)),
            ('npc_memories', 'npcs', pg_temp.u(100)),
            ('npcs', null::text, null::uuid), ('npcs', null, null),
            ('quest_beats', 'quests', pg_temp.u(124)),
            ('world_links', 'npcs', pg_temp.u(100)) $$,
  'a row with no page of its own names the one it lives on, and a row with a page names none');
select is(
  (select array_agg(g.kind || '/' || g.label order by g.kind, g.label) from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind in ('npcs', 'notes', 'locations')),
  array['locations/place-all', 'notes/note-all', 'npcs/npc-all', 'npcs/npc-with-fen'],
  'gaps come ordered by kind then label');
select is(
  (select count(*)::int from public.get_newcomer_gaps(pg_temp.u(12))), 0,
  'for Bram there is nothing: no row is shared with everyone else and not Bram (Newt and Tansy were never both listed)');
select is(
  (select count(*)::int from public.get_newcomer_gaps(pg_temp.u(21))), 0,
  'a character alone at the table has no other to have been told alongside (fails when "at least one other" is dropped)');
select is(
  (select count(*)::int from public.get_newcomer_gaps(pg_temp.u(15))), 0,
  'a fallen newcomer is offered nothing');
select is(
  (select count(*)::int from public.get_newcomer_gaps(pg_temp.u(999))), 0,
  'an unknown character id returns nothing');

-- ── Authorization: DM of that campaign only ────────────────────────────────────────────────────────────────────
select pg_temp.as_user(pg_temp.u(2));
select throws_ok($$ select * from public.get_newcomer_gaps(pg_temp.u(14)) $$, '42501', null,
  'a player is refused the prompt (fails when the DM check is removed: the rows would be handed over)');
select throws_ok($$ select public.share_with_newcomer(pg_temp.u(14), '[]'::jsonb) $$, '42501', null,
  'a player is refused sharing, even with nothing in the list');
select pg_temp.as_user(pg_temp.u(4));
select throws_ok($$ select * from public.get_newcomer_gaps(pg_temp.u(14)) $$, '42501', null,
  'a stranger is refused the prompt');
select throws_ok($$ select public.share_with_newcomer(pg_temp.u(14), pg_temp.items(array['npcs/' || pg_temp.u(100)])) $$, '42501', null,
  'a stranger is refused sharing');
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.raises($$ select * from public.get_newcomer_gaps(pg_temp.u(14)) $$), 'ok', 'positive control: the DM is allowed the prompt');
select is(pg_temp.raises($$ select public.share_with_newcomer(pg_temp.u(14), '[]'::jsonb) $$), 'ok', 'positive control: the DM is allowed to share');

-- ── Sharing ────────────────────────────────────────────────────────────────────────────────────────────────────
select is(pg_temp.raises($$ select public.share_with_newcomer(pg_temp.u(14), '[{"kind": "party_members", "id": "00000000-0000-0000-0000-000000000000"}]'::jsonb) $$), '22023',
  'an unknown kind is refused');
select is(pg_temp.raises($$ select public.share_with_newcomer(pg_temp.u(14), '{"kind": "npcs"}'::jsonb) $$), '22023',
  'a list that is not an array is refused');

select is(
  public.share_with_newcomer(pg_temp.u(14), pg_temp.items(array[
    'npcs/' || pg_temp.u(100), 'canon_lore_passages/' || pg_temp.u(111), 'world_links/' || pg_temp.u(127),
    'npcs/' || pg_temp.u(101), 'npcs/' || pg_temp.u(106), 'npcs/' || pg_temp.u(100)])),
  3,
  'three rows change: the ones that were gaps, once each; some-of-the-others and already-told rows in the list are ignored silently');
select is(
  (select n.audience::text || ':' || cardinality(n.audience_members) from public.npcs n where n.id = pg_temp.u(100)), 'party:0',
  'sharing a row that named everyone else turns it into the party, so the next character to join reads it with no write');
select is(
  (select n.audience::text || ':' || cardinality(n.audience_members) from public.npcs n where n.id = pg_temp.u(101)), 'members:1',
  'an item that was never a gap is left as it was');
select is(public.share_with_newcomer(pg_temp.u(14), pg_temp.items(array['npcs/' || pg_temp.u(100)])), 0,
  'sharing what is no longer a gap changes nothing');
select is(
  (select count(*)::int from public.get_newcomer_gaps(pg_temp.u(14)) g where g.kind in ('npcs', 'canon_lore_passages', 'world_links') and g.id in (pg_temp.u(100), pg_temp.u(111), pg_temp.u(127))), 0,
  'a shared row leaves the prompt');
select is(
  (select count(*)::int from public.get_newcomer_gaps(pg_temp.u(14))), 15,
  'the rest of the prompt is untouched');

-- The reveal sharing logs is an inherited one: not news for the newcomer.
reset role;
select is(
  (select count(*)::int from public.reveals r where r.party_member_id = pg_temp.u(14) and r.npc_id = pg_temp.u(100) and r.approximate),
  1,
  'the newcomer''s reveal of a shared NPC is logged as approximate, so it is not news (fails when the inherited log before the update is removed: the trigger''s own log is a plain reveal)');
select is(
  (select count(*)::int from public.reveals r where r.party_member_id = pg_temp.u(14) and r.canon_passage_id = pg_temp.u(111) and r.approximate),
  1,
  'the same for a lore passage');
set local role authenticated;
select pg_temp.as_user(pg_temp.u(1));

-- Everything left, in one call: every kind's update goes through RLS for the DM and lands as the party.
select is(
  public.share_with_newcomer(pg_temp.u(14), (select jsonb_agg(jsonb_build_object('kind', g.kind, 'id', g.id)) from public.get_newcomer_gaps(pg_temp.u(14)) g)),
  15,
  'sharing the whole prompt at once changes every remaining row, across all seventeen tables');
select is((select count(*)::int from public.get_newcomer_gaps(pg_temp.u(14))), 0, 'nothing is left to offer');
select is(
  (select count(*)::int from public.notes n where n.campaign_id = pg_temp.u(10) and n.audience = 'party'), 1,
  'a shared note is stored as the party');

reset role;
select is(
  (select count(*)::int from public.reveals r where r.party_member_id = pg_temp.u(14) and not r.approximate and coalesce(r.npc_id, pg_temp.u(0)) not in (pg_temp.u(102), pg_temp.u(106))),
  0,
  'sharing logs no plain reveal for the newcomer (the party and already-told NPCs aside, whose reveals came with their own writes)');
select is(
  (select count(*)::int from public.reveals r where r.party_member_id = pg_temp.u(14) and r.approximate), 10,
  'a reveal is logged for each row of the nine kinds that track one (two NPCs, place, handout, note, puzzle, beat, monster, canon entry, passage)');

select * from finish();
rollback;
