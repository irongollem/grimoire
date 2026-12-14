begin;

create extension if not exists pgtap with schema extensions;
select plan(33);

-- Cover for the mail-app RSVP path (20260908084110).
--
-- Two properties carry the whole design and both are easy to lose to a later
-- "tidy-up": the token must not be readable from the browser by anyone, DM
-- included, and the three RPCs must refuse a caller who is not service_role
-- even when they hold EXECUTE. Everything else here guards the answer being
-- recorded for the right person.

-- ── Shape ────────────────────────────────────────────────────────────────────

select has_table('public', 'session_rsvp_invites', 'an invitation is a row, so it goes with its session');
select hasnt_table('public', 'session_proposal_invites', 'the proposal table and its invitations are one record with the session now');
select col_is_unique('public', 'session_rsvp_invites', array['session_id', 'user_id'],
  'one invitation per player per date, so re-sending bumps a sequence instead of forking the token');
select has_function('public', 'issue_session_rsvp_invites', array['uuid', 'uuid[]'], 'tokens are minted by an RPC');
select has_function('public', 'get_session_rsvp_invite', array['uuid'], 'the confirmation page reads through an RPC');
select has_function('public', 'record_session_rsvp', array['uuid', 'boolean'], 'the answer is written by an RPC');

-- ── Fixture ──────────────────────────────────────────────────────────────────

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('7a5a0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rsvp-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('7a5a0000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rsvp-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('7a5a0000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rsvp-outsider@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name)
values ('7a5a0000-0000-4000-8000-000000000010', '7a5a0000-0000-4000-8000-000000000001', 'RSVP campaign');

insert into public.campaign_members (campaign_id, user_id, role, display_name)
values
  ('7a5a0000-0000-4000-8000-000000000010', '7a5a0000-0000-4000-8000-000000000001', 'dm', 'RSVP DM'),
  ('7a5a0000-0000-4000-8000-000000000010', '7a5a0000-0000-4000-8000-000000000002', 'player', 'RSVP player')
on conflict (campaign_id, user_id) do update set role = excluded.role;

-- 20 is planned for next week; 21 is an evening that was played (it keeps its plan).
insert into public.campaign_sessions (id, campaign_id, user_id, scheduled_on, scheduled_time, title, schedule_status, played_on)
values
  ('7a5a0000-0000-4000-8000-000000000020', '7a5a0000-0000-4000-8000-000000000010',
   '7a5a0000-0000-4000-8000-000000000001', current_date + 7, '19:30', 'Session 12', 'proposed', null),
  ('7a5a0000-0000-4000-8000-000000000021', '7a5a0000-0000-4000-8000-000000000010',
   '7a5a0000-0000-4000-8000-000000000001', current_date + 14, '19:30', 'Session 13', 'confirmed', current_date - 1);

-- ── The three RPCs refuse a non-service_role caller ──────────────────────────
-- EXECUTE is revoked from authenticated as well, but a revoke is one migration
-- away from being undone by a drop-and-create (see anon_rpc_surface.test.sql).
-- So the guard is asserted from the service_role grant's *inside*: set the
-- claims to an ordinary user while keeping the superuser session, which is what
-- a restored grant would look like.

select set_config('request.jwt.claims',
  '{"sub":"7a5a0000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select throws_ok(
  $$ select public.issue_session_rsvp_invites('7a5a0000-0000-4000-8000-000000000020', array['7a5a0000-0000-4000-8000-000000000002'::uuid]) $$,
  'issue_session_rsvp_invites can only be called by service_role',
  'a logged-in player cannot mint themselves a token');

select throws_ok(
  $$ select public.get_session_rsvp_invite('7a5a0000-0000-4000-8000-0000000000ff') $$,
  'get_session_rsvp_invite can only be called by service_role',
  'a logged-in player cannot enumerate invitations');

select throws_ok(
  $$ select public.record_session_rsvp('7a5a0000-0000-4000-8000-0000000000ff', true) $$,
  'record_session_rsvp can only be called by service_role',
  'a logged-in player cannot answer through the RPC directly');

-- ── The table is invisible from the browser, to everyone ─────────────────────
-- RLS is on with no policies. The DM case is the one that matters: a DM who
-- could read these tokens could accept on behalf of every player at the table.

select is_empty(
  $$ select policyname from pg_policies where schemaname = 'public' and tablename = 'session_rsvp_invites' $$,
  'the table carries no policies at all — the absence is the lockdown, not an oversight');

select is(
  (select relrowsecurity from pg_class where oid = 'public.session_rsvp_invites'::regclass),
  true,
  'row level security is enabled, so no-policies means deny-all rather than wide open');

-- ── Issuing ──────────────────────────────────────────────────────────────────

select set_config('request.jwt.claims', '{"role":"service_role"}', true);

select is(
  (select count(*)::int from public.issue_session_rsvp_invites(
     '7a5a0000-0000-4000-8000-000000000020',
     array['7a5a0000-0000-4000-8000-000000000002'::uuid])),
  1,
  'a campaign member named in the request gets exactly one token');

-- The caller passes ids as a hint; membership is re-derived. A stale or forged
-- id must yield nothing rather than an invitation to a stranger.
select is(
  (select count(*)::int from public.issue_session_rsvp_invites(
     '7a5a0000-0000-4000-8000-000000000020',
     array['7a5a0000-0000-4000-8000-000000000003'::uuid])),
  0,
  'someone who is not in the campaign gets no invitation, however they were named');

select is(
  (select count(*)::int from public.issue_session_rsvp_invites(
     '7a5a0000-0000-4000-8000-0000000000aa',
     array['7a5a0000-0000-4000-8000-000000000002'::uuid])),
  0,
  'an unknown session issues nothing instead of raising');

-- Re-issuing supersedes the copy in the recipient's calendar (iTIP SEQUENCE)
-- without rotating the token, so a link in the first mail still works.
create temp table reissued as
  select * from public.issue_session_rsvp_invites(
    '7a5a0000-0000-4000-8000-000000000020',
    array['7a5a0000-0000-4000-8000-000000000002'::uuid]);

select is((select sequence from reissued), 1, 're-issuing bumps the iTIP sequence');
select is(
  (select token from reissued),
  (select token from public.session_rsvp_invites
    where session_id = '7a5a0000-0000-4000-8000-000000000020'),
  're-issuing keeps the token, so an older mail still answers');
select is(
  (select count(*)::int from public.session_rsvp_invites
    where session_id = '7a5a0000-0000-4000-8000-000000000020'),
  1,
  'three issuances leave one invitation, not three');

-- ── Reading ──────────────────────────────────────────────────────────────────

create temp table tok as
  select token from public.session_rsvp_invites
  where session_id = '7a5a0000-0000-4000-8000-000000000020';

-- Uniqueness of the token asserted behaviourally rather than structurally:
-- `col_is_unique` reads unique *constraints*, and this one is a standalone
-- unique index (as `campaigns.ical_token` is), so the structural form would
-- silently check the wrong index. What has to hold is that a token cannot name
-- two invitations, because record_session_rsvp writes availability by token
-- and would otherwise answer in a stranger's name alongside the person who
-- clicked. The second row uses a different session so the (session, user)
-- constraint cannot be the thing that fires.
select throws_ok($$
  insert into public.session_rsvp_invites (campaign_id, session_id, user_id, token)
  values ('7a5a0000-0000-4000-8000-000000000010',
          '7a5a0000-0000-4000-8000-000000000021',
          '7a5a0000-0000-4000-8000-000000000002',
          (select token from public.session_rsvp_invites
            where session_id = '7a5a0000-0000-4000-8000-000000000020'))
$$, '23505', null, 'a token names one invitation — two would answer for two people at once');

select is(
  public.get_session_rsvp_invite((select token from tok)) ->> 'title',
  'Session 12',
  'the page can name the evening it is about to answer for');

select is(
  (select row(i ->> 'scheduled_on', i ->> 'scheduled_time', i ->> 'is_past')::text
     from (select public.get_session_rsvp_invite((select token from tok)) as i) x),
  row((current_date + 7)::text, '19:30:00', 'false')::text,
  'it says when the evening is, and that it is still ahead');

-- A leaked link should not also disclose who it was issued to.
select ok(
  not (public.get_session_rsvp_invite((select token from tok)) ? 'user_id')
  and not (public.get_session_rsvp_invite((select token from tok)) ? 'email'),
  'the invite projection names the session, never the invitee');

select is(
  public.get_session_rsvp_invite('7a5a0000-0000-4000-8000-0000000000ff'),
  null,
  'an unknown token describes nothing');

-- ── Recording ────────────────────────────────────────────────────────────────

select is(
  public.record_session_rsvp((select token from tok), true) ->> 'recorded',
  'true',
  'accepting from the mail app records the answer');

select is(
  (select available from public.session_availability
    where session_id = '7a5a0000-0000-4000-8000-000000000020'
      and user_id = '7a5a0000-0000-4000-8000-000000000002'),
  true,
  'the answer lands on the invitee, not on whoever clicked');

-- Changing your mind is the common case, not an edge case: the same link is
-- clicked twice and the second answer must win rather than conflict.
create temp table second_answer as
  select public.record_session_rsvp((select token from tok), false) as result;

select is(
  (select available from public.session_availability
    where session_id = '7a5a0000-0000-4000-8000-000000000020'
      and user_id = '7a5a0000-0000-4000-8000-000000000002'),
  false,
  'answering again replaces the previous answer');

select isnt(
  (select responded_at from public.session_rsvp_invites
    where session_id = '7a5a0000-0000-4000-8000-000000000020'),
  null,
  'the invitation records that it was answered');

-- A session nobody planned has no date to be past; the page must read false, not null.
insert into public.campaign_sessions (id, campaign_id, user_id, title)
values ('7a5a0000-0000-4000-8000-000000000022', '7a5a0000-0000-4000-8000-000000000010',
        '7a5a0000-0000-4000-8000-000000000001', 'Never planned');
create temp table unplanned_invite as
  select token from public.issue_session_rsvp_invites(
    '7a5a0000-0000-4000-8000-000000000022',
    array['7a5a0000-0000-4000-8000-000000000002'::uuid]);
select is(
  public.get_session_rsvp_invite((select token from unplanned_invite)) ->> 'is_past',
  'false',
  'a session that was never planned is not past (null would read as unknown)');

-- An evening that already happened still answers (the link in an old mail is
-- clicked late) but says it is past, so the page does not ask for a yes.
create temp table played_invite as
  select token from public.issue_session_rsvp_invites(
    '7a5a0000-0000-4000-8000-000000000021',
    array['7a5a0000-0000-4000-8000-000000000002'::uuid]);

select is(
  public.get_session_rsvp_invite((select token from played_invite)) ->> 'is_past',
  'true',
  'a session that was played reads as past');

select is(
  public.record_session_rsvp((select token from played_invite), true) ->> 'recorded',
  'true',
  'a late answer is still recorded');

-- Deleting the session (a cancelled plan is simply deleted) takes its
-- invitations with it, so the old link answers for nothing.
delete from public.campaign_sessions where id = '7a5a0000-0000-4000-8000-000000000021';

select is(
  public.get_session_rsvp_invite((select token from played_invite)),
  null,
  'the token of a deleted session is unknown');

select is(
  public.record_session_rsvp((select token from played_invite), true),
  null,
  'and records nothing');

select is(
  (select count(*)::int from public.session_availability
    where session_id = '7a5a0000-0000-4000-8000-000000000021'),
  0,
  'and no answer is left behind for it');

select is(
  public.record_session_rsvp('7a5a0000-0000-4000-8000-0000000000ff', true),
  null,
  'an unknown token records nothing');

select * from finish();
rollback;
