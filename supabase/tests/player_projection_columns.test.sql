begin;

create extension if not exists pgtap with schema extensions;
select plan(12);

-- The player projections of puzzles and notes restate the table's columns by position (RETURNS SETOF <table>). A
-- dropped or added column shifts every later one, and a text column landing on a text column type-checks: the DM's
-- solution could reach a player as a hint. Each column is checked here by name.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('13100000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'projection-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 2) n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('13100000-0000-4000-8000-000000000010', '13100000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('13100000-0000-4000-8000-000000000020', '13100000-0000-4000-8000-000000000002', '13100000-0000-4000-8000-000000000002',
   '13100000-0000-4000-8000-000000000010', 'Tansy', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('13100000-0000-4000-8000-000000000010', '13100000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('13100000-0000-4000-8000-000000000010', '13100000-0000-4000-8000-000000000002', 'player', 'Lotte', '13100000-0000-4000-8000-000000000020')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.puzzle_rooms (id, user_id, campaign_id, name, description, solution, success_outcome,
                                 failure_consequence, notes, read_aloud, audience, audience_members)
values ('13100000-0000-4000-8000-000000000030', '13100000-0000-4000-8000-000000000001', '13100000-0000-4000-8000-000000000010',
        'The singing door', 'A door hums a tune.', 'SOLUTION: sing it back', 'SUCCESS: it opens',
        'FAILURE: it bites', 'DM NOTE: the bard knows', 'You hear a melody.',
        'members', array['13100000-0000-4000-8000-000000000020']::uuid[]);
insert into public.notes (id, user_id, campaign_id, title, content, audience, audience_members)
values ('13100000-0000-4000-8000-000000000040', '13100000-0000-4000-8000-000000000001', '13100000-0000-4000-8000-000000000010',
        'The ferryman''s debt', 'He owes the river three coins.', 'members', array['13100000-0000-4000-8000-000000000020']::uuid[]);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"13100000-0000-4000-8000-000000000002","role":"authenticated"}', true);

create temporary table seen_puzzle as
  select * from public.get_player_visible_puzzles('13100000-0000-4000-8000-000000000010');
create temporary table seen_note as
  select * from public.get_player_visible_notes('13100000-0000-4000-8000-000000000010');

-- Positive controls: the player-facing text arrives under its own name.
select is((select name from seen_puzzle), 'The singing door', 'the puzzle''s name is its name');
select is((select description from seen_puzzle), 'A door hums a tune.', 'the room''s setup is its description');
select is((select read_aloud from seen_puzzle), 'You hear a melody.', 'the read-aloud is its read-aloud');
-- Bug caught: a shifted column list handing a DM-only field to the player under another name.
select is((select solution from seen_puzzle), null, 'the solution is withheld');
select is((select success_outcome from seen_puzzle), null, 'the success outcome is withheld');
select is((select failure_consequence from seen_puzzle), null, 'the failure consequence is withheld');
select is((select notes from seen_puzzle), null, 'the DM''s notes are withheld');
select ok((select not (row(s.*)::text ~ '(SOLUTION|SUCCESS|FAILURE|DM NOTE)') from seen_puzzle s),
  'no DM-only text reaches the player in any column');

select is((select title || ' / ' || content from seen_note), 'The ferryman''s debt / He owes the river three coins.',
  'a note''s title and text arrive under their own names');
select is((select demo_source from seen_note), null, 'a note''s quota marker is withheld');
-- Bug caught: a projection that returns the member list tells a player who else holds the row.
select is((select row(audience, audience_members)::text from seen_note), row('members'::public.audience, '{}'::uuid[])::text,
  'a note comes back with its audience and an EMPTY audience_members');
select is((select row(audience, audience_members)::text from seen_puzzle), row('members'::public.audience, '{}'::uuid[])::text,
  'a puzzle comes back with its audience and an EMPTY audience_members');

select * from finish();
rollback;
