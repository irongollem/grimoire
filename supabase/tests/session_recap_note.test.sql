begin;

create extension if not exists pgtap with schema extensions;
select plan(13);

-- campaign_sessions.recap_note_id (#1437): the session's own note, apart from the notes merely written during it.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values
  ('98800000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'recap-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('98800000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'recap-other@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name) values
  ('98800000-0000-4000-8000-000000000010', '98800000-0000-4000-8000-000000000001', 'Recap'),
  ('98800000-0000-4000-8000-000000000011', '98800000-0000-4000-8000-000000000003', 'Elsewhere');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('98800000-0000-4000-8000-000000000010', '98800000-0000-4000-8000-000000000001', 'dm', 'DM'),
  ('98800000-0000-4000-8000-000000000011', '98800000-0000-4000-8000-000000000003', 'dm', 'Other DM')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.campaign_sessions (id, campaign_id, user_id, number) values
  ('98800000-0000-4000-8000-000000000020', '98800000-0000-4000-8000-000000000010', '98800000-0000-4000-8000-000000000001', 1),
  ('98800000-0000-4000-8000-000000000021', '98800000-0000-4000-8000-000000000010', '98800000-0000-4000-8000-000000000001', 2);
insert into public.notes (id, user_id, campaign_id, title, session_id, created_at) values
  ('98800000-0000-4000-8000-000000000031', '98800000-0000-4000-8000-000000000001', '98800000-0000-4000-8000-000000000010', 'Later', '98800000-0000-4000-8000-000000000020', now()),
  ('98800000-0000-4000-8000-000000000030', '98800000-0000-4000-8000-000000000001', '98800000-0000-4000-8000-000000000010', 'First', '98800000-0000-4000-8000-000000000020', now() - interval '1 day'),
  ('98800000-0000-4000-8000-000000000032', '98800000-0000-4000-8000-000000000003', '98800000-0000-4000-8000-000000000011', 'Theirs', null, now());

-- An even earlier note that has since left the campaign: it must not leave the session without a recap.
insert into public.notes (id, user_id, campaign_id, title, session_id, created_at) values
  ('98800000-0000-4000-8000-000000000034', '98800000-0000-4000-8000-000000000001', null, 'Gone', '98800000-0000-4000-8000-000000000020', now() - interval '2 days');

-- The migration's fill, run again over this fixture: the earliest written of a session's notes.
update public.campaign_sessions s
   set recap_note_id = n.id
  from (select distinct on (n.session_id) n.session_id, n.id
          from public.notes n
          join public.campaign_sessions c on c.id = n.session_id and c.campaign_id = n.campaign_id
         order by n.session_id, n.created_at, n.id) n
 where s.id = n.session_id
   and s.campaign_id = '98800000-0000-4000-8000-000000000010';
select is((select recap_note_id from public.campaign_sessions where id = '98800000-0000-4000-8000-000000000020'),
  '98800000-0000-4000-8000-000000000030'::uuid, 'the fill takes the earliest note');

select lives_ok(
  $$ update public.notes set session_id = '98800000-0000-4000-8000-000000000021' where id = '98800000-0000-4000-8000-000000000031' $$,
  'any number of notes may be written during a session');

set local role authenticated;
set local request.jwt.claims = '{"sub":"98800000-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok(
  $$ update public.campaign_sessions set recap_note_id = '98800000-0000-4000-8000-000000000032'
      where id = '98800000-0000-4000-8000-000000000021' $$,
  '23514', null, 'another campaign''s note cannot be a recap');
select lives_ok(
  $$ update public.campaign_sessions set recap_note_id = '98800000-0000-4000-8000-000000000031'
      where id = '98800000-0000-4000-8000-000000000021' $$,
  'the campaign''s own note can');
select throws_ok(
  $$ update public.campaign_sessions set recap_note_id = '98800000-0000-4000-8000-000000000031'
      where id = '98800000-0000-4000-8000-000000000020' $$,
  '23505', null, 'a note is at most one session''s recap');
update public.notes set title = 'Renamed' where id = '98800000-0000-4000-8000-000000000031';
select isnt((select recap_note_id from public.campaign_sessions where id = '98800000-0000-4000-8000-000000000021'),
  null, 'editing the recap keeps the pointer');
update public.notes set session_id = null where id = '98800000-0000-4000-8000-000000000031';
select is((select recap_note_id from public.campaign_sessions where id = '98800000-0000-4000-8000-000000000021'),
  null, 'a note taken off its session stops being its recap');
delete from public.notes where id = '98800000-0000-4000-8000-000000000030';
select is((select recap_note_id from public.campaign_sessions where id = '98800000-0000-4000-8000-000000000020'),
  null, 'a deleted recap leaves no pointer');

-- A former co-DM still owns what they wrote and may take it out of the campaign (notes' update policy), but may no
-- longer update its sessions. The pointer must not be left behind.
reset role;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('98800000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'recap-exdm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('98800000-0000-4000-8000-000000000010', '98800000-0000-4000-8000-000000000002', 'player', 'Former co-DM')
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.notes (id, user_id, campaign_id, title, session_id) values
  ('98800000-0000-4000-8000-000000000033', '98800000-0000-4000-8000-000000000002', '98800000-0000-4000-8000-000000000010', 'Theirs, then', '98800000-0000-4000-8000-000000000020');
update public.campaign_sessions set recap_note_id = '98800000-0000-4000-8000-000000000033' where id = '98800000-0000-4000-8000-000000000020';
set local role authenticated;
set local request.jwt.claims = '{"sub":"98800000-0000-4000-8000-000000000002","role":"authenticated"}';
select lives_ok(
  $$ update public.notes set campaign_id = null, session_id = null where id = '98800000-0000-4000-8000-000000000033' $$,
  'a former co-DM can take their own note out of the campaign');
reset role;
select is((select recap_note_id from public.campaign_sessions where id = '98800000-0000-4000-8000-000000000020'),
  null, 'and it stops being the recap even though they may not update the session');

-- Leaving the campaign ends being the recap, though the note still says it was written that evening.
set local request.jwt.claims = '{"sub":"98800000-0000-4000-8000-000000000001","role":"authenticated"}';
update public.campaign_sessions set recap_note_id = '98800000-0000-4000-8000-000000000031' where id = '98800000-0000-4000-8000-000000000021';
update public.notes set session_id = '98800000-0000-4000-8000-000000000021' where id = '98800000-0000-4000-8000-000000000031';
update public.notes set campaign_id = null where id = '98800000-0000-4000-8000-000000000031';
select is((select recap_note_id from public.campaign_sessions where id = '98800000-0000-4000-8000-000000000021'),
  null, 'a recap taken out of the campaign stops being it, its session_id untouched');

-- ── get_player_recap_note_ids ───────────────────────────────────────────────────
insert into public.party_members (id, user_id, campaign_id, name, ruleset) values
  ('98800000-0000-4000-8000-000000000040', '98800000-0000-4000-8000-000000000002', '98800000-0000-4000-8000-000000000010', 'Pia', '2014');
update public.campaign_members set party_member_id = '98800000-0000-4000-8000-000000000040'
 where campaign_id = '98800000-0000-4000-8000-000000000010' and user_id = '98800000-0000-4000-8000-000000000002';
insert into public.notes (id, user_id, campaign_id, title, session_id, audience) values
  ('98800000-0000-4000-8000-000000000035', '98800000-0000-4000-8000-000000000001', '98800000-0000-4000-8000-000000000010', 'Shared recap', '98800000-0000-4000-8000-000000000020', 'party'),
  ('98800000-0000-4000-8000-000000000036', '98800000-0000-4000-8000-000000000001', '98800000-0000-4000-8000-000000000010', 'Shared handout', '98800000-0000-4000-8000-000000000020', 'party'),
  ('98800000-0000-4000-8000-000000000037', '98800000-0000-4000-8000-000000000001', '98800000-0000-4000-8000-000000000010', 'Unshared recap', '98800000-0000-4000-8000-000000000021', 'nobody');
update public.campaign_sessions set recap_note_id = '98800000-0000-4000-8000-000000000035' where id = '98800000-0000-4000-8000-000000000020';
update public.campaign_sessions set recap_note_id = '98800000-0000-4000-8000-000000000037' where id = '98800000-0000-4000-8000-000000000021';

set local role authenticated;
set local request.jwt.claims = '{"sub":"98800000-0000-4000-8000-000000000002","role":"authenticated"}';
select results_eq(
  $$ select public.get_player_recap_note_ids('98800000-0000-4000-8000-000000000010') $$,
  $$ values ('98800000-0000-4000-8000-000000000035'::uuid) $$,
  'a player learns the recaps they may read, and nothing of other notes or unshared recaps');
set local request.jwt.claims = '{"sub":"98800000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $$ select public.get_player_recap_note_ids('98800000-0000-4000-8000-000000000010') $$,
  '42501', null, 'someone outside the campaign is refused');
reset role;

select * from finish();
rollback;
