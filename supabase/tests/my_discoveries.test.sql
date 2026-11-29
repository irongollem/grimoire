begin;

create extension if not exists pgtap with schema extensions;
select plan(6);

-- A player's discoveries (#1299): the people and places revealed to their own character, first reveal each, and
-- nobody else's.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('12990000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'md-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12990000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'md-lotte@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12990000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'md-bram@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('12990000-0000-4000-8000-000000000010', '12990000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');

insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('12990000-0000-4000-8000-000000000020', '12990000-0000-4000-8000-000000000002', '12990000-0000-4000-8000-000000000010', 'Tansy', '2014'),
  ('12990000-0000-4000-8000-000000000021', '12990000-0000-4000-8000-000000000003', '12990000-0000-4000-8000-000000000010', 'Bram', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12990000-0000-4000-8000-000000000010', '12990000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('12990000-0000-4000-8000-000000000010', '12990000-0000-4000-8000-000000000002', 'player', 'Lotte', '12990000-0000-4000-8000-000000000020'),
  ('12990000-0000-4000-8000-000000000010', '12990000-0000-4000-8000-000000000003', 'player', 'Bram', '12990000-0000-4000-8000-000000000021')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.npcs (id, user_id, campaign_id, name) values
  ('12990000-0000-4000-8000-000000000030', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000010', 'Mira'),
  ('12990000-0000-4000-8000-000000000031', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000010', 'Old Gorm');
insert into public.locations (id, user_id, campaign_id, name) values
  ('12990000-0000-4000-8000-000000000040', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000010', 'The Ferry Steps');
insert into public.scriptorium_documents (id, user_id, campaign_id, title) values
  ('12990000-0000-4000-8000-000000000050', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000010', 'A letter');

-- Mira is revealed to Tansy, Old Gorm only to Bram, the Ferry Steps and a letter (a handout) to Tansy.
insert into public.reveals (npc_id, party_member_id, campaign_id, revealed_at) values
  ('12990000-0000-4000-8000-000000000030', '12990000-0000-4000-8000-000000000020', '12990000-0000-4000-8000-000000000010', '2026-11-01T10:00:00Z'),
  ('12990000-0000-4000-8000-000000000031', '12990000-0000-4000-8000-000000000021', '12990000-0000-4000-8000-000000000010', '2026-11-02T10:00:00Z');
insert into public.reveals (location_id, party_member_id, campaign_id, revealed_at) values
  ('12990000-0000-4000-8000-000000000040', '12990000-0000-4000-8000-000000000020', '12990000-0000-4000-8000-000000000010', '2026-11-03T10:00:00Z');
insert into public.reveals (document_id, party_member_id, campaign_id, revealed_at) values
  ('12990000-0000-4000-8000-000000000050', '12990000-0000-4000-8000-000000000020', '12990000-0000-4000-8000-000000000010', '2026-11-04T10:00:00Z');

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '12990000-0000-4000-8000-000000000002', true);

select results_eq(
  $$ select kind, entity_id, discovered_at from public.get_my_discoveries('12990000-0000-4000-8000-000000000010') order by kind $$,
  $$ values ('location'::text, '12990000-0000-4000-8000-000000000040'::uuid, '2026-11-03T10:00:00Z'::timestamptz),
            ('npc'::text, '12990000-0000-4000-8000-000000000030'::uuid, '2026-11-01T10:00:00Z'::timestamptz) $$,
  'a player gets the people and places revealed to their character, with when');
select is_empty(
  $$ select 1 from public.get_my_discoveries('12990000-0000-4000-8000-000000000010') where entity_id = '12990000-0000-4000-8000-000000000050' $$,
  'and not a handout, which the people and places lists do not read');
select is_empty(
  $$ select 1 from public.get_my_discoveries('12990000-0000-4000-8000-000000000010') where entity_id = '12990000-0000-4000-8000-000000000031' $$,
  'and not what was revealed to another character');

select set_config('request.jwt.claim.sub', '12990000-0000-4000-8000-000000000003', true);
select is((select count(*)::int from public.get_my_discoveries('12990000-0000-4000-8000-000000000010')), 1, 'Bram gets his one');

select set_config('request.jwt.claim.sub', '12990000-0000-4000-8000-000000000001', true);
select is_empty($$ select 1 from public.get_my_discoveries('12990000-0000-4000-8000-000000000010') $$,
  'the DM has no seat, so no discoveries of their own');

reset role;
set local role anon;
select throws_ok($$ select * from public.get_my_discoveries('12990000-0000-4000-8000-000000000010') $$, '42501', null, 'anon cannot call it');

select * from finish();
rollback;
