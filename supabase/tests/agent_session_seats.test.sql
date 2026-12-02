begin;

create extension if not exists pgtap with schema extensions;
select plan(7);

-- Who sits at a sitting of the AI table (2 Dec 2026): written by agent-turn with the service role, read by the
-- sitting's owner only, and held by the database to the sitting's owner and campaign whoever writes it.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('12230000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seat-owner@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('12230000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'seat-other@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system)
values
  ('12230000-0000-4000-8000-000000000010', '12230000-0000-4000-8000-000000000001', 'Seat campaign', 'dnd5e-2024'),
  ('12230000-0000-4000-8000-000000000011', '12230000-0000-4000-8000-000000000002', 'Other campaign', 'dnd5e-2024');
insert into public.party_members (id, user_id, campaign_id, name, player_name, ruleset) values
  ('12230000-0000-4000-8000-000000000051', '12230000-0000-4000-8000-000000000001', '12230000-0000-4000-8000-000000000010', 'Rosie', 'x', '2024'),
  ('12230000-0000-4000-8000-000000000052', '12230000-0000-4000-8000-000000000002', '12230000-0000-4000-8000-000000000011', 'Stranger', 'x', '2024');
insert into public.agent_sessions (id, user_id, campaign_id, kind, provider, model)
values ('12230000-0000-4000-8000-000000000020', '12230000-0000-4000-8000-000000000001', '12230000-0000-4000-8000-000000000010', 'solo_table', 'openai', 'gpt-test');

-- ── The server writes the seats ───────────────────────────────────────────
select lives_ok(
  $$ insert into public.agent_session_seats (session_id, party_member_id, user_id, presence)
     values ('12230000-0000-4000-8000-000000000020', '12230000-0000-4000-8000-000000000051', '12230000-0000-4000-8000-000000000001', 'speaking') $$,
  'a seat for a party member of the sitting''s campaign, owned by the sitting''s owner'
);
-- Bug caught: a seat for another campaign's character, which would tell the narrator about someone else's party.
select throws_ok(
  $$ insert into public.agent_session_seats (session_id, party_member_id, user_id, presence)
     values ('12230000-0000-4000-8000-000000000020', '12230000-0000-4000-8000-000000000052', '12230000-0000-4000-8000-000000000001', 'present') $$,
  'P0001', 'a seat''s character must be of its sitting''s campaign',
  'a seat never holds a character of another campaign'
);
-- Bug caught: a seat owned by someone other than the sitting's owner, so it shows up in their reads instead.
select throws_ok(
  $$ update public.agent_session_seats set user_id = '12230000-0000-4000-8000-000000000002'
     where session_id = '12230000-0000-4000-8000-000000000020' $$,
  'P0001', 'a seat belongs to its sitting''s owner',
  'a seat is always its sitting''s owner''s'
);
select throws_ok(
  $$ insert into public.agent_session_seats (session_id, party_member_id, user_id, presence)
     values ('12230000-0000-4000-8000-000000000020', '12230000-0000-4000-8000-000000000051', '12230000-0000-4000-8000-000000000001', 'asleep') $$,
  '23514', null,
  'a seat is absent, present or speaking, nothing else'
);

-- ── The owner reads; nobody else does, and nobody writes from a client ────
set local role authenticated;
select set_config('request.jwt.claim.sub', '12230000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
-- Positive control for the empty read below.
select is((select presence from public.agent_session_seats), 'speaking', 'the owner reads their sitting''s seats');
select throws_ok(
  $$ update public.agent_session_seats set presence = 'absent' $$,
  '42501', null,
  'a client cannot change a seat: agent-turn writes them'
);

select set_config('request.jwt.claim.sub', '12230000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.agent_session_seats), 0, 'nobody else reads them');

select * from finish();
rollback;
