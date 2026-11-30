begin;

create extension if not exists pgtap with schema extensions;
select plan(23);

-- #1292 PR 6b: npcs, locations, factions, faction_npcs, faction_party_members, deities, pantheons and world_links hold
-- one audience value. The matrix (audience_matrix.test.sql) pins who reads what; this file pins what 6b changed:
-- the data mapping, "the party" stored as itself (a late joiner and a fallen character's player read rows shared
-- AFTER they joined or fell, with no write), the stamp triggers gone, and a player never receiving another
-- character's id in `audience_members`.

-- ── The data mapping ────────────────────────────────────────────────────────────────────────────────────────────
-- The migration (20261130033218) ran against columns that no longer exist, so this runs its exact CASE over a table
-- of the old shape: latched -> party; an unlatched non-empty list -> members with the list (even when the list names
-- everyone); empty -> nobody.
create temp table old_shape (id int, shared_with_party boolean, player_visible_to uuid[], audience public.audience not null default 'nobody', audience_members uuid[] not null default '{}');
insert into old_shape (id, shared_with_party, player_visible_to) values
  (1, true,  array['1292c000-0000-4000-8000-0000000000a1', '1292c000-0000-4000-8000-0000000000a2']::uuid[]),
  (2, false, array['1292c000-0000-4000-8000-0000000000a1']::uuid[]),
  (3, false, array['1292c000-0000-4000-8000-0000000000a1', '1292c000-0000-4000-8000-0000000000a2', '1292c000-0000-4000-8000-0000000000a3']::uuid[]),
  (4, false, '{}'::uuid[]);
update old_shape
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 1), 'party:0', 'mapping: a latched row becomes the party, with no list');
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 2), 'members:1', 'mapping: an unlatched list becomes members with that list');
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 3), 'members:3', 'mapping: a list naming everyone but not latched stays members, never guessed into the party');
select is((select audience::text || ':' || cardinality(audience_members) from old_shape where id = 4), 'nobody:0', 'mapping: an empty list is nobody');

-- ── The old storage is gone ─────────────────────────────────────────────────────────────────────────────────────
select is_empty(
  $q$ select table_name || '.' || column_name from information_schema.columns
       where table_schema = 'public'
         and table_name in ('npcs', 'locations', 'factions', 'faction_npcs', 'faction_party_members', 'deities', 'pantheons', 'world_links')
         and column_name in ('player_visible_to', 'shared_with_party') $q$,
  'the eight world tables no longer have player_visible_to or shared_with_party');
select is_empty(
  $q$ select tgrelid::regclass::text || '.' || tgname from pg_trigger
       where not tgisinternal
         and tgrelid in ('public.npcs'::regclass, 'public.locations'::regclass, 'public.factions'::regclass, 'public.faction_npcs'::regclass,
                         'public.faction_party_members'::regclass, 'public.deities'::regclass, 'public.pantheons'::regclass, 'public.world_links'::regclass)
         and tgname like 'zzz\_shared\_with\_party\_%' $q$,
  'no stamp trigger remains on the eight world tables');
select is(
  (select count(*)::int from pg_trigger where not tgisinternal and tgname like 'zzz\_shared\_with\_party\_%'),
  0, 'no table keeps a stamp trigger: the last two, on canon, went with the latch (#1292 6d)');
select throws_ok(
  $$ insert into public.pantheons (user_id, campaign_id, name, audience, audience_members) values (gen_random_uuid(), gen_random_uuid(), 'x', 'members', '{}') $$,
  '23514', null, 'a members audience with no members is refused by the check, before any other constraint can');

-- ── The bookkeeping helpers keep the party the party ───────────────────────────────────────────────────────────
select is(private.audience_after_adding('party', '{}', array['1292c000-0000-4000-8000-0000000000a1']::uuid[]), 'party'::public.audience, 'adding a character to the party leaves it the party');
select is(private.audience_after_adding('nobody', '{}', array['1292c000-0000-4000-8000-0000000000a1']::uuid[]), 'members'::public.audience, 'adding a character to nobody makes named members');
select is(private.audience_covers('party', '{}', array['1292c000-0000-4000-8000-0000000000a1']::uuid[]), true, 'the party already covers any character');
select is(private.audience_covers('members', array['1292c000-0000-4000-8000-0000000000a1']::uuid[], array['1292c000-0000-4000-8000-0000000000a2']::uuid[]), false, 'named members do not cover another');

-- ── A campaign: DM, Ada (a character), Fen (falls later), Lark (joins later) ────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292c000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6b-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6b-ada@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6b-fen@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292c000-0000-4000-8000-00000000f004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6b-lark@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values ('1292c000-0000-4000-8000-000000000001', '1292c000-0000-4000-8000-00000000f001', 'Six B', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292c000-0000-4000-8000-0000000000b2', '1292c000-0000-4000-8000-00000000f002', '1292c000-0000-4000-8000-00000000f002', '1292c000-0000-4000-8000-000000000001', 'Ada', '2014'),
  ('1292c000-0000-4000-8000-0000000000b3', '1292c000-0000-4000-8000-00000000f003', '1292c000-0000-4000-8000-00000000f003', '1292c000-0000-4000-8000-000000000001', 'Fen', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292c000-0000-4000-8000-000000000001', '1292c000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292c000-0000-4000-8000-000000000001', '1292c000-0000-4000-8000-00000000f002', 'player', 'Ada', '1292c000-0000-4000-8000-0000000000b2'),
  ('1292c000-0000-4000-8000-000000000001', '1292c000-0000-4000-8000-00000000f003', 'player', 'Fen', '1292c000-0000-4000-8000-0000000000b3'),
  ('1292c000-0000-4000-8000-000000000001', '1292c000-0000-4000-8000-00000000f004', 'player', 'Lark', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Fen falls, Lark's character joins: then the DM shares to the party, so these rows are newer than both events.
insert into public.character_memorials (party_member_id, campaign_id, owner_user_id, kind, character_name, campaign_name)
values ('1292c000-0000-4000-8000-0000000000b3', '1292c000-0000-4000-8000-000000000001', '1292c000-0000-4000-8000-00000000f003', 'fallen', 'Fen', 'Six B');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values ('1292c000-0000-4000-8000-0000000000b4', '1292c000-0000-4000-8000-00000000f004', '1292c000-0000-4000-8000-00000000f004', '1292c000-0000-4000-8000-000000000001', 'Lark', '2014');
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.campaign_members set party_member_id = '1292c000-0000-4000-8000-0000000000b4' where campaign_id = '1292c000-0000-4000-8000-000000000001' and user_id = '1292c000-0000-4000-8000-00000000f004';
select set_config('grimoire.pm_campaign_transition', 'off', true);

insert into public.npcs (id, user_id, campaign_id, name, player_visible_fields, audience, audience_members) values
  ('1292c000-0000-4000-8000-000000000011', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'npc-party', array['name'], 'party', '{}'),
  ('1292c000-0000-4000-8000-000000000012', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'npc-Ada-Fen', array['name'], 'members',
   array['1292c000-0000-4000-8000-0000000000b2', '1292c000-0000-4000-8000-0000000000b3']::uuid[]);
insert into public.locations (id, user_id, campaign_id, name, location_type, audience, audience_members) values
  ('1292c000-0000-4000-8000-000000000021', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'loc-party', 'town', 'party', '{}'),
  ('1292c000-0000-4000-8000-000000000022', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'loc-Ada-Fen', 'town', 'members',
   array['1292c000-0000-4000-8000-0000000000b2', '1292c000-0000-4000-8000-0000000000b3']::uuid[]);
insert into public.factions (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292c000-0000-4000-8000-000000000031', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'faction-party', 'party', '{}'),
  ('1292c000-0000-4000-8000-000000000032', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'faction-Ada-Fen', 'members',
   array['1292c000-0000-4000-8000-0000000000b2', '1292c000-0000-4000-8000-0000000000b3']::uuid[]);
insert into public.deities (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292c000-0000-4000-8000-000000000041', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'deity-party', 'party', '{}'),
  ('1292c000-0000-4000-8000-000000000042', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'deity-Ada-Fen', 'members',
   array['1292c000-0000-4000-8000-0000000000b2', '1292c000-0000-4000-8000-0000000000b3']::uuid[]);
insert into public.pantheons (id, user_id, campaign_id, name, audience, audience_members) values
  ('1292c000-0000-4000-8000-000000000051', '1292c000-0000-4000-8000-00000000f001', '1292c000-0000-4000-8000-000000000001', 'pantheon-party', 'party', '{}');
update public.deities set pantheon_id = '1292c000-0000-4000-8000-000000000051' where id = '1292c000-0000-4000-8000-000000000041';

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
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select name from public.get_player_visible_npcs('1292c000-0000-4000-8000-000000000001') n where n.name is not null$q$ ), 'npc-party',
  'a late joiner reads an NPC shared with the party after they joined, with no write (#1292 6b)');
select is(pg_temp.seen($q$select name from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000001')$q$), 'loc-party', 'a late joiner reads a place shared with the party');
select is(pg_temp.seen($q$select name from public.get_player_visible_factions('1292c000-0000-4000-8000-000000000001')$q$), 'faction-party', 'a late joiner reads a faction shared with the party');
select is(pg_temp.seen($q$select d->>'name' from public.get_player_deities('1292c000-0000-4000-8000-000000000001') d$q$), 'deity-party', 'a late joiner reads a deity shared with the party (through get_player_deities, #1292 6d)');
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f003');
select is(pg_temp.seen($q$select name from public.get_player_visible_npcs('1292c000-0000-4000-8000-000000000001') n where n.name is not null$q$), 'npc-Ada-Fen,npc-party',
  'a fallen character''s player keeps reading what was shared with the party, and what named them (#1292 6b, decision 2)');
select is(pg_temp.seen($q$select d->'pantheon'->>'name' from public.get_player_deities('1292c000-0000-4000-8000-000000000001') d where d->>'name' = 'deity-party'$q$), 'pantheon-party', 'a fallen character''s player still reads the pantheon of a deity shared with the party after the fall (embedded by get_player_deities; a player selects no pantheon, #1292 6d)');

-- A player is told whether a row is theirs, never who else it is shown to.
select pg_temp.as_user('1292c000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select audience::text || ':' || cardinality(audience_members) from public.get_player_visible_npcs('1292c000-0000-4000-8000-000000000001') n where n.name = 'npc-Ada-Fen'$q$), 'members:0',
  'get_player_visible_npcs returns a members row with an empty audience_members, so Fen''s id never reaches Ada');
select is(pg_temp.seen($q$select audience::text || ':' || cardinality(audience_members) from public.get_player_visible_locations('1292c000-0000-4000-8000-000000000001') l where l.name = 'loc-Ada-Fen'$q$), 'members:0',
  'get_player_visible_locations withholds the member list');
select is(pg_temp.seen($q$select audience::text || ':' || cardinality(audience_members) from public.get_player_visible_factions('1292c000-0000-4000-8000-000000000001') f where f.name = 'faction-Ada-Fen'$q$), 'members:0',
  'get_player_visible_factions withholds the member list');
select is(pg_temp.seen($q$select (d->>'audience') || ':' || jsonb_array_length(d->'audience_members') from public.get_player_deities('1292c000-0000-4000-8000-000000000001') d where d->>'name' = 'deity-Ada-Fen'$q$), 'members:0',
  'get_player_deities withholds the member list');

reset role;
-- The reveal log follows the stored value: a place set to the party tells every character at the table.
select is(
  (select count(*)::int from public.reveals r join public.locations l on l.id = r.location_id
    where l.id = '1292c000-0000-4000-8000-000000000021' and r.party_member_id in ('1292c000-0000-4000-8000-0000000000b2', '1292c000-0000-4000-8000-0000000000b4')),
  2, 'a place shared with the party logs a reveal for each character at the table, Lark included');

select * from finish();
rollback;
