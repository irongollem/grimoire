begin;

create extension if not exists pgtap with schema extensions;
select plan(74);

-- The session log (#985, 20261006072708 + 20261006072853). A session is a row
-- in a log: a DM-given number that is a label (repeats allowed), an optional
-- title, a span when it ran, the note written about it, and everything the
-- party learned during it.

-- ── Shape ────────────────────────────────────────────────────────────────────

select has_table('public', 'campaign_sessions', 'a session is a row in a log');
select hasnt_table('public', 'campaign_session_state', 'the overwritten single row is gone');
select has_function('public', 'start_campaign_session', array['uuid', 'uuid', 'integer', 'text', 'date'], 'start says which planned session or regular evening it is');
select has_function('public', 'end_campaign_session', array['uuid'], 'closing the table is a command');
select has_function('public', 'resume_campaign_session', array['uuid'], 'an ended session can be continued');
select has_function('public', 'get_player_sessions', array['uuid'], 'players read past sessions through a projection');
select hasnt_column('public', 'notes', 'session_num', 'the number lives on the session, not the note');
select has_column('public', 'notes', 'session_id', 'a session note links to its session');

-- ── Fixture ──────────────────────────────────────────────────────────────────

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('98500000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'log-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98500000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'log-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98500000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'log-outsider@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98500000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'log-codm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system)
values ('98500000-0000-4000-8000-000000000010', '98500000-0000-4000-8000-000000000001', 'Logged', 'dnd5e-2014');

insert into public.party_members (id, user_id, campaign_id, name, ruleset)
values ('98500000-0000-4000-8000-000000000030', '98500000-0000-4000-8000-000000000002', '98500000-0000-4000-8000-000000000010', 'Wren', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('98500000-0000-4000-8000-000000000010', '98500000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('98500000-0000-4000-8000-000000000010', '98500000-0000-4000-8000-000000000002', 'player', 'Player', '98500000-0000-4000-8000-000000000030'),
  ('98500000-0000-4000-8000-000000000010', '98500000-0000-4000-8000-000000000004', 'dm', 'Co-DM', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.quests (id, user_id, campaign_id, title) values
  ('98500000-0000-4000-8000-000000000020', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', 'Open chain');
insert into public.quest_beats (id, quest_id, campaign_id, title, visibility, is_improvised) values
  ('98500000-0000-4000-8000-000000000021', '98500000-0000-4000-8000-000000000020', '98500000-0000-4000-8000-000000000010', 'A', 'hidden', false);
insert into public.encounters (id, user_id, campaign_id, name)
values ('98500000-0000-4000-8000-000000000040', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', 'Ambush');
-- A planned evening is a session that has not started (#1437 n4), and another campaign's own plan.
insert into public.campaign_sessions (id, user_id, campaign_id, title, scheduled_on, scheduled_time, schedule_status)
values ('98500000-0000-4000-8000-000000000050', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010',
        'Into the Mere (plan)', current_date, '19:30', 'proposed');
insert into public.campaigns (id, user_id, name, game_system)
values ('98500000-0000-4000-8000-000000000011', '98500000-0000-4000-8000-000000000003', 'Elsewhere', 'dnd5e-2014');
-- The same DM also runs that campaign, so RLS lets them see its plan: only the function's own campaign scope
-- stands between naming it under campaign A's id and starting it.
insert into public.campaign_members (campaign_id, user_id, role, display_name)
values ('98500000-0000-4000-8000-000000000011', '98500000-0000-4000-8000-000000000001', 'dm', 'DM')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.campaign_sessions (id, user_id, campaign_id, title, scheduled_on, schedule_status)
values ('98500000-0000-4000-8000-000000000052', '98500000-0000-4000-8000-000000000003', '98500000-0000-4000-8000-000000000011',
        'Theirs', current_date + 2, 'confirmed');

insert into public.npcs (id, user_id, campaign_id, name, audience, audience_members, player_visible_fields) values
  ('98500000-0000-4000-8000-000000000060', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', 'Met in play', 'nobody', '{}'::uuid[], array['name']),
  ('98500000-0000-4000-8000-000000000061', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', 'Met in prep', 'nobody', '{}'::uuid[], array['name']),
  ('98500000-0000-4000-8000-000000000062', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', 'Met in the break', 'nobody', '{}'::uuid[], array['name']);
insert into public.locations (id, user_id, campaign_id, name)
values ('98500000-0000-4000-8000-000000000070', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', 'The Inn');
insert into public.scriptorium_documents (id, user_id, campaign_id, title)
values ('98500000-0000-4000-8000-000000000080', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', 'A letter');

-- ── Starting ─────────────────────────────────────────────────────────────────

set local role authenticated;
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- Shared during prep, before the session starts.
update public.npcs set audience = 'members', audience_members = array['98500000-0000-4000-8000-000000000030']::uuid[]
 where id = '98500000-0000-4000-8000-000000000061';
select is((select session_id from public.reveals where npc_id = '98500000-0000-4000-8000-000000000061'),
  null, 'a share while no session is open belongs to none yet');

select is((public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010',
  p_session_id => '98500000-0000-4000-8000-000000000050', p_number => 15, p_title => ' Into the Mere ')).number,
  15, 'the DM says which session it is');
select set_config('grimoire.s15', (select id::text from public.campaign_sessions where number = 15), true);
select is((select title from public.campaign_sessions where number = 15), 'Into the Mere', 'the title is trimmed');
select is(current_setting('grimoire.s15'), '98500000-0000-4000-8000-000000000050',
  'starting a planned session starts that row, the plan is the session and no second record appears');
select is((select row(started_at is not null, schedule_status, scheduled_on = current_date)::text
             from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000050'),
  row(true, 'confirmed', true)::text, 'it starts, and playing a proposed evening confirms it');
select is((select session_id::text from public.reveals where npc_id = '98500000-0000-4000-8000-000000000061'),
  current_setting('grimoire.s15'), 'what was shared during prep joins the session started next');

-- Re-starting returns the open session and keeps its clock (backdated so the
-- comparison means something inside one transaction).
update public.campaign_sessions set started_at = timestamptz '2026-10-05 19:30+00'
 where id = current_setting('grimoire.s15')::uuid;
select is((public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_number => 99, p_title => 'ignored')).number,
  15, 're-starting while one is open returns the open session');
select is((select started_at from public.campaign_sessions where id = current_setting('grimoire.s15')::uuid),
  timestamptz '2026-10-05 19:30+00', 'and keeps its clock');
select is((select count(*)::integer from public.campaign_sessions where campaign_id = '98500000-0000-4000-8000-000000000010'),
  1, 'and makes no second row');

select throws_ok(
  $$ insert into public.campaign_sessions (campaign_id, started_at) values ('98500000-0000-4000-8000-000000000010', now()) $$,
  '23505', null, 'two open sessions in one campaign are refused');

-- ── During play ──────────────────────────────────────────────────────────────

update public.npcs set audience = 'members', audience_members = array['98500000-0000-4000-8000-000000000030']::uuid[]
 where id = '98500000-0000-4000-8000-000000000060';
select is((select session_id::text from public.reveals where npc_id = '98500000-0000-4000-8000-000000000060'),
  current_setting('grimoire.s15'), 'a person met during play belongs to the open session');

update public.locations set audience = 'members', audience_members = array['98500000-0000-4000-8000-000000000030']::uuid[]
 where id = '98500000-0000-4000-8000-000000000070';
select is((select session_id::text from public.reveals where location_id = '98500000-0000-4000-8000-000000000070'),
  current_setting('grimoire.s15'), 'a place shared during play is recorded, in the open session');

update public.scriptorium_documents set audience = 'members', audience_members = array['98500000-0000-4000-8000-000000000030']::uuid[]
 where id = '98500000-0000-4000-8000-000000000080';
select is((select session_id::text from public.reveals where document_id = '98500000-0000-4000-8000-000000000080'),
  current_setting('grimoire.s15'), 'a handout shared during play is recorded, in the open session');

insert into public.encounter_state (encounter_id, campaign_id, user_id, is_running, started_at, session_id)
values ('98500000-0000-4000-8000-000000000040', '98500000-0000-4000-8000-000000000010',
        '98500000-0000-4000-8000-000000000001', true, now(), current_setting('grimoire.s15')::uuid);
select public.transition_quest_runtime(
  '98500000-0000-4000-8000-000000000010', '98500000-0000-4000-8000-000000000020',
  (select id from public.quest_threads where quest_id = '98500000-0000-4000-8000-000000000020' and label = 'Main'),
  'start', 0, '98500000-0000-4000-8000-000000000021');
select is((select session_id::text from public.quest_beat_transitions where campaign_id = '98500000-0000-4000-8000-000000000010' order by seq limit 1),
  current_setting('grimoire.s15'), 'a quest step taken during play belongs to the open session');

-- ── The player's view ────────────────────────────────────────────────────────

select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.campaign_sessions), 0, 'a player cannot read the session rows');
select is((select number from public.get_player_session_state('98500000-0000-4000-8000-000000000010')),
  15, 'a player learns which session is running');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('get_player_session_state', 'get_player_sessions')
    and pg_get_function_result(p.oid) like '%user_id%'),
  'neither projection hands back who started a session');
select is((select title from public.get_player_sessions('98500000-0000-4000-8000-000000000010')),
  'Into the Mere', 'a player reads past session labels');
select is((select row(scheduled_on = current_date, scheduled_time, schedule_status)::text
             from public.get_player_sessions('98500000-0000-4000-8000-000000000010')),
  row(true, '19:30:00'::time, 'confirmed')::text, 'and the plan it was started from, through the one door a player has');
select is((select count(*)::integer from public.reveals where location_id is not null), 1, 'a player reads their own place reveals');
update public.reveals set session_id = null where npc_id = '98500000-0000-4000-8000-000000000060';
select is((select session_id::text from public.reveals where npc_id = '98500000-0000-4000-8000-000000000060'),
  current_setting('grimoire.s15'), 'a player cannot move a learned moment (the DM-only policy filters it out)');
select throws_ok(
  $$ select public.start_campaign_session('98500000-0000-4000-8000-000000000010') $$,
  'Not authorized', 'a player cannot start a session');
select throws_ok(
  format($$ select public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_session_id => %L) $$,
    current_setting('grimoire.s15')),
  'Not authorized', 'nor a planned one by naming it');
select throws_ok(
  $$ select public.end_campaign_session('98500000-0000-4000-8000-000000000010') $$,
  'Not authorized', 'a player cannot end one');

select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000003', true);
select throws_ok(
  $$ select * from public.get_player_sessions('98500000-0000-4000-8000-000000000010') $$,
  'Not authorized', 'a stranger cannot read a campaign''s sessions');
select throws_ok(
  $$ select * from public.get_player_session_state('98500000-0000-4000-8000-000000000010') $$,
  'Not authorized', 'nor whether its table is sitting');

-- ── Ending ───────────────────────────────────────────────────────────────────

select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000001', true);
select public.end_campaign_session('98500000-0000-4000-8000-000000000010');
-- Ending stops nothing (20261030230228): the fight and the thread carry over.
select is((select is_running from public.encounter_state where encounter_id = '98500000-0000-4000-8000-000000000040'),
  true, 'ending a session leaves the fight live, so the next session carries on from the same round');
select is((select status from public.quest_runtime_state where quest_id = '98500000-0000-4000-8000-000000000020'),
  'running', 'ending a session leaves the quest thread running, so Advance works next session');
select isnt((select ended_at from public.campaign_sessions where id = current_setting('grimoire.s15')::uuid),
  null, 'the session records when it ended');

select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.get_player_session_state('98500000-0000-4000-8000-000000000010')),
  0, 'a closed session projects nothing');

-- ── Continuing (#1058, 20261014064329) ───────────────────────────────────────
-- An evening ended by accident is reopened, not started again.

select throws_ok(
  format($$ select public.resume_campaign_session(%L) $$, current_setting('grimoire.s15')),
  'Not authorized', 'a player cannot continue a session');
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000003', true);
select throws_ok(
  format($$ select public.resume_campaign_session(%L) $$, current_setting('grimoire.s15')),
  'Not authorized', 'nor can a stranger');
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000001', true);

-- Shared during the break, while nothing was open. The end is backdated so
-- the break has a length inside one transaction, where now() never moves.
update public.campaign_sessions set ended_at = timestamptz '2026-10-05 22:00+00'
 where id = current_setting('grimoire.s15')::uuid;
update public.npcs set audience = 'members', audience_members = array['98500000-0000-4000-8000-000000000030']::uuid[]
 where id = '98500000-0000-4000-8000-000000000062';

select is((public.resume_campaign_session(current_setting('grimoire.s15')::uuid)).id::text,
  current_setting('grimoire.s15'), 'the DM continues the session they ended');
select is((select ended_at from public.campaign_sessions where id = current_setting('grimoire.s15')::uuid),
  null, 'it is open again');
select is((select started_at from public.campaign_sessions where id = current_setting('grimoire.s15')::uuid),
  timestamptz '2026-10-05 19:30+00', 'with its clock from the first start');
select is((select count(*)::integer from public.campaign_sessions where campaign_id = '98500000-0000-4000-8000-000000000010'),
  1, 'and no second row');
select is((select session_id::text from public.reveals where npc_id = '98500000-0000-4000-8000-000000000062'),
  current_setting('grimoire.s15'), 'what was shared during the break joins the session it interrupted');
select is((public.resume_campaign_session(current_setting('grimoire.s15')::uuid)).id::text,
  current_setting('grimoire.s15'), 'continuing the open session again returns it');
select public.end_campaign_session('98500000-0000-4000-8000-000000000010');

-- A second session, deliberately numbered like an earlier one: labels repeat.
select public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_number => 15, p_title => 'Into the Mere, again');
select is((select count(*)::integer from public.campaign_sessions where number = 15), 2,
  'two sessions can share a number');
select throws_ok(
  format($$ select public.resume_campaign_session(%L) $$, current_setting('grimoire.s15')),
  'End the running session before continuing another', 'a session cannot be continued while another runs');
select public.end_campaign_session('98500000-0000-4000-8000-000000000010');
select throws_ok(
  format($$ select public.resume_campaign_session(%L) $$, current_setting('grimoire.s15')),
  'Only the most recent session can be continued', 'only the latest run can be continued');

insert into public.campaign_sessions (id, campaign_id, number, title, played_on)
values ('98500000-0000-4000-8000-000000000095', '98500000-0000-4000-8000-000000000010', 3, 'Logged afterwards', current_date);
select throws_ok(
  $$ select public.resume_campaign_session('98500000-0000-4000-8000-000000000095') $$,
  'Only a session that was run can be continued', 'a session logged by hand has no run to continue');
delete from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000095';

-- An unnumbered test start.
select is((public.start_campaign_session('98500000-0000-4000-8000-000000000010')).number, null,
  'a session may start with no number');
select public.end_campaign_session('98500000-0000-4000-8000-000000000010');

-- ── Starting a plan, an evening, or nothing (#1437 n4, 20261214094436) ───────

insert into public.campaign_sessions (id, user_id, campaign_id, played_on)
values ('98500000-0000-4000-8000-000000000053', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010', current_date - 1);
insert into public.campaign_sessions (id, user_id, campaign_id, title, scheduled_on, replaces_date, schedule_status)
values ('98500000-0000-4000-8000-000000000054', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010',
        'The Heist', current_date + 3, current_date + 3, 'regular');

select throws_ok(
  $$ select public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_session_id => '98500000-0000-4000-8000-000000000052') $$,
  'Not authorized', 'a DM of two campaigns cannot start one''s plan by naming it under the other''s id');
select is((select started_at from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000052'), null,
  'and that plan did not start');
select throws_ok(
  $$ select public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_session_id => '98500000-0000-4000-8000-000000000053') $$,
  'That session has already been played', 'an evening already in the log is not started again');
select throws_ok(
  $$ select public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010',
       p_session_id => '98500000-0000-4000-8000-000000000054', p_cadence_date => current_date) $$,
  'Start a planned session or a regular evening, not both', 'a plan and a regular evening together say two things');

-- A regular evening that was named and not yet played: the numbers and the title come from the DM.
select is((public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010',
  p_session_id => '98500000-0000-4000-8000-000000000054', p_number => 21, p_title => 'The Heist, night one')).number,
  21, 'a named regular evening starts as that row, with the number the DM gave');
select is((select row(title, schedule_status)::text from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000054'),
  row('The Heist, night one', 'regular')::text, 'the title comes from the start, and a regular evening stays regular');
select public.end_campaign_session('98500000-0000-4000-8000-000000000010');

-- A computed regular evening has no row until it is played.
select is((public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_cadence_date => current_date - 2)).scheduled_on,
  current_date - 2, 'a regular evening started from the rhythm is recorded as that evening');
select is((select row(schedule_status, replaces_date = scheduled_on, started_at is not null)::text
             from public.campaign_sessions where replaces_date = current_date - 2),
  row('regular', true, true)::text, 'as a regular evening that stands on its own date and has begun');
select public.end_campaign_session('98500000-0000-4000-8000-000000000010');
select throws_ok(
  $$ select public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_cadence_date => current_date - 2) $$,
  'That evening already has a session: start it instead', 'a regular evening can be played once, so it is not offered as next again');
select throws_ok(
  $$ select public.start_campaign_session(p_campaign_id => '98500000-0000-4000-8000-000000000010', p_cadence_date => current_date + 3) $$,
  'That evening already has a session: start it instead', 'nor started as a bare evening when it was already named or moved');

-- A player answers for a planned evening they cannot read the row of.
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000002', true);
select lives_ok(
  $$ insert into public.session_availability (session_id, campaign_id, user_id, available)
     values ('98500000-0000-4000-8000-000000000054', '98500000-0000-4000-8000-000000000010', '98500000-0000-4000-8000-000000000002', true) $$,
  'a player answers for a planned session though campaign_sessions is the DM''s to read');
select throws_ok(
  $$ insert into public.session_availability (session_id, campaign_id, user_id, available)
     values ('98500000-0000-4000-8000-000000000052', '98500000-0000-4000-8000-000000000010', '98500000-0000-4000-8000-000000000002', true) $$,
  null, null, 'but not for a session of another campaign filed under their own');
select throws_ok(
  $$ insert into public.session_availability (session_id, campaign_id, user_id, available)
     values ('98500000-0000-4000-8000-000000000052', '98500000-0000-4000-8000-000000000011', '98500000-0000-4000-8000-000000000002', true) $$,
  '42501', null, 'nor by filing the answer under the other campaign');
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000001', true);

-- ── Corrections and notes ────────────────────────────────────────────────────

select lives_ok(
  $$ update public.reveals set session_id = null where npc_id = '98500000-0000-4000-8000-000000000060' $$,
  'the DM can move a learned moment out of a session');
select throws_ok(
  $$ update public.reveals set revealed_at = now() where npc_id = '98500000-0000-4000-8000-000000000060' $$,
  '42501', null, 'but cannot rewrite when it happened');

insert into public.notes (id, user_id, campaign_id, title, session_id)
values ('98500000-0000-4000-8000-000000000090', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010',
        'Recap', current_setting('grimoire.s15')::uuid);
select is((select s.number from public.notes n join public.campaign_sessions s on s.id = n.session_id
            where n.id = '98500000-0000-4000-8000-000000000090'), 15, 'a session note reads its number through its session');

delete from public.campaign_sessions where id = current_setting('grimoire.s15')::uuid;
select is((select session_id from public.notes where id = '98500000-0000-4000-8000-000000000090'), null,
  'deleting a session keeps its note, unlinked');
select is((select count(*)::integer from public.reveals where npc_id = '98500000-0000-4000-8000-000000000061'), 1,
  'and what the party learned stays learned');

-- ── Cancelling as a co-DM (#1437 review) ─────────────────────────────────────
-- A plan used to be a proposal any DM could cancel; as a session row its delete was its author's or the owner's,
-- so a co-DM's Cancel deleted nothing and said nothing. The owner's plan, and a session the owner played:
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000001', true);
insert into public.campaign_sessions (id, user_id, campaign_id, title, scheduled_on, schedule_status)
values ('98500000-0000-4000-8000-000000000056', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010',
        'Market day', current_date + 9, 'proposed');
insert into public.campaign_sessions (id, user_id, campaign_id, number, title, played_on)
values ('98500000-0000-4000-8000-000000000057', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010',
        3, 'Played', current_date - 30);
insert into public.campaign_sessions (id, user_id, campaign_id, number, title, started_at, ended_at)
values ('98500000-0000-4000-8000-000000000058', '98500000-0000-4000-8000-000000000001', '98500000-0000-4000-8000-000000000010',
        4, 'Run through Start', now() - interval '1 day', now() - interval '20 hours');

select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000002', true);
delete from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000056';
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000004', true);
select is((select count(*)::integer from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000056'), 1,
  'a player cannot cancel a plan');
delete from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000057';
select is((select count(*)::integer from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000057'), 1,
  'a co-DM cannot delete a session another DM played');
delete from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000058';
select is((select count(*)::integer from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000058'), 1,
  'nor one another DM ran through Start');
delete from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000056';
select is((select count(*)::integer from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000056'), 0,
  'a co-DM can cancel a plan another DM made');
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000003', true);
delete from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000057';
select set_config('request.jwt.claim.sub', '98500000-0000-4000-8000-000000000004', true);
select is((select count(*)::integer from public.campaign_sessions where id = '98500000-0000-4000-8000-000000000057'), 1,
  'and an outsider deletes nothing');

select * from finish();
rollback;
