begin;

create extension if not exists pgtap with schema extensions;
select plan(33);

-- #1292 PR 6c: notes, puzzle_rooms, crafting_recipes, scriptorium_documents and npc_memories hold one audience value.
-- The matrix (audience_matrix.test.sql) pins who reads what; this file pins what 6c changed: the data mapping, the old
-- storage gone, "the party" stored as itself (a late joiner and a fallen character's player read rows shared AFTER
-- they joined or fell, with no write), the handout writers (share_handout, a document leaving its campaign), the
-- memory normaliser, the reveal log, and a player never receiving another character's id in `audience_members`.

-- ── The data mapping ────────────────────────────────────────────────────────────────────────────────────────────
-- The migration (20261130042844) ran against columns that no longer exist, so this runs its exact CASE over a table
-- of the old shape: latched -> party; an unlatched non-empty list -> members with the list (even when the list names
-- everyone); empty -> nobody.
create temp table old_shape (id int, shared_with_party boolean, player_visible_to uuid[], audience public.audience not null default 'nobody', audience_members uuid[] not null default '{}');
insert into old_shape (id, shared_with_party, player_visible_to) values
  (1, true,  array['1292d000-0000-4000-8000-0000000000a1', '1292d000-0000-4000-8000-0000000000a2']::uuid[]),
  (2, false, array['1292d000-0000-4000-8000-0000000000a1']::uuid[]),
  (3, false, array['1292d000-0000-4000-8000-0000000000a1', '1292d000-0000-4000-8000-0000000000a2', '1292d000-0000-4000-8000-0000000000a3']::uuid[]),
  (4, false, '{}'::uuid[]);
update old_shape
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 1), 'party:0', 'mapping: a latched row becomes the party, with no list');
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 2), 'members:1', 'mapping: an unlatched list becomes members with that list');
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 3), 'members:3', 'mapping: a list naming everyone but not latched stays members, never guessed into the party');
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 4), 'nobody:0', 'mapping: an empty list is nobody');

-- ── The old storage is gone, and the name clash is resolved ─────────────────────────────────────────────────────
select is_empty(
  $q$ select table_name || '.' || column_name from information_schema.columns
       where table_schema = 'public'
         and table_name in ('notes', 'puzzle_rooms', 'crafting_recipes', 'scriptorium_documents', 'npc_memories')
         and column_name in ('player_visible_to', 'shared_with_party') $q$,
  'the five tables no longer have player_visible_to or shared_with_party');
select is_empty(
  $q$ select tgrelid::regclass::text || '.' || tgname from pg_trigger
       where not tgisinternal
         and tgrelid in ('public.notes'::regclass, 'public.puzzle_rooms'::regclass, 'public.crafting_recipes'::regclass,
                         'public.scriptorium_documents'::regclass, 'public.npc_memories'::regclass)
         and tgfoid = 'private.stamp_shared_with_party'::regproc $q$,
  'no stamp trigger remains on the five tables');
select is(
  (select array_agg(column_name || ':' || udt_name order by column_name) from information_schema.columns
    where table_schema = 'public' and table_name = 'scriptorium_documents' and column_name in ('audience', 'drawn_for')),
  array['audience:audience', 'drawn_for:text'],
  'scriptorium_documents: audience is the enum now, and the book''s dm/players text moved to drawn_for');
select throws_ok(
  $$ insert into public.scriptorium_documents (user_id, title, drawn_for) values (gen_random_uuid(), 'x', 'everyone') $$,
  '23514', null, 'drawn_for keeps the dm | players check the old audience column had');
select throws_ok(
  $$ insert into public.notes (user_id, title, audience, audience_members) values (gen_random_uuid(), 'x', 'members', '{}') $$,
  '23514', null, 'notes: a members audience with no members is refused by the check, before any other constraint can');
select throws_ok(
  $$ insert into public.puzzle_rooms (user_id, name, audience, audience_members) values (gen_random_uuid(), 'x', 'members', '{}') $$,
  '23514', null, 'puzzle_rooms: a members audience with no members is refused');
select throws_ok(
  $$ insert into public.crafting_recipes (user_id, campaign_id, audience, audience_members) values (gen_random_uuid(), gen_random_uuid(), 'party', array[gen_random_uuid()]) $$,
  '23514', null, 'crafting_recipes: the party with a member list is refused');
select throws_ok(
  $$ insert into public.scriptorium_documents (user_id, title, audience, audience_members) values (gen_random_uuid(), 'x', 'members', '{}') $$,
  '23514', null, 'scriptorium_documents: a members audience with no members is refused');
-- (npc_memories has the same check; its normaliser turns an empty members list into nobody first, asserted below.)

-- ── A campaign: DM, Ada (a character), Fen (falls later), Lark (joins later) ────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292d000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6c-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6c-ada@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6c-fen@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292d000-0000-4000-8000-00000000f004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6c-lark@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values ('1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-00000000f001', 'Six C', 'dnd5e-2014'), ('1292d000-0000-4000-8000-000000000002', '1292d000-0000-4000-8000-00000000f001', 'Six C elsewhere', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-00000000f002', '1292d000-0000-4000-8000-00000000f002', '1292d000-0000-4000-8000-000000000001', 'Ada', '2014'),
  ('1292d000-0000-4000-8000-0000000000b3', '1292d000-0000-4000-8000-00000000f003', '1292d000-0000-4000-8000-00000000f003', '1292d000-0000-4000-8000-000000000001', 'Fen', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-00000000f002', 'player', 'Ada', '1292d000-0000-4000-8000-0000000000b2'),
  ('1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-00000000f003', 'player', 'Fen', '1292d000-0000-4000-8000-0000000000b3'),
  ('1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-00000000f004', 'player', 'Lark', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Fen falls, Lark's character joins: then the DM shares to the party, so these rows are newer than both events.
insert into public.character_memorials (party_member_id, campaign_id, owner_user_id, kind, character_name, campaign_name)
values ('1292d000-0000-4000-8000-0000000000b3', '1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-00000000f003', 'fallen', 'Fen', 'Six C');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values ('1292d000-0000-4000-8000-0000000000b4', '1292d000-0000-4000-8000-00000000f004', '1292d000-0000-4000-8000-00000000f004', '1292d000-0000-4000-8000-000000000001', 'Lark', '2014');
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.campaign_members set party_member_id = '1292d000-0000-4000-8000-0000000000b4' where campaign_id = '1292d000-0000-4000-8000-000000000001' and user_id = '1292d000-0000-4000-8000-00000000f004';
select set_config('grimoire.pm_campaign_transition', 'off', true);

insert into public.npcs (id, user_id, campaign_id, name, player_visible_fields, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'npc-party', array['name'], 'party', '{}');
insert into public.notes (id, user_id, campaign_id, title, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000101', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'note-party', 'party', '{}'),
  ('1292d000-0000-4000-8000-000000000102', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'note-Ada-Fen', 'members', array['1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b3']::uuid[]),
  ('1292d000-0000-4000-8000-000000000103', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'note-nobody', 'nobody', '{}');
insert into public.puzzle_rooms (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000111', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'puzzle-party', 'party', '{}'),
  ('1292d000-0000-4000-8000-000000000112', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'puzzle-Ada-Fen', 'members', array['1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b3']::uuid[]);
insert into public.crafting_recipes (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000121', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'recipe-party', 'party', '{}'),
  ('1292d000-0000-4000-8000-000000000122', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'recipe-Ada-Fen', 'members', array['1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b3']::uuid[]);
insert into public.scriptorium_documents (id, user_id, campaign_id, title, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000131', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'doc-party', 'party', '{}'),
  ('1292d000-0000-4000-8000-000000000132', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'doc-Ada-Fen', 'members', array['1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b3']::uuid[]);
insert into public.npc_memories (id, campaign_id, npc_id, user_id, kind, body, audience, audience_members) values
  ('1292d000-0000-4000-8000-000000000141', '1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f001', 'learned', 'mem-party', 'party', '{}'),
  ('1292d000-0000-4000-8000-000000000142', '1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f001', 'learned', 'mem-Ada-Fen', 'members', array['1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b3']::uuid[]);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_user), true);
$$;
create function pg_temp.seen(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select coalesce(string_agg(t.x::text, '','' order by t.x::text), '''') from (%s) t(x)', p_sql) into v;
  return v;
exception when others then
  return 'ERR ' || sqlstate;
end $$;
grant execute on function pg_temp.as_user(uuid) to authenticated;

-- A share with the party written as the party reaches the late joiner and the fallen character's player (decision 2).
set local role authenticated;
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select title from public.get_player_visible_notes('1292d000-0000-4000-8000-000000000001')$q$), 'note-party', 'a late joiner reads a note shared with the party after they joined, with no write (#1292 6c)');
select is(pg_temp.seen($q$select name from public.get_player_visible_puzzles('1292d000-0000-4000-8000-000000000001')$q$), 'puzzle-party', 'a late joiner reads a puzzle shared with the party');
select is(pg_temp.seen($q$select name from public.get_player_recipes('1292d000-0000-4000-8000-000000000001')$q$), 'recipe-party', 'a late joiner reads a recipe shared with the party');
select is(pg_temp.seen($q$select title from public.get_player_handouts('1292d000-0000-4000-8000-000000000001')$q$), 'doc-party', 'a late joiner reads a handout shared with the party');
select is(pg_temp.seen($q$select body from public.get_player_npc_memories('1292d000-0000-4000-8000-000000000010')$q$), 'mem-party', 'a late joiner reads an NPC memory shared with the party');
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f003');
select is(pg_temp.seen($q$select title from public.get_player_visible_notes('1292d000-0000-4000-8000-000000000001')$q$), 'note-Ada-Fen,note-party', 'a fallen character''s player keeps reading what was shared with the party, and what named them (#1292 6c, decision 2)');
select is(pg_temp.seen($q$select title from public.get_player_handouts('1292d000-0000-4000-8000-000000000001')$q$), 'doc-Ada-Fen,doc-party', 'a fallen character''s player keeps reading handouts shared with the party');

-- A player is told whether a row is theirs, never who else it is shown to.
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select audience::text || ':' || cardinality(audience_members) from public.get_player_visible_notes('1292d000-0000-4000-8000-000000000001') n where n.title = 'note-Ada-Fen'$q$), 'members:0',
  'get_player_visible_notes returns a members row with an empty audience_members, so Fen''s id never reaches Ada');
select is(pg_temp.seen($q$select audience::text || ':' || cardinality(audience_members) from public.get_player_visible_puzzles('1292d000-0000-4000-8000-000000000001') p where p.name = 'puzzle-Ada-Fen'$q$), 'members:0',
  'get_player_visible_puzzles withholds the member list');
select is(pg_temp.seen($q$select audience::text || ':' || cardinality(audience_members) from public.get_player_recipes('1292d000-0000-4000-8000-000000000001') r where r.name = 'recipe-Ada-Fen'$q$), 'members:0',
  'get_player_recipes withholds the member list');

-- ── share_handout writes the value: the whole active party is the party, a subset is its members, no one is nobody ─
select pg_temp.as_user('1292d000-0000-4000-8000-00000000f001');
insert into public.scriptorium_documents (id, user_id, campaign_id, title) values ('1292d000-0000-4000-8000-000000000133', '1292d000-0000-4000-8000-00000000f001', '1292d000-0000-4000-8000-000000000001', 'doc-to-share');
select public.share_handout('1292d000-0000-4000-8000-000000000133', array['1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b4']::uuid[]);
select is((select audience::text || ':' || cardinality(audience_members) from public.scriptorium_documents where id = '1292d000-0000-4000-8000-000000000133'), 'party:0',
  'share_handout: ticking every character still at the table (Fen has fallen) stores the party itself, so a later joiner is shown it');
-- Bug caught: removed was every character holding it before (Fen, fallen, included) minus the ticked, so re-sharing a
-- party handout to the same active party reported a removal that never happens.
select is((select (public.share_handout('1292d000-0000-4000-8000-000000000133', array['1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b4']::uuid[]) -> 'removed')::text), '[]',
  'share_handout: re-sharing a party handout to the active party removes no one');
select public.share_handout('1292d000-0000-4000-8000-000000000133', array['1292d000-0000-4000-8000-0000000000b2']::uuid[]);
select is((select audience::text || ':' || cardinality(audience_members) from public.scriptorium_documents where id = '1292d000-0000-4000-8000-000000000133'), 'members:1',
  'share_handout: a subset is named members');
select is((select (public.share_handout('1292d000-0000-4000-8000-000000000133', '{}'::uuid[]) -> 'removed')::text), '["1292d000-0000-4000-8000-0000000000b2"]',
  'share_handout: unsharing reports who lost it');
select is((select audience::text || ':' || cardinality(audience_members) from public.scriptorium_documents where id = '1292d000-0000-4000-8000-000000000133'), 'nobody:0', 'share_handout: no one is nobody');

-- ── A document leaving its campaign is withdrawn from everyone ───────────────────────────────────────────────────
reset role;
update public.scriptorium_documents set campaign_id = '1292d000-0000-4000-8000-000000000002' where id = '1292d000-0000-4000-8000-000000000131';
select is((select audience::text || ':' || cardinality(audience_members) from public.scriptorium_documents where id = '1292d000-0000-4000-8000-000000000131'), 'nobody:0',
  'a party-shared document moved to another campaign is withdrawn, not carried over as the party of the other campaign');

-- ── The memory normaliser: named members are the campaign's own characters ────────────────────────────────────
insert into public.npc_memories (id, campaign_id, npc_id, user_id, kind, body, audience, audience_members)
values ('1292d000-0000-4000-8000-000000000143', '1292d000-0000-4000-8000-000000000001', '1292d000-0000-4000-8000-000000000010', '1292d000-0000-4000-8000-00000000f001', 'learned', 'mem-stranger', 'members', array[gen_random_uuid()]::uuid[]);
select is((select audience::text || ':' || cardinality(audience_members) from public.npc_memories where id = '1292d000-0000-4000-8000-000000000143'), 'nobody:0',
  'a memory naming only characters of other campaigns is shared with nobody, not with an audience that holds a stranger');
update public.npc_memories set audience = 'party', audience_members = array['1292d000-0000-4000-8000-0000000000b2']::uuid[] where id = '1292d000-0000-4000-8000-000000000143';
select is((select audience::text || ':' || cardinality(audience_members) from public.npc_memories where id = '1292d000-0000-4000-8000-000000000143'), 'party:0',
  'a memory shared with the party holds no list');

-- ── The reveal log follows the stored value ───────────────────────────────────────────────────────────────────
select is(
  (select count(*)::int from public.reveals r where r.note_id = '1292d000-0000-4000-8000-000000000101' and r.party_member_id in ('1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b4')),
  2, 'a note shared with the party logs a reveal for each character at the table, Lark included');
select is(
  (select count(*)::int from public.reveals r where r.document_id = '1292d000-0000-4000-8000-000000000132' and r.party_member_id = '1292d000-0000-4000-8000-0000000000b4'),
  0, 'a handout shared with Ada and Fen logs nothing for Lark');
select is(
  (select count(*)::int from public.reveals r where r.puzzle_id = '1292d000-0000-4000-8000-000000000111' and r.party_member_id in ('1292d000-0000-4000-8000-0000000000b2', '1292d000-0000-4000-8000-0000000000b4')),
  2, 'a puzzle shared with the party logs a reveal for each character at the table');

select * from finish();
rollback;
