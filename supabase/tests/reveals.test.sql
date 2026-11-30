begin;

create extension if not exists pgtap with schema extensions;
select plan(31);

-- reveals records the first moment each party member could see each person, place or handout (#1292), so the
-- player's People list can sort by "Recently revealed". Both ways an NPC reaches a member are covered (shared
-- directly, shared through its location), a place and a handout each write one row with only their own column set,
-- and the things that must not happen: a later share moving the moment, a row naming no thing or two, a second
-- row for the same thing and member, a delete leaving rows behind, and anyone reading or writing a row that is not
-- theirs.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('94400000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reveal-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('94400000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reveal-a@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('94400000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reveal-b@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('94400000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reveal-out@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('94400000-0000-4000-8000-000000000010', '94400000-0000-4000-8000-000000000001', 'Reveals', 'dnd5e-2014'),
  ('94400000-0000-4000-8000-000000000011', '94400000-0000-4000-8000-000000000004', 'Elsewhere', 'dnd5e-2014');

insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('94400000-0000-4000-8000-000000000030', '94400000-0000-4000-8000-000000000002', '94400000-0000-4000-8000-000000000010', 'Ash', '2014'),
  ('94400000-0000-4000-8000-000000000031', '94400000-0000-4000-8000-000000000003', '94400000-0000-4000-8000-000000000010', 'Birch', '2014'),
  ('94400000-0000-4000-8000-000000000032', '94400000-0000-4000-8000-000000000004', '94400000-0000-4000-8000-000000000011', 'Cedar', '2014'),
  -- Two throwaway characters in the campaign, for the delete cases.
  ('94400000-0000-4000-8000-000000000033', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010', 'Dune', '2014'),
  ('94400000-0000-4000-8000-000000000034', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010', 'Elm', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('94400000-0000-4000-8000-000000000010', '94400000-0000-4000-8000-000000000001', 'dm', 'The DM', null),
  ('94400000-0000-4000-8000-000000000010', '94400000-0000-4000-8000-000000000002', 'player', 'A', '94400000-0000-4000-8000-000000000030'),
  ('94400000-0000-4000-8000-000000000010', '94400000-0000-4000-8000-000000000003', 'player', 'B', '94400000-0000-4000-8000-000000000031')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.locations (id, user_id, campaign_id, name) values
  ('94400000-0000-4000-8000-000000000040', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010', 'The Inn'),
  ('94400000-0000-4000-8000-000000000041', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010', 'The Well');

-- Two sessions that were logged by hand (neither is open, so neither stamps a new reveal).
insert into public.campaign_sessions (id, user_id, campaign_id, number, title, played_on) values
  ('94400000-0000-4000-8000-000000000060', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010', 1, 'First', current_date),
  ('94400000-0000-4000-8000-000000000061', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010', 2, 'Second', current_date);

-- Shared with Ash directly; the array also holds Cedar, a member of another
-- campaign, which must not become a row.
insert into public.npcs (id, user_id, campaign_id, name, audience, audience_members, player_visible_fields) values
  ('94400000-0000-4000-8000-000000000020', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010',
   'Froya', 'members', array['94400000-0000-4000-8000-000000000030', '94400000-0000-4000-8000-000000000032']::uuid[], array['name']),
  ('94400000-0000-4000-8000-000000000021', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010',
   'Innkeeper', 'nobody', '{}'::uuid[], array['name']),
  ('94400000-0000-4000-8000-000000000022', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010',
   'Wanderer', 'nobody', '{}'::uuid[], array['name']);

select is(
  (select array_agg(party_member_id order by party_member_id) from public.reveals
    where npc_id = '94400000-0000-4000-8000-000000000020'),
  array['94400000-0000-4000-8000-000000000030']::uuid[],
  'sharing an NPC directly records a reveal for that member only, not another campaign''s');

select is(
  (select count(*)::integer from public.reveals
    where npc_id in ('94400000-0000-4000-8000-000000000021', '94400000-0000-4000-8000-000000000022')),
  0, 'an NPC shared with nobody has no reveals');

-- Pin the first moment in the past, then unshare and share again.
update public.reveals set revealed_at = '2020-01-01T00:00:00Z'
 where npc_id = '94400000-0000-4000-8000-000000000020';
update public.npcs set audience = 'nobody', audience_members = '{}'::uuid[] where id = '94400000-0000-4000-8000-000000000020';
update public.npcs set audience = 'members', audience_members = array['94400000-0000-4000-8000-000000000030']::uuid[]
 where id = '94400000-0000-4000-8000-000000000020';

select is(
  (select revealed_at from public.reveals
    where npc_id = '94400000-0000-4000-8000-000000000020' and party_member_id = '94400000-0000-4000-8000-000000000030'),
  '2020-01-01T00:00:00Z'::timestamptz,
  'unsharing and sharing again keeps the first moment');

-- The Innkeeper lives at the Inn; the Inn starts sharing its people with Birch.
update public.npcs set location_id = '94400000-0000-4000-8000-000000000040'
 where id = '94400000-0000-4000-8000-000000000021';

select is(
  (select count(*)::integer from public.reveals where npc_id = '94400000-0000-4000-8000-000000000021'),
  0, 'placing an NPC in a location that shares nothing reveals nothing');

update public.locations
   set is_npcs_shared = true, audience = 'members', audience_members = array['94400000-0000-4000-8000-000000000031']::uuid[]
 where id = '94400000-0000-4000-8000-000000000040';

select is(
  (select array_agg(party_member_id) from public.reveals where npc_id = '94400000-0000-4000-8000-000000000021'),
  array['94400000-0000-4000-8000-000000000031']::uuid[],
  'a location sharing its people reveals the NPCs living there to its members');

update public.npcs set location_id = '94400000-0000-4000-8000-000000000040'
 where id = '94400000-0000-4000-8000-000000000022';

select is(
  (select array_agg(party_member_id) from public.reveals where npc_id = '94400000-0000-4000-8000-000000000022'),
  array['94400000-0000-4000-8000-000000000031']::uuid[],
  'moving an NPC into a location that shares its people reveals them');

-- ── A place and a handout ──────────────────────────────────────────────────
-- The array also holds Cedar, a member of another campaign, which must not become a row.

update public.locations
   set audience = 'members', audience_members = array['94400000-0000-4000-8000-000000000030', '94400000-0000-4000-8000-000000000032']::uuid[]
 where id = '94400000-0000-4000-8000-000000000041';

select is(
  (select array_agg(party_member_id) from public.reveals where location_id = '94400000-0000-4000-8000-000000000041'),
  array['94400000-0000-4000-8000-000000000030']::uuid[],
  'sharing a place records a reveal for its campaign''s member only');

select is(
  (select count(*)::integer from public.reveals
    where location_id = '94400000-0000-4000-8000-000000000041' and npc_id is null and document_id is null),
  1, 'and the row names the place and nothing else');

insert into public.scriptorium_documents (id, user_id, campaign_id, title, audience, audience_members) values
  ('94400000-0000-4000-8000-000000000050', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010',
   'A letter', 'members', array['94400000-0000-4000-8000-000000000030', '94400000-0000-4000-8000-000000000032']::uuid[]);

select is(
  (select array_agg(party_member_id) from public.reveals where document_id = '94400000-0000-4000-8000-000000000050'),
  array['94400000-0000-4000-8000-000000000030']::uuid[],
  'sharing a handout records a reveal for its campaign''s member only');

select is(
  (select count(*)::integer from public.reveals
    where document_id = '94400000-0000-4000-8000-000000000050' and npc_id is null and location_id is null),
  1, 'and the row names the handout and nothing else');

-- Pin the first moment in the past, then unshare and share again: a place and a handout keep it too.
update public.reveals set revealed_at = '2020-02-02T00:00:00Z'
 where location_id = '94400000-0000-4000-8000-000000000041' or document_id = '94400000-0000-4000-8000-000000000050';
update public.locations set audience = 'nobody', audience_members = '{}'::uuid[] where id = '94400000-0000-4000-8000-000000000041';
update public.locations set audience = 'members', audience_members = array['94400000-0000-4000-8000-000000000030']::uuid[]
 where id = '94400000-0000-4000-8000-000000000041';
update public.scriptorium_documents set audience = 'nobody', audience_members = '{}'::uuid[] where id = '94400000-0000-4000-8000-000000000050';
update public.scriptorium_documents set audience = 'members', audience_members = array['94400000-0000-4000-8000-000000000030']::uuid[]
 where id = '94400000-0000-4000-8000-000000000050';

select is(
  (select revealed_at from public.reveals where location_id = '94400000-0000-4000-8000-000000000041'),
  '2020-02-02T00:00:00Z'::timestamptz,
  'unsharing and sharing a place again keeps the first moment');

select is(
  (select revealed_at from public.reveals where document_id = '94400000-0000-4000-8000-000000000050'),
  '2020-02-02T00:00:00Z'::timestamptz,
  'unsharing and sharing a handout again keeps the first moment');

select is(
  (select count(*)::integer from public.reveals where party_member_id = '94400000-0000-4000-8000-000000000030'),
  3, 'one character holds a person, a place and a handout reveal at once');

-- ── The shape of a row ─────────────────────────────────────────────────────

select throws_ok(
  $$ insert into public.reveals (campaign_id, party_member_id)
     values ('94400000-0000-4000-8000-000000000010', '94400000-0000-4000-8000-000000000031') $$,
  '23514', null, 'a reveal naming no thing is refused');

select throws_ok(
  $$ insert into public.reveals (campaign_id, party_member_id, npc_id, location_id)
     values ('94400000-0000-4000-8000-000000000010', '94400000-0000-4000-8000-000000000031',
             '94400000-0000-4000-8000-000000000020', '94400000-0000-4000-8000-000000000041') $$,
  '23514', null, 'a reveal naming two things is refused');

select throws_ok(
  $$ insert into public.reveals (campaign_id, party_member_id, npc_id)
     values ('94400000-0000-4000-8000-000000000010', '94400000-0000-4000-8000-000000000030',
             '94400000-0000-4000-8000-000000000020') $$,
  '23505', null, 'a second reveal of the same person to the same character is refused');

-- ── What a delete takes with it ────────────────────────────────────────────
-- Dune and Elm are each shown a person, a place and a handout that exist only for this: six more rows on top of
-- the six above (Ash: the Innkeeper, a place, a handout; Birch: the Innkeeper and the other resident, and the Inn
-- itself, which sharing its people also shares).

insert into public.npcs (id, user_id, campaign_id, name, audience, audience_members, player_visible_fields) values
  ('94400000-0000-4000-8000-000000000023', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010',
   'Passer-by', 'members', array['94400000-0000-4000-8000-000000000033', '94400000-0000-4000-8000-000000000034']::uuid[], array['name']);
insert into public.locations (id, user_id, campaign_id, name, audience, audience_members) values
  ('94400000-0000-4000-8000-000000000042', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010',
   'The Quay', 'members', array['94400000-0000-4000-8000-000000000033', '94400000-0000-4000-8000-000000000034']::uuid[]);
insert into public.scriptorium_documents (id, user_id, campaign_id, title, audience, audience_members) values
  ('94400000-0000-4000-8000-000000000051', '94400000-0000-4000-8000-000000000001', '94400000-0000-4000-8000-000000000010',
   'A map', 'members', array['94400000-0000-4000-8000-000000000033', '94400000-0000-4000-8000-000000000034']::uuid[]);

delete from public.party_members where id = '94400000-0000-4000-8000-000000000034';
select is(
  (select count(*)::integer from public.reveals where campaign_id = '94400000-0000-4000-8000-000000000010'),
  9, 'deleting a character removes its three reveals and no one else''s');

delete from public.npcs where id = '94400000-0000-4000-8000-000000000023';
select is(
  (select count(*)::integer from public.reveals where campaign_id = '94400000-0000-4000-8000-000000000010'),
  8, 'deleting a person removes its reveals and no other kind');

delete from public.locations where id = '94400000-0000-4000-8000-000000000042';
select is(
  (select count(*)::integer from public.reveals where campaign_id = '94400000-0000-4000-8000-000000000010'),
  7, 'deleting a place removes its reveals and no other kind');

delete from public.scriptorium_documents where id = '94400000-0000-4000-8000-000000000051';
select is(
  (select count(*)::integer from public.reveals where campaign_id = '94400000-0000-4000-8000-000000000010'),
  6, 'deleting a handout removes its reveals and no other kind');

-- A session that goes loses its claim on a reveal, not the reveal.
update public.reveals set session_id = '94400000-0000-4000-8000-000000000060'
 where location_id = '94400000-0000-4000-8000-000000000041';
delete from public.campaign_sessions where id = '94400000-0000-4000-8000-000000000060';
select is(
  (select count(*)::integer from public.reveals
    where location_id = '94400000-0000-4000-8000-000000000041' and session_id is null),
  1, 'deleting a session unfiles its reveals and keeps them');

-- ── As player A ────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claim.sub', '94400000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select results_eq(
  $$ select npc_id is not null, location_id is not null, document_id is not null from public.reveals
      order by 1 desc, 2 desc $$,
  $$ values (true, false, false), (false, true, false), (false, false, true) $$,
  'player A reads their own person, place and handout reveals, and no one else''s');

select throws_ok(
  $$ insert into public.reveals (npc_id, party_member_id, campaign_id)
     values ('94400000-0000-4000-8000-000000000021', '94400000-0000-4000-8000-000000000030',
             '94400000-0000-4000-8000-000000000010') $$,
  '42501', null,
  'and cannot record one themselves');

select throws_ok(
  $$ update public.reveals set revealed_at = now() where npc_id = '94400000-0000-4000-8000-000000000020' $$,
  '42501', null,
  'and cannot rewrite when it happened (only session_id is updatable, and only by the DM)');

select throws_ok(
  $$ delete from public.reveals where npc_id = '94400000-0000-4000-8000-000000000020' $$,
  '42501', null,
  'and cannot delete one');

-- ── As player B ────────────────────────────────────────────────────────────

select set_config('request.jwt.claim.sub', '94400000-0000-4000-8000-000000000003', true);

select is(
  (select count(*)::integer from public.reveals),
  3, 'player B reads their own three reveals (two people and the Inn), not A''s');

-- ── As an outsider ─────────────────────────────────────────────────────────

select set_config('request.jwt.claim.sub', '94400000-0000-4000-8000-000000000004', true);

select is(
  (select count(*)::integer from public.reveals where campaign_id = '94400000-0000-4000-8000-000000000010'),
  0, 'someone outside the campaign reads none');

-- ── As the DM ──────────────────────────────────────────────────────────────

select set_config('request.jwt.claim.sub', '94400000-0000-4000-8000-000000000001', true);

select is(
  (select count(*)::integer from public.reveals where campaign_id = '94400000-0000-4000-8000-000000000010'),
  6, 'the DM reads every reveal in the campaign');

update public.reveals set session_id = '94400000-0000-4000-8000-000000000061'
 where location_id = '94400000-0000-4000-8000-000000000041';
select is(
  (select session_id::text from public.reveals where location_id = '94400000-0000-4000-8000-000000000041'),
  '94400000-0000-4000-8000-000000000061', 'the DM files a reveal under a session');

select throws_ok(
  $$ update public.reveals set revealed_at = now() where location_id = '94400000-0000-4000-8000-000000000041' $$,
  '42501', null, 'but cannot rewrite when it happened either');

select is(
  (select revealed_at from public.reveals
    where npc_id = '94400000-0000-4000-8000-000000000020' and party_member_id = '94400000-0000-4000-8000-000000000030'),
  '2020-01-01T00:00:00Z'::timestamptz,
  'player A''s attempted update changed nothing');

select * from finish();
rollback;
