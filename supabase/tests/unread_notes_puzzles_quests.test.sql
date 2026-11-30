begin;

create extension if not exists pgtap with schema extensions;
select plan(10);

-- #1292 PR 4b: a DM note, a puzzle and a quest are "new" when revealed to the character and not read since, not when
-- the DM edits them; a newly shown beat makes its quest news again.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('12930000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'unread4b-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 2) n;
insert into public.campaigns (id, user_id, name, game_system) values
  ('12930000-0000-4000-8000-000000000010', '12930000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('12930000-0000-4000-8000-000000000020', '12930000-0000-4000-8000-000000000002', '12930000-0000-4000-8000-000000000002',
   '12930000-0000-4000-8000-000000000010', 'Tansy', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12930000-0000-4000-8000-000000000010', '12930000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('12930000-0000-4000-8000-000000000010', '12930000-0000-4000-8000-000000000002', 'player', 'Lotte', '12930000-0000-4000-8000-000000000020')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Shared now: the writers log each reveal.
insert into public.notes (id, user_id, campaign_id, title, audience, audience_members) values
  ('12930000-0000-4000-8000-000000000030', '12930000-0000-4000-8000-000000000001', '12930000-0000-4000-8000-000000000010',
   'The ferryman''s debt', 'members', array['12930000-0000-4000-8000-000000000020']::uuid[]);
insert into public.puzzle_rooms (id, user_id, campaign_id, name, audience, audience_members) values
  ('12930000-0000-4000-8000-000000000040', '12930000-0000-4000-8000-000000000001', '12930000-0000-4000-8000-000000000010',
   'The singing door', 'members', array['12930000-0000-4000-8000-000000000020']::uuid[]);
insert into public.quests (id, user_id, campaign_id, title, status) values
  ('12930000-0000-4000-8000-000000000050', '12930000-0000-4000-8000-000000000001', '12930000-0000-4000-8000-000000000010',
   'The lost bell', 'active');
insert into public.quest_beats (id, quest_id, campaign_id, title, visibility) values
  ('12930000-0000-4000-8000-000000000060', '12930000-0000-4000-8000-000000000050', '12930000-0000-4000-8000-000000000010', 'Hear the bell', 'revealed'),
  ('12930000-0000-4000-8000-000000000061', '12930000-0000-4000-8000-000000000050', '12930000-0000-4000-8000-000000000010', 'Find the tower', 'hidden');

-- Bug caught: a writer missing, so a newly shared note, puzzle or quest beat leaves no reveal.
select is((select count(*)::int from public.reveals where campaign_id = '12930000-0000-4000-8000-000000000010'
            and (note_id is not null or puzzle_id is not null or quest_beat_id is not null)), 3,
  'sharing a note, a puzzle and a quest beat each logs one reveal; the hidden beat logs none');
select throws_ok($$ insert into public.reveals (campaign_id, party_member_id, note_id, puzzle_id)
  values ('12930000-0000-4000-8000-000000000010', '12930000-0000-4000-8000-000000000020',
          '12930000-0000-4000-8000-000000000030', '12930000-0000-4000-8000-000000000040') $$,
  '23514', null, 'a reveal names one thing, of any kind');

-- Move the moments into the past so a read (stamped now) comes after them.
update public.reveals set revealed_at = '2026-11-01T10:00:00Z' where campaign_id = '12930000-0000-4000-8000-000000000010';

create function pg_temp.unread() returns text language sql as $$
  select coalesce(string_agg(kind || ':' || coalesce(title, '-'), ',' order by kind), '')
    from public.get_my_unread('12930000-0000-4000-8000-000000000010');
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12930000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(pg_temp.unread(), 'note:The ferryman''s debt,puzzle:The singing door,quest:The lost bell',
  'a revealed note, puzzle and quest are new');

insert into public.player_read_items (user_id, campaign_id, entity_type, entity_id) values
  ('12930000-0000-4000-8000-000000000002', '12930000-0000-4000-8000-000000000010', 'note', '12930000-0000-4000-8000-000000000030'),
  ('12930000-0000-4000-8000-000000000002', '12930000-0000-4000-8000-000000000010', 'puzzle', '12930000-0000-4000-8000-000000000040'),
  ('12930000-0000-4000-8000-000000000002', '12930000-0000-4000-8000-000000000010', 'quest', '12930000-0000-4000-8000-000000000050');
select is(pg_temp.unread(), '', 'reading them clears them');

-- The DM edits all three.
reset role;
update public.notes set title = 'The ferryman''s debt, paid' where id = '12930000-0000-4000-8000-000000000030';
update public.puzzle_rooms set name = 'The silent door' where id = '12930000-0000-4000-8000-000000000040';
update public.quests set title = 'The bell, found' where id = '12930000-0000-4000-8000-000000000050';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12930000-0000-4000-8000-000000000002","role":"authenticated"}', true);
-- Bug caught (the maintainer: "new" means newly revealed): an edit lighting the dot again.
select is(pg_temp.unread(), '', 'a DM edit after the read does not relight any of them');

-- A new beat is shown: the quest is news again.
reset role;
update public.quest_beats set visibility = 'revealed' where id = '12930000-0000-4000-8000-000000000061';
update public.reveals set revealed_at = now() + interval '1 minute' where quest_beat_id = '12930000-0000-4000-8000-000000000061';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12930000-0000-4000-8000-000000000002","role":"authenticated"}', true);
-- Bug caught: a quest that moved on (a newly shown beat) staying quiet.
select is(pg_temp.unread(), 'quest:The bell, found', 'a newly shown beat makes its quest news again');

-- Unshared or shelved: not news.
reset role;
update public.quests set status = 'undiscovered' where id = '12930000-0000-4000-8000-000000000050';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"12930000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(pg_temp.unread(), '', 'a quest the Quest Log does not list is not news');

-- Already shared before the deploy: backfilled as history.
reset role;
select is((select count(*)::int from public.reveals where approximate and campaign_id = '12930000-0000-4000-8000-000000000010'), 0,
  'positive control: nothing here was backfilled (the backfill ran when the migration did)');
insert into public.reveals (campaign_id, party_member_id, note_id, revealed_at, approximate)
values ('12930000-0000-4000-8000-000000000010', '12930000-0000-4000-8000-000000000020',
        (select id from public.notes where id = '12930000-0000-4000-8000-000000000030'), now(), true)
on conflict do nothing;
select is((select count(*)::int from public.reveals where note_id = '12930000-0000-4000-8000-000000000030'), 1,
  'one reveal per note and character');
select ok((select not approximate from public.reveals where note_id = '12930000-0000-4000-8000-000000000030'),
  'the first moment stands');

select * from finish();
rollback;
