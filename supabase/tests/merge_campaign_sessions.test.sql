begin;

create extension if not exists pgtap with schema extensions;
select plan(21);

-- merge_campaign_sessions (20261006151947): two log rows for one evening, the
-- run and the written-up recap, become one row carrying both.

-- ── Every link into the log is one the merge moves ──────────────────────────
-- The function lists these by hand; a new foreign key into campaign_sessions
-- fails here until the merge moves it too.

select set_eq(
  $$ select c.conrelid::regclass::text from pg_constraint c
      where c.contype = 'f' and c.confrelid = 'public.campaign_sessions'::regclass $$,
  array['notes', 'session_availability', 'session_rsvp_invites', 'encounter_state', 'reveals',
        'discovered_monsters', 'quest_beat_transitions', 'npc_memories',
        'character_caretakers', 'agent_sessions', 'story_facts', 'party_member_memories',
        'canon_clues', 'canon_force_steps', 'canon_force_ticks', 'canon_lore_passages', 'canon_entries'],
  'the merge moves every link into the session log'
);

-- ── Fixture ──────────────────────────────────────────────────────────────────

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('98600000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'session-merge-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98600000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'session-merge-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98600000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'session-merge-outsider@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name) values
  ('98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001', 'Merged'),
  ('98600000-0000-4000-8000-000000000011', '98600000-0000-4000-8000-000000000003', 'Elsewhere');

insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001', 'dm', 'DM'),
  ('98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000002', 'player', 'Player'),
  ('98600000-0000-4000-8000-000000000011', '98600000-0000-4000-8000-000000000003', 'dm', 'Other DM')
on conflict (campaign_id, user_id) do update set role = excluded.role;

-- The evening as it was run (the clock, an encounter) and as it was written up
-- (a title, the recap note, the plan it was).
insert into public.campaign_sessions (id, campaign_id, user_id, number, title, played_on, started_at, ended_at) values
  ('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001',
   14, null, null, timestamptz '2026-10-02 18:00+00', timestamptz '2026-10-02 23:20+00'),
  ('98600000-0000-4000-8000-000000000021', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001',
   14, 'The Wolves of Dougan''s Hole', date '2026-10-02', null, null),
  -- Running now: never merged.
  ('98600000-0000-4000-8000-000000000022', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001',
   15, null, null, now(), null),
  -- Another campaign's session.
  ('98600000-0000-4000-8000-000000000023', '98600000-0000-4000-8000-000000000011', '98600000-0000-4000-8000-000000000003',
   14, 'Theirs', date '2026-10-02', null, null);

insert into public.notes (id, user_id, campaign_id, title, session_id)
values ('98600000-0000-4000-8000-000000000030', '98600000-0000-4000-8000-000000000001', '98600000-0000-4000-8000-000000000010',
        'Recap', '98600000-0000-4000-8000-000000000021');
update public.campaign_sessions set recap_note_id = '98600000-0000-4000-8000-000000000030'
 where id = '98600000-0000-4000-8000-000000000021';
-- The absorbed row carries the plan the evening was scheduled with; the kept one, the run, has none.
update public.campaign_sessions
   set scheduled_on = date '2026-10-02', scheduled_time = '19:30', schedule_status = 'confirmed',
       duration_minutes = 180, min_attendance = 3, schedule_note = 'Bring the map'
 where id = '98600000-0000-4000-8000-000000000021';
-- Two evenings that each hold a plan: the kept row's own plan must stand whole.
insert into public.campaign_sessions (id, campaign_id, user_id, title, scheduled_on, schedule_status, min_attendance) values
  ('98600000-0000-4000-8000-000000000024', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001',
   'Kept plan', date '2026-11-01', 'confirmed', 2),
  ('98600000-0000-4000-8000-000000000025', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001',
   'Absorbed plan', date '2026-11-02', 'proposed', 4);

-- RSVPs: the player answered for both evenings (the kept row's answer stands), the DM only for the absorbed one.
insert into public.session_availability (session_id, campaign_id, user_id, available) values
  ('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000002', true),
  ('98600000-0000-4000-8000-000000000021', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000002', false),
  ('98600000-0000-4000-8000-000000000021', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000001', true);
insert into public.session_rsvp_invites (id, session_id, campaign_id, user_id, token) values
  ('98600000-0000-4000-8000-0000000000a1', '98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000010',
   '98600000-0000-4000-8000-000000000002', '98600000-0000-4000-8000-0000000000b1'),
  ('98600000-0000-4000-8000-0000000000a2', '98600000-0000-4000-8000-000000000021', '98600000-0000-4000-8000-000000000010',
   '98600000-0000-4000-8000-000000000002', '98600000-0000-4000-8000-0000000000b2'),
  ('98600000-0000-4000-8000-0000000000a3', '98600000-0000-4000-8000-000000000021', '98600000-0000-4000-8000-000000000010',
   '98600000-0000-4000-8000-000000000001', '98600000-0000-4000-8000-0000000000b3');

-- One reveal of each kind, filed under the session that is absorbed (updated into it, so no insert trigger
-- decides the session).
insert into public.party_members (id, user_id, campaign_id, name, ruleset)
values ('98600000-0000-4000-8000-000000000050', '98600000-0000-4000-8000-000000000002', '98600000-0000-4000-8000-000000000010', 'Wren', '2024');
insert into public.npcs (id, user_id, campaign_id, name)
values ('98600000-0000-4000-8000-000000000051', '98600000-0000-4000-8000-000000000001', '98600000-0000-4000-8000-000000000010', 'Mira');
insert into public.locations (id, user_id, campaign_id, name)
values ('98600000-0000-4000-8000-000000000052', '98600000-0000-4000-8000-000000000001', '98600000-0000-4000-8000-000000000010', 'The Steps');
insert into public.scriptorium_documents (id, user_id, campaign_id, title)
values ('98600000-0000-4000-8000-000000000053', '98600000-0000-4000-8000-000000000001', '98600000-0000-4000-8000-000000000010', 'A letter');
insert into public.reveals (id, campaign_id, party_member_id, npc_id, location_id, document_id) values
  ('98600000-0000-4000-8000-000000000060', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000050', '98600000-0000-4000-8000-000000000051', null, null),
  ('98600000-0000-4000-8000-000000000061', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000050', null, '98600000-0000-4000-8000-000000000052', null),
  ('98600000-0000-4000-8000-000000000062', '98600000-0000-4000-8000-000000000010', '98600000-0000-4000-8000-000000000050', null, null, '98600000-0000-4000-8000-000000000053');
update public.reveals set session_id = '98600000-0000-4000-8000-000000000021'
 where id in ('98600000-0000-4000-8000-000000000060', '98600000-0000-4000-8000-000000000061', '98600000-0000-4000-8000-000000000062');

set local role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', true);

-- ── Refusals ─────────────────────────────────────────────────────────────────

select set_config('request.jwt.claim.sub', '98600000-0000-4000-8000-000000000002', true);
select throws_ok(
  $$ select public.merge_campaign_sessions('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000021') $$,
  'Not authorized', 'a player cannot merge sessions');

select set_config('request.jwt.claim.sub', '98600000-0000-4000-8000-000000000003', true);
select throws_ok(
  $$ select public.merge_campaign_sessions('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000021') $$,
  'Not authorized', 'nor can the DM of another campaign');
select throws_ok(
  $$ select public.merge_campaign_sessions('98600000-0000-4000-8000-000000000023', '98600000-0000-4000-8000-000000000021') $$,
  'Not authorized', 'nor pull another campaign''s session into theirs');

select set_config('request.jwt.claim.sub', '98600000-0000-4000-8000-000000000001', true);
select throws_ok(
  $$ select public.merge_campaign_sessions('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000023') $$,
  'Not authorized', 'the DM cannot reach across campaigns either');
select throws_ok(
  $$ select public.merge_campaign_sessions('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000022') $$,
  'End the running session before merging it', 'the running session is never merged');
select throws_ok(
  $$ select public.merge_campaign_sessions('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000020') $$,
  'A session cannot be merged into itself', 'nor a session into itself');

-- ── The merge (positive control) ─────────────────────────────────────────────

select is(
  (public.merge_campaign_sessions('98600000-0000-4000-8000-000000000020', '98600000-0000-4000-8000-000000000021')).title,
  'The Wolves of Dougan''s Hole', 'the kept session takes the title it lacked');
select is((select count(*)::integer from public.campaign_sessions where id = '98600000-0000-4000-8000-000000000021'), 0,
  'the absorbed session is gone');
select is((select started_at from public.campaign_sessions where id = '98600000-0000-4000-8000-000000000020'),
  timestamptz '2026-10-02 18:00+00', 'the run is kept');
select is((select played_on from public.campaign_sessions where id = '98600000-0000-4000-8000-000000000020'),
  date '2026-10-02', 'and the evening it was played');
select is((select session_id from public.notes where id = '98600000-0000-4000-8000-000000000030'),
  '98600000-0000-4000-8000-000000000020'::uuid, 'the recap note follows');
select lives_ok(
  $$ select public.merge_campaign_sessions('98600000-0000-4000-8000-000000000024', '98600000-0000-4000-8000-000000000025') $$,
  'two planned evenings merge');
-- Read as the owner: RLS hides another campaign's row from this DM either way.
reset role;
select is((select row(scheduled_on, scheduled_time, schedule_status, duration_minutes, min_attendance, schedule_note)::text
             from public.campaign_sessions where id = '98600000-0000-4000-8000-000000000020'),
  row(date '2026-10-02', time '19:30', 'confirmed', 180, 3, 'Bring the map')::text,
  'a kept session with no plan takes the plan of the one it absorbs');
select is((select available from public.session_availability
            where session_id = '98600000-0000-4000-8000-000000000020' and user_id = '98600000-0000-4000-8000-000000000002'),
  true, 'a player who answered for both keeps the answer given to the kept session');
select is((select array_agg(user_id::text order by user_id) from public.session_availability where session_id = '98600000-0000-4000-8000-000000000020'),
  array['98600000-0000-4000-8000-000000000001', '98600000-0000-4000-8000-000000000002'],
  'and an answer only the absorbed session had moves across');
select is((select array_agg(token::text order by token) from public.session_rsvp_invites where session_id = '98600000-0000-4000-8000-000000000020'),
  array['98600000-0000-4000-8000-0000000000b1', '98600000-0000-4000-8000-0000000000b3'],
  'the mails already sent still answer: the kept token stays and the other player''s moves across');
select is((select row(title, scheduled_on, schedule_status, min_attendance)::text from public.campaign_sessions where id = '98600000-0000-4000-8000-000000000024'),
  row('Kept plan', date '2026-11-01', 'confirmed', 2)::text, 'and the kept session''s own plan stands whole');
select is((select count(*)::integer from public.reveals where session_id = '98600000-0000-4000-8000-000000000020'), 3,
  'a person, a place and a handout reveal each follow');
select is((select count(*)::integer from public.campaign_sessions where id = '98600000-0000-4000-8000-000000000023'), 1,
  'another campaign''s session is untouched');

-- The recap pointer follows the merge: the note move clears the absorbed row's, the kept row takes it over.
select is(
  (select recap_note_id from public.campaign_sessions where id = '98600000-0000-4000-8000-000000000020'),
  '98600000-0000-4000-8000-000000000030'::uuid,
  'the absorbed session''s recap becomes the kept session''s');

select * from finish();
rollback;
