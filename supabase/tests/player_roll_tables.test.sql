begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

-- Player roll tables (20261216125306): members read only the tables a DM shared, only the
-- fields a roll needs, and never the id of a table that is not shared. Only a campaign's table
-- can be shared; a General one cannot.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('b1449000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prt-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('b1449000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prt-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('b1449000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prt-other@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('b1449000-0000-4000-8000-000000000010', 'b1449000-0000-4000-8000-000000000001', 'Shared', 'dnd5e-2014'),
  ('b1449000-0000-4000-8000-000000000011', 'b1449000-0000-4000-8000-000000000003', 'Elsewhere', 'dnd5e-2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('b1449000-0000-4000-8000-000000000010', 'b1449000-0000-4000-8000-000000000001', 'dm', 'DM'),
  ('b1449000-0000-4000-8000-000000000010', 'b1449000-0000-4000-8000-000000000002', 'player', 'P'),
  ('b1449000-0000-4000-8000-000000000011', 'b1449000-0000-4000-8000-000000000003', 'dm', 'Other')
on conflict (campaign_id, user_id) do update set role = excluded.role;

insert into public.roll_tables (id, user_id, campaign_id, name, dice, description, notes, entries, players_can_roll) values
  ('b1449000-0000-4000-8000-000000000020', 'b1449000-0000-4000-8000-000000000001', 'b1449000-0000-4000-8000-000000000010',
   'Street names', '1d4', 'secret description', 'secret table notes',
   '[{"id":"e1","min":1,"max":4,"label":"{{table:b1449000-0000-4000-8000-000000000021}} by {{table:b1449000-0000-4000-8000-000000000022}} and {{table:grimoire_tables_quirks}} in {{table:b1449000-0000-4000-8000-000000000024}}","notes":"secret note","encounter_id":"b1449000-0000-4000-8000-000000000099","ref":{"type":"npc","id":"x"}}]', true),
  ('b1449000-0000-4000-8000-000000000021', 'b1449000-0000-4000-8000-000000000001', 'b1449000-0000-4000-8000-000000000010',
   'Villains', '1d4', null, null, '[{"id":"v","min":1,"max":4,"label":"The Ashen King"}]', false),
  ('b1449000-0000-4000-8000-000000000022', 'b1449000-0000-4000-8000-000000000001', null,
   'General colours', '1d4', null, null, '[{"id":"c","min":1,"max":4,"label":"red"}]', false),
  ('b1449000-0000-4000-8000-000000000024', 'b1449000-0000-4000-8000-000000000001', 'b1449000-0000-4000-8000-000000000010',
   'Weather', '1d4', null, null, '[{"id":"w","min":1,"max":4,"label":"rain"}]', true),
  ('b1449000-0000-4000-8000-000000000023', 'b1449000-0000-4000-8000-000000000003', 'b1449000-0000-4000-8000-000000000011',
   'Elsewhere table', '1d4', null, null, '[]', true);

-- Bug caught: the constraint dropped, so a General table reaches every campaign its DM runs.
select throws_ok(
  $$ update public.roll_tables set players_can_roll = true where id = 'b1449000-0000-4000-8000-000000000022' $$,
  '23514', null, 'a General table cannot be shared');

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'b1449000-0000-4000-8000-000000000002', true);

select is_empty($$ select id from public.roll_tables where campaign_id = 'b1449000-0000-4000-8000-000000000010' $$,
  'a player still reads no roll_tables row directly');

select set_eq(
  $$ select name from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000010') $$,
  $$ values ('Street names'), ('Weather') $$,
  'this campaign''s shared tables only: no unshared, General or other campaign''s table');

select is(
  (select entries -> 0 ->> 'label' from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000010') where name = 'Street names'),
  '(ask your DM) by (ask your DM) and {{table:grimoire_tables_quirks}} in {{table:b1449000-0000-4000-8000-000000000024}}',
  'an unshared or General table named in an entry loses its id; a shared and a library one keep theirs');

select set_eq(
  $$ select k from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000010') t,
       jsonb_array_elements(t.entries) e, jsonb_object_keys(e) k $$,
  $$ values ('id'), ('min'), ('max'), ('label') $$,
  'an entry carries only what a roll needs: no note, encounter or linked record');

select ok(
  (select to_jsonb(t)::text not like '%secret%' and to_jsonb(t)::text not like '%Ashen%'
   from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000010') t where name = 'Street names'),
  'neither the DM''s notes, description nor an unshared table''s entries are in the answer');

select throws_ok(
  $$ select * from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000011') $$,
  '42501', 'Not authorized', 'a player of another campaign is refused');

select set_config('request.jwt.claim.sub', 'b1449000-0000-4000-8000-000000000003', true);
select throws_ok(
  $$ select * from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000010') $$,
  '42501', 'Not authorized', 'someone who is not a member is refused');
select lives_ok(
  $$ select * from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000011') $$,
  'positive control: their own campaign answers');

set local role anon;
select throws_ok(
  $$ select * from public.get_player_roll_tables('b1449000-0000-4000-8000-000000000010') $$,
  '42501', null, 'anon cannot execute it');

-- Bug caught: the unshare trigger gone, so deleting a campaign with a shared table fails on the check.
reset role;
select lives_ok(
  $$ delete from public.campaigns where id = 'b1449000-0000-4000-8000-000000000010' $$,
  'a campaign with a shared table can still be deleted');
select results_eq(
  $$ select campaign_id, players_can_roll from public.roll_tables where id = 'b1449000-0000-4000-8000-000000000024' $$,
  $$ values (null::uuid, false) $$,
  'its table becomes General and stops being shared');
select is(
  (select players_can_roll from public.roll_tables where id = 'b1449000-0000-4000-8000-000000000023'), true,
  'another campaign''s shared table is left shared');

select * from finish();
rollback;
