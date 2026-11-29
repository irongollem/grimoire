begin;

create extension if not exists pgtap with schema extensions;
select plan(10);

-- #1292 PR 4c: a notice board is new when it went up for the character or a notice went up on it since, not when a
-- notice on it is edited.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('12940000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'unread4c-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 2) n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('12940000-0000-4000-8000-000000000010', '12940000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('12940000-0000-4000-8000-000000000020', '12940000-0000-4000-8000-000000000002', '12940000-0000-4000-8000-000000000002',
   '12940000-0000-4000-8000-000000000010', 'Tansy', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12940000-0000-4000-8000-000000000010', '12940000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('12940000-0000-4000-8000-000000000010', '12940000-0000-4000-8000-000000000002', 'player', 'Lotte', '12940000-0000-4000-8000-000000000020')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.notice_boards (id, user_id, campaign_id, name, is_revealed) values
  ('12940000-0000-4000-8000-000000000030', '12940000-0000-4000-8000-000000000001', '12940000-0000-4000-8000-000000000010', 'The square', false);
insert into public.notice_board_pins (id, user_id, campaign_id, board_id, status) values
  ('12940000-0000-4000-8000-000000000040', '12940000-0000-4000-8000-000000000001', '12940000-0000-4000-8000-000000000010',
   '12940000-0000-4000-8000-000000000030', 'up');

-- Bug caught: a notice on a hidden board leaking a reveal.
select is((select count(*)::int from public.reveals where campaign_id = '12940000-0000-4000-8000-000000000010'), 0,
  'a notice going up on a hidden board reveals nothing');
update public.notice_boards set is_revealed = true where id = '12940000-0000-4000-8000-000000000030';
select is((select count(*)::int from public.reveals where notice_board_id = '12940000-0000-4000-8000-000000000030'), 1,
  'the board going up reveals it to the party');
update public.reveals set revealed_at = '2026-11-01T10:00:00Z' where campaign_id = '12940000-0000-4000-8000-000000000010';

create function pg_temp.unread() returns text language sql as $$
  select coalesce(string_agg(kind || ':' || coalesce(title, '-'), ','), '')
    from public.get_my_unread('12940000-0000-4000-8000-000000000010');
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12940000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(pg_temp.unread(), 'notice_board:The square', 'a board that went up is new');
insert into public.player_read_items (user_id, campaign_id, entity_type, entity_id) values
  ('12940000-0000-4000-8000-000000000002', '12940000-0000-4000-8000-000000000010', 'notice_board', '12940000-0000-4000-8000-000000000030');
select is(pg_temp.unread(), '', 'reading it clears it');

-- An edit to a notice on it.
reset role;
update public.notice_board_pins set status = 'taken', taken_at = now() where id = '12940000-0000-4000-8000-000000000040';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12940000-0000-4000-8000-000000000002","role":"authenticated"}', true);
-- Bug caught (the maintainer: "new" means newly revealed): a notice being edited or taken lighting the board.
select is(pg_temp.unread(), '', 'a notice taken after the read does not relight the board');

-- A new notice goes up.
reset role;
insert into public.notice_board_pins (id, user_id, campaign_id, board_id, status) values
  ('12940000-0000-4000-8000-000000000041', '12940000-0000-4000-8000-000000000001', '12940000-0000-4000-8000-000000000010',
   '12940000-0000-4000-8000-000000000030', 'draft');
update public.notice_board_pins set status = 'up' where id = '12940000-0000-4000-8000-000000000041';
update public.reveals set revealed_at = now() + interval '1 minute' where notice_board_pin_id = '12940000-0000-4000-8000-000000000041';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12940000-0000-4000-8000-000000000002","role":"authenticated"}', true);
-- Bug caught: a board whose news is a new notice staying quiet once read.
select is(pg_temp.unread(), 'notice_board:The square', 'a new notice going up makes the board news again');

-- A notice put up while the board is hidden.
reset role;
update public.notice_boards set is_revealed = false where id = '12940000-0000-4000-8000-000000000030';
insert into public.player_read_items (user_id, campaign_id, entity_type, entity_id) values
  ('12940000-0000-4000-8000-000000000002', '12940000-0000-4000-8000-000000000010', 'notice_board', '12940000-0000-4000-8000-000000000030')
on conflict (user_id, entity_type, entity_id) do update set read_at = now();
insert into public.notice_board_pins (id, user_id, campaign_id, board_id, status) values
  ('12940000-0000-4000-8000-000000000042', '12940000-0000-4000-8000-000000000001', '12940000-0000-4000-8000-000000000010',
   '12940000-0000-4000-8000-000000000030', 'up');
select is((select count(*)::int from public.reveals where notice_board_pin_id = '12940000-0000-4000-8000-000000000042'), 0,
  'a notice going up on a hidden board is not revealed yet');
update public.notice_boards set is_revealed = true where id = '12940000-0000-4000-8000-000000000030';
-- Bug caught: the board's own reveal already existing, so a notice posted while it was hidden never became news.
select is((select count(*)::int from public.reveals where notice_board_pin_id = '12940000-0000-4000-8000-000000000042'), 1,
  'the board going back up reveals the notice posted while it was hidden');

-- A notice moved onto this board from a hidden one.
insert into public.notice_boards (id, user_id, campaign_id, name, is_revealed) values
  ('12940000-0000-4000-8000-000000000031', '12940000-0000-4000-8000-000000000001', '12940000-0000-4000-8000-000000000010', 'The back room', false);
insert into public.notice_board_pins (id, user_id, campaign_id, board_id, status) values
  ('12940000-0000-4000-8000-000000000043', '12940000-0000-4000-8000-000000000001', '12940000-0000-4000-8000-000000000010',
   '12940000-0000-4000-8000-000000000031', 'up');
update public.notice_board_pins set board_id = '12940000-0000-4000-8000-000000000030' where id = '12940000-0000-4000-8000-000000000043';
-- Bug caught: only a change of status watched, so a notice moved onto a visible board was never revealed.
select is((select count(*)::int from public.reveals where notice_board_pin_id = '12940000-0000-4000-8000-000000000043'), 1,
  'a notice moved onto a visible board is revealed');

-- Taken down: not news.
reset role;
update public.notice_boards set is_revealed = false where id = '12940000-0000-4000-8000-000000000030';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12940000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(pg_temp.unread(), '', 'a hidden board is not news');

select * from finish();
rollback;
