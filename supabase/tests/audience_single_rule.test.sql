begin;

create extension if not exists pgtap with schema extensions;
select plan(20);

-- #1292 PR 2b: "is this member in this row's audience" is answered by one function, private.in_audience. Body-based,
-- like the structural assertions in admin_authorization_guards.test.sql, for the same reason: an outcome test only
-- covers a reader someone remembered to write (audience_matrix.test.sql covers the answers), and what goes wrong
-- here is a NEW reader that tests the array on its own and drifts from the rule. These fail the moment a function
-- or policy writes `= any (<row>.player_visible_to)`, `= any (<row>.audience_members)`, or `@>` / `<@` on those columns
-- (`visible_to` on discoveries and beats became `audience` + `audience_members` in PR 6a, and is matched too so a stale
-- reader stays caught).
--
-- Comments are stripped first, so a comment may still name the old form.
--
-- The allow-list is functions whose `@>` / `<@` is not a question about one reader but a write's own bookkeeping.
-- Each stays until the storage it works on changes (#1292 PR 6; 6b moved the eight world tables and their writers
-- onto private.audience_covers / audience_after_adding / audience_members_after_adding, which are built on in_audience):
--   private.in_audience              the rule itself (it tests its own `p_members` argument)
--   private.apply_handout_reveals    `audience @> p_members`: "already told to all of these?", before appending them
--   private.reconcile_party_shares   widens a latched audience to a newcomer; deleted with the latch (PR 6)
--   private.stamp_shared_with_party  derives the latch from the array (`party <@ audience`); deleted with it (PR 6)
--   private.open_book_whole_party    "is the whole party in this audience?", a question about a set, not a reader
--   public.share_handout             `audience @> new and audience <@ new`: "is it already exactly this?", before rewriting

select is_empty(
  $q$
    select n.nspname || '.' || p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')
       and p.prokind = 'f'
       and (n.nspname, p.proname) not in (
         ('private', 'in_audience'),
         ('private', 'apply_handout_reveals'),
         ('private', 'reconcile_party_shares'),
         ('private', 'stamp_shared_with_party'),
         ('private', 'open_book_whole_party'),
         ('public',  'share_handout')
       )
       and (   regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '=\s*any\s*\(\s*[\w.]*(visible_to|audience_members)\s*\)'
            or regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '[\w.]*(visible_to|audience_members)\y\s*(@>|<@)'
            or regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '(@>|<@)\s*[\w.]*(visible_to|audience_members)\y')
  $q$,
  'no function in public or private tests audience membership itself: private.in_audience is the single rule');

select is_empty(
  $q$
    select polrelid::regclass::text || '.' || polname
      from pg_policy
     where (coalesce(pg_get_expr(polqual, polrelid), '') || ' ' || coalesce(pg_get_expr(polwithcheck, polrelid), ''))
              ~* '(=\s*any\s*\(\s*[\w.]*visible_to\s*\)|[\w.]*(visible_to|audience_members)\y\s*(@>|<@)|(@>|<@)\s*[\w.]*(visible_to|audience_members)\y)'
  $q$,
  'no RLS policy tests audience membership itself');

-- The allow-list must not rot into a blanket exemption: each name on it still has to exist and still has to be the
-- kind of function it was excused for (a test of the array that the rule cannot express).
select is(
  (select count(*)::int
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (
            ('private', 'apply_handout_reveals'), ('private', 'reconcile_party_shares'),
            ('private', 'stamp_shared_with_party'), ('private', 'open_book_whole_party'), ('public', 'share_handout'))
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '(@>|<@)'),
  5,
  'each allow-listed function still uses a subset test on its audience, so none is excused for nothing');

-- The rule is total (CLAUDE.md, "An authorization predicate must be total"): it answers true or false, never NULL,
-- whatever is absent. A NULL here would read as "no" where it is used affirmatively and as "yes" under a `not`.
select is(private.in_audience(null::boolean, null, null), false, 'in_audience: nothing known is false, not NULL');
select is(private.in_audience(false, null, '1292b000-0000-4000-8000-000000000001'), false, 'in_audience: no audience array admits nobody');
select is(private.in_audience(false, array['1292b000-0000-4000-8000-000000000001'::uuid], null), false, 'in_audience: a reader with no character is in no listed audience');
select is(private.in_audience(null::boolean, array['1292b000-0000-4000-8000-000000000001'::uuid], '1292b000-0000-4000-8000-000000000001'), true, 'in_audience: a listed member is in, even when the everyone flag is unknown');
select is(private.in_audience(true, null, null), false, 'in_audience: an audience of everyone still needs a character to read as (#1292 2c decision 6: a member with no character reads nothing that needs one)');

-- The audience-value overload (#1292 6a) is total the same way. Each is a bug a plain `p_member = any (p_members)` has:
-- NULL members or a NULL member answer NULL, and `not NULL` is NULL.
select is(private.in_audience('party'::public.audience, null, null), false, 'in_audience (value): the party still needs a character to read as');
select is(private.in_audience('party'::public.audience, '{}'::uuid[], '1292b000-0000-4000-8000-000000000001'), true, 'in_audience (value): the party admits any character, listed or not');
select is(private.in_audience('nobody'::public.audience, array['1292b000-0000-4000-8000-000000000001'::uuid], '1292b000-0000-4000-8000-000000000001'), false, 'in_audience (value): nobody admits nobody, even a listed member');
select is(private.in_audience('members'::public.audience, null, '1292b000-0000-4000-8000-000000000001'), false, 'in_audience (value): members with no list is false, not NULL');
select is(private.in_audience('members'::public.audience, array['1292b000-0000-4000-8000-000000000001'::uuid], null), false, 'in_audience (value): a listed audience admits no reader without a character');
select is(private.in_audience(null::public.audience, array['1292b000-0000-4000-8000-000000000001'::uuid], '1292b000-0000-4000-8000-000000000001'), false, 'in_audience (value): an unknown audience is false, not NULL');

-- reader_of: who a read is for. One campaign, its DM, a player seated at a character, and a stranger.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292b000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reader-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292b000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reader-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292b000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'reader-stranger@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('1292b000-0000-4000-8000-0000000000c1', '1292b000-0000-4000-8000-00000000f001', 'Reader test', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292b000-0000-4000-8000-0000000000a1', '1292b000-0000-4000-8000-00000000f002', '1292b000-0000-4000-8000-00000000f002', '1292b000-0000-4000-8000-0000000000c1', 'Wren', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292b000-0000-4000-8000-0000000000c1', '1292b000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292b000-0000-4000-8000-0000000000c1', '1292b000-0000-4000-8000-00000000f002', 'player', 'P', '1292b000-0000-4000-8000-0000000000a1')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

select set_config('request.jwt.claims', '{"sub":"1292b000-0000-4000-8000-00000000f001","role":"authenticated"}', true);
select is(private.reader_of('1292b000-0000-4000-8000-0000000000c1', '1292b000-0000-4000-8000-0000000000a1'),
  '1292b000-0000-4000-8000-0000000000a1'::uuid, 'reader_of: a DM naming a member of their campaign reads as that member');
select is(private.reader_of('1292b000-0000-4000-8000-0000000000c1', null),
  null, 'reader_of: a DM with no seat who plays no one reads as nobody, never as "the DM sees everything" (#1292 2c decision 1)');

select set_config('request.jwt.claims', '{"sub":"1292b000-0000-4000-8000-00000000f002","role":"authenticated"}', true);
select throws_ok($$ select private.reader_of('1292b000-0000-4000-8000-0000000000c1', '1292b000-0000-4000-8000-0000000000ff') $$,
  '42501', null, 'reader_of: a player naming a character is refused, not quietly read as their seat (#1292 2c decision 2)');
select is(private.reader_of('1292b000-0000-4000-8000-0000000000c1', null),
  '1292b000-0000-4000-8000-0000000000a1'::uuid, 'reader_of: a player who names no one reads as their own seat');

select set_config('request.jwt.claims', '{"sub":"1292b000-0000-4000-8000-00000000f003","role":"authenticated"}', true);
select is(private.reader_of('1292b000-0000-4000-8000-0000000000c1', null),
  null, 'reader_of: a stranger reads as nobody (each player read refuses a stranger before it asks)');
select throws_ok($$ select private.reader_of('1292b000-0000-4000-8000-0000000000c1', '1292b000-0000-4000-8000-0000000000a1') $$,
  '42501', null, 'reader_of: a stranger naming a character is refused (#1292 2c decision 2)');

select * from finish();
rollback;
