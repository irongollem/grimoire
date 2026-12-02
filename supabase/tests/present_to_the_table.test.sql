-- Present to the table (#1299): what the DM is showing the players is one entry on the campaign row, of that campaign,
-- stamped by the server, and it goes when the thing goes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('12990000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'present-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12990000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'present-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name) values
  ('12990000-0000-4000-8000-000000000010', '12990000-0000-4000-8000-000000000001', 'Here'),
  ('12990000-0000-4000-8000-000000000011', '12990000-0000-4000-8000-000000000001', 'Elsewhere');
insert into public.campaign_members (campaign_id, user_id, role) values
  ('12990000-0000-4000-8000-000000000010', '12990000-0000-4000-8000-000000000002', 'player');
insert into public.locations (id, user_id, campaign_id, name, location_type) values
  ('12990000-0000-4000-8000-000000000020', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000010', 'Ferry', 'building'),
  ('12990000-0000-4000-8000-000000000021', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000011', 'Far', 'building');
insert into public.npcs (id, user_id, campaign_id, name) values
  ('12990000-0000-4000-8000-000000000030', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000010', 'Mira');

select lives_ok($$ update public.campaigns set presented_npc_id = '12990000-0000-4000-8000-000000000030',
                          presented_at = '2000-01-01' where id = '12990000-0000-4000-8000-000000000010' $$, 'a person of the campaign is presented');
select cmp_ok((select presented_at from public.campaigns where id = '12990000-0000-4000-8000-000000000010'), '>', now() - interval '1 minute',
  'the server says when, whatever the caller wrote');
select throws_ok($$ update public.campaigns set presented_npc_id = null, presented_location_id = '12990000-0000-4000-8000-000000000021'
                     where id = '12990000-0000-4000-8000-000000000010' $$, '23514', null, 'a place of another campaign is refused');
select throws_ok($$ update public.campaigns set presented_location_id = '12990000-0000-4000-8000-000000000020'
                     where id = '12990000-0000-4000-8000-000000000010' $$, '23514', null, 'two things at once are refused');

create temporary table before_again as select presented_at from public.campaigns where id = '12990000-0000-4000-8000-000000000010';
update public.campaigns set name = 'Here, renamed' where id = '12990000-0000-4000-8000-000000000010';
select is((select presented_at from public.campaigns where id = '12990000-0000-4000-8000-000000000010'), (select presented_at from before_again),
  'an unrelated change does not present the thing again');
update public.campaigns set presented_npc_id = '12990000-0000-4000-8000-000000000030', presented_at = now() where id = '12990000-0000-4000-8000-000000000010';
select cmp_ok((select presented_at from public.campaigns where id = '12990000-0000-4000-8000-000000000010'), '>', (select presented_at from before_again),
  'presenting the same person again is a new presentation');

set local role authenticated;
select set_config('request.jwt.claim.sub', '12990000-0000-4000-8000-000000000002', true);
select isnt((select presented_npc_id from public.campaigns where id = '12990000-0000-4000-8000-000000000010'), null, 'a player reads what is presented');
update public.campaigns set presented_npc_id = null where id = '12990000-0000-4000-8000-000000000010';
select is((select presented_npc_id from public.campaigns where id = '12990000-0000-4000-8000-000000000010'),
  '12990000-0000-4000-8000-000000000030'::uuid, 'a player cannot take it down');
reset role;

select lives_ok($$ delete from public.npcs where id = '12990000-0000-4000-8000-000000000030' $$, 'a presented person can be deleted');
select is((select presented_at from public.campaigns where id = '12990000-0000-4000-8000-000000000010'), null, 'and nothing is presented afterwards');
select is((select presents_on_table_screen from public.campaigns where id = '12990000-0000-4000-8000-000000000010'), false, 'the Table screen is off by default');

insert into public.campaigns (id, user_id, name, presented_location_id, presented_at) values
  ('12990000-0000-4000-8000-000000000012', '12990000-0000-4000-8000-000000000001', 'Copy', '12990000-0000-4000-8000-000000000020', now());
select is((select num_nonnulls(presented_location_id, presented_at) from public.campaigns where id = '12990000-0000-4000-8000-000000000012'), 0,
  'a campaign that has just been copied or imported presents nothing');

insert into public.notice_boards (id, user_id, campaign_id, name, is_revealed) values
  ('12990000-0000-4000-8000-000000000040', '12990000-0000-4000-8000-000000000001', '12990000-0000-4000-8000-000000000010', 'Board', true);
select lives_ok($$ update public.campaigns set presented_notice_board_id = '12990000-0000-4000-8000-000000000040' where id = '12990000-0000-4000-8000-000000000010' $$, 'a revealed board is presented');
update public.notice_boards set is_revealed = false where id = '12990000-0000-4000-8000-000000000040';
select is((select presented_notice_board_id from public.campaigns where id = '12990000-0000-4000-8000-000000000010'), null, 'a hidden board leaves the table');
select hasnt_column('public', 'notice_boards', 'presented_at', 'the board keeps no copy of it');

select * from finish();
rollback;
