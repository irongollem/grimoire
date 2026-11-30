begin;

create extension if not exists pgtap with schema extensions;
select plan(3);

-- #1292 PR 2b: "is this member in this row's audience" is answered by one function, private.in_audience. Body-based,
-- like the structural assertions in admin_authorization_guards.test.sql, for the same reason: an outcome test only
-- covers a reader someone remembered to write (audience_matrix.test.sql covers the answers), and what goes wrong
-- here is a NEW reader that tests the array on its own and drifts from the rule. These fail the moment a function
-- or policy writes `= any (<row>.player_visible_to)`, `= any (<row>.visible_to)`, or `@>` / `<@` on those columns.
--
-- Comments are stripped first, so a comment may still name the old form.
--
-- The allow-list is functions whose `@>` / `<@` is not a question about one reader but a write's own bookkeeping.
-- Each stays until the storage it works on changes (#1292 PR 6):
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
       and (   regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '=\s*any\s*\(\s*[\w.]*visible_to\s*\)'
            or regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '[\w.]*visible_to\y\s*(@>|<@)'
            or regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '(@>|<@)\s*[\w.]*visible_to\y')
  $q$,
  'no function in public or private tests audience membership itself: private.in_audience is the single rule');

select is_empty(
  $q$
    select polrelid::regclass::text || '.' || polname
      from pg_policy
     where (coalesce(pg_get_expr(polqual, polrelid), '') || ' ' || coalesce(pg_get_expr(polwithcheck, polrelid), ''))
              ~* '(=\s*any\s*\(\s*[\w.]*visible_to\s*\)|[\w.]*visible_to\y\s*(@>|<@)|(@>|<@)\s*[\w.]*visible_to\y)'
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

select * from finish();
rollback;
