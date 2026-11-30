begin;

create extension if not exists pgtap with schema extensions;
select plan(27);

-- #1292 PR 6d part A: canon_entries and canon_lore_passages hold one audience value, and the party latch is gone.
-- The matrix (audience_matrix.test.sql) pins who reads which canon row; this file pins what 6d changed: the data
-- mapping, the old storage and machinery gone, "the party" stored as itself (a late joiner and a fallen character's
-- player read canon shared with the party with no write), the player's passage guard, the reveal log, the one thing a
-- join still does (a truth told to all is inherited by a newcomer), and a trashed entry coming back as it was shown.

-- ── The data mapping ────────────────────────────────────────────────────────────────────────────────────────────
-- The migration (20261130045125) ran against columns that no longer exist, so this runs its exact CASE over a table of
-- the old shape: latched -> party; an unlatched non-empty list -> members with the list (even when the list names
-- everyone); empty -> nobody.
create temp table old_shape (id int, shared_with_party boolean, player_visible_to uuid[], audience public.audience not null default 'nobody', audience_members uuid[] not null default '{}');
insert into old_shape (id, shared_with_party, player_visible_to) values
  (1, true,  array['1292e000-0000-4000-8000-0000000000a1', '1292e000-0000-4000-8000-0000000000a2']::uuid[]),
  (2, false, array['1292e000-0000-4000-8000-0000000000a1']::uuid[]),
  (3, false, array['1292e000-0000-4000-8000-0000000000a1', '1292e000-0000-4000-8000-0000000000a2', '1292e000-0000-4000-8000-0000000000a3']::uuid[]),
  (4, false, '{}'::uuid[]);
update old_shape
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
select is(
  (select array_agg(audience::text || ':' || cardinality(audience_members) order by id) from old_shape),
  array['party:0', 'members:1', 'members:3', 'nobody:0'],
  'mapping: latched -> party, a list -> members, a list naming everyone but not latched stays members (never guessed into the party), empty -> nobody');

-- ── The old storage and the latch machinery are gone ────────────────────────────────────────────────────────────
select is_empty(
  $q$ select table_name || '.' || column_name from information_schema.columns
       where table_schema = 'public' and column_name in ('player_visible_to', 'shared_with_party') $q$,
  'no table in public has player_visible_to or shared_with_party any more');
select is_empty(
  $q$ select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private')
         and p.proname in ('reconcile_party_shares', 'party_shares_follow_members', 'stamp_shared_with_party', 'open_book_whole_party') $q$,
  'the latch functions are deleted, not left callable');
select is_empty(
  $q$ select tgrelid::regclass::text || '.' || tgname from pg_trigger
       where not tgisinternal and (tgname like 'zzz\_shared\_with\_party\_%' or tgname like '%\_shares\_%') $q$,
  'no stamp trigger and no party-follows-members trigger remains anywhere');
select throws_ok(
  $$ insert into public.canon_entries (user_id, campaign_id, part, title, audience, audience_members) values (gen_random_uuid(), gen_random_uuid(), 'lore', 'x', 'members', '{}') $$,
  '23514', null, 'canon_entries: a members audience with no members is refused by the check');
select throws_ok(
  $$ insert into public.canon_entries (user_id, campaign_id, part, title, audience, audience_members) values (gen_random_uuid(), gen_random_uuid(), 'lore', 'x', 'party', array[gen_random_uuid()]) $$,
  '23514', null, 'canon_entries: the party with a member list is refused (the list would be read by nobody)');
select throws_ok(
  $$ insert into public.canon_lore_passages (user_id, campaign_id, entry_id, audience, audience_members) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'members', '{}') $$,
  '23514', null, 'canon_lore_passages: a members audience with no members is refused by the check, before the foreign keys can');

-- ── A campaign: DM, Ada, Fen (falls first), Lark (joins later); and another campaign ────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292e000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-ada@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-fen@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'w6d-lark@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f001', 'Six D', 'dnd5e-2014'),
  ('1292e000-0000-4000-8000-000000000002', '1292e000-0000-4000-8000-00000000f001', 'Elsewhere', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292e000-0000-4000-8000-0000000000b2', '1292e000-0000-4000-8000-00000000f002', '1292e000-0000-4000-8000-00000000f002', '1292e000-0000-4000-8000-000000000001', 'Ada', '2014'),
  ('1292e000-0000-4000-8000-0000000000b3', '1292e000-0000-4000-8000-00000000f003', '1292e000-0000-4000-8000-00000000f003', '1292e000-0000-4000-8000-000000000001', 'Fen', '2014'),
  ('1292e000-0000-4000-8000-0000000000b9', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000002', 'Stranger', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f002', 'player', 'Ada', '1292e000-0000-4000-8000-0000000000b2'),
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f003', 'player', 'Fen', '1292e000-0000-4000-8000-0000000000b3'),
  ('1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f004', 'player', 'Lark', null)
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Fen falls, then the DM shares canon with the party, so these rows are newer than the fall.
insert into public.character_memorials (party_member_id, campaign_id, owner_user_id, kind, character_name, campaign_name)
values ('1292e000-0000-4000-8000-0000000000b3', '1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-00000000f003', 'fallen', 'Fen', 'Six D');

insert into public.canon_entries (id, user_id, campaign_id, part, lore_kind, title, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000201', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'lore', 'history', 'L-party', 'party', '{}'),
  ('1292e000-0000-4000-8000-000000000202', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'lore', 'history', 'L-Ada', 'members', array['1292e000-0000-4000-8000-0000000000b2']::uuid[]);
insert into public.canon_entries (id, user_id, campaign_id, part, title, revealed_at, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000203', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'secret', 'S-party', now(), 'party', '{}');
insert into public.canon_entries (id, user_id, campaign_id, part, knowledge, title, revealed_at) values
  ('1292e000-0000-4000-8000-000000000204', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'truth', 'all', 'T-all', now());
insert into public.canon_lore_passages (id, user_id, campaign_id, entry_id, body, sort_order, author_id, told_at, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000211', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-000000000201', 'p-first', 0, '1292e000-0000-4000-8000-00000000f001', now(), 'nobody', '{}'),
  ('1292e000-0000-4000-8000-000000000212', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-000000000201', 'p-party', 1, '1292e000-0000-4000-8000-00000000f001', now(), 'party', '{}'),
  ('1292e000-0000-4000-8000-000000000213', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', '1292e000-0000-4000-8000-000000000201', 'p-Ada', 2, '1292e000-0000-4000-8000-00000000f001', now(), 'members', array['1292e000-0000-4000-8000-0000000000b2']::uuid[]);

-- Bug caught: a passage told to the party logging no one (the log read the old list), so it never lit anywhere.
select is(
  (select array_agg(pm.name order by pm.name) from public.reveals r join public.party_members pm on pm.id = r.party_member_id
    where r.canon_passage_id = '1292e000-0000-4000-8000-000000000212'),
  array['Ada', 'Fen'],
  'a passage told to the party is logged for the characters at the table');
select is(
  (select array_agg(pm.name order by pm.name) from public.reveals r join public.party_members pm on pm.id = r.party_member_id
    where r.canon_passage_id = '1292e000-0000-4000-8000-000000000213'),
  array['Ada'],
  'a passage told to Ada alone is logged for Ada alone');

-- Lark's character joins after all of it.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292e000-0000-4000-8000-0000000000b4', '1292e000-0000-4000-8000-00000000f004', '1292e000-0000-4000-8000-00000000f004', '1292e000-0000-4000-8000-000000000001', 'Lark', '2014');
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.campaign_members set party_member_id = '1292e000-0000-4000-8000-0000000000b4'
 where campaign_id = '1292e000-0000-4000-8000-000000000001' and user_id = '1292e000-0000-4000-8000-00000000f004';
select set_config('grimoire.pm_campaign_transition', 'off', true);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_user), true);
$$;
create function pg_temp.seen(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select coalesce(string_agg(t.x::text, '','' order by t.x::text), '''') from (%s) t(x)', p_sql) into v;
  return v;
exception when others then
  return 'ERR ' || sqlstate;
end $$;

-- Bug caught: "the party" stored as the characters at the time, so a joiner reads none of what the party was told.
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select title from public.get_player_canon('1292e000-0000-4000-8000-000000000001')$q$), 'L-party,S-party,T-all',
  'a late joiner reads the lore, the secret and the truth the party was told, with no write, and not what was told to Ada alone');
select is(pg_temp.seen($q$select body from public.get_player_lore_passages('1292e000-0000-4000-8000-000000000001')$q$), 'p-first,p-party',
  'a late joiner reads the first passage and the passage told to the party, and not the one told to Ada');
-- Bug caught: the party meaning only whoever is active now, so a fallen character's player is shut out (decision 2).
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f003');
select is(pg_temp.seen($q$select title from public.get_player_canon('1292e000-0000-4000-8000-000000000001')$q$), 'L-party,S-party,T-all',
  'a fallen character''s player keeps reading what the party was told');
select is(pg_temp.seen($q$select body from public.get_player_lore_passages('1292e000-0000-4000-8000-000000000001')$q$), 'p-first,p-party',
  'a fallen character''s player keeps reading the party''s passage');
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select title from public.get_player_canon('1292e000-0000-4000-8000-000000000001')$q$), 'L-Ada,L-party,S-party,T-all',
  'positive control: Ada reads what was told to her too');
select is(pg_temp.seen($q$select body from public.get_player_lore_passages('1292e000-0000-4000-8000-000000000001')$q$), 'p-Ada,p-first,p-party',
  'positive control: Ada reads her passage');
-- Bug caught: the DM's own answer to the unread question listing a passage the audience never named them in.
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select kind || ':' || title from public.get_my_unread('1292e000-0000-4000-8000-000000000001')$q$), '',
  'a late joiner is told nothing of what the party already had');

-- The join logged what the newcomer inherits, approximately: a truth told to all.
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f001');
-- Bug caught: a truth told to all touching no row at join, so the newcomer has no history for it and it reads as news
-- the moment anything logs it (the join trigger deleted with the latch took this with it).
select is((select approximate from public.reveals where canon_entry_id = '1292e000-0000-4000-8000-000000000204' and party_member_id = '1292e000-0000-4000-8000-0000000000b4'),
  true, 'a character who joins inherits a truth told to all, logged approximate');

-- A character moved in from another campaign inherits it the same way.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292e000-0000-4000-8000-0000000000b5', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000002', 'Mover', '2014');
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.party_members set campaign_id = '1292e000-0000-4000-8000-000000000001' where id = '1292e000-0000-4000-8000-0000000000b5';
select set_config('grimoire.pm_campaign_transition', 'off', true);
-- Bug caught: only an insert inheriting, so a character attached from elsewhere reads the truth as news on its next edit.
select is((select approximate from public.reveals where canon_entry_id = '1292e000-0000-4000-8000-000000000204' and party_member_id = '1292e000-0000-4000-8000-0000000000b5'),
  true, 'a character attached to the campaign inherits a truth told to all, logged approximate');

-- Bug caught: a join re-logging the truth for the whole party (truths x members calls) instead of the joiner only.
delete from public.reveals where canon_entry_id = '1292e000-0000-4000-8000-000000000204' and party_member_id = '1292e000-0000-4000-8000-0000000000b4';
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292e000-0000-4000-8000-0000000000b6', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-000000000001', 'Third', '2014');
select is((select count(*) from public.reveals where canon_entry_id = '1292e000-0000-4000-8000-000000000204' and party_member_id = '1292e000-0000-4000-8000-0000000000b4'),
  0::bigint, 'a later join logs the truth for the joiner only, not again for the members already seated');

-- Widening a passage later logs the newcomer as a normal, new reveal.
update public.canon_lore_passages set audience = 'party', audience_members = '{}' where id = '1292e000-0000-4000-8000-000000000213';
-- Bug caught: the reveal trigger still watching the old column, so sharing a passage on later lit nobody.
select is((select not approximate from public.reveals where canon_passage_id = '1292e000-0000-4000-8000-000000000213' and party_member_id = '1292e000-0000-4000-8000-0000000000b4'),
  true, 'sharing a passage with the party later logs the newcomer, as news');

-- ── A player's passage on their own backstory ───────────────────────────────────────────────────────────────────
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f002');
select lives_ok($$
  insert into public.canon_lore_passages (user_id, campaign_id, entry_id, title, author_id, audience, audience_members)
  select '1292e000-0000-4000-8000-00000000f002', '1292e000-0000-4000-8000-000000000001',
         public.open_backstory('1292e000-0000-4000-8000-0000000000b2'), 'After the Mere',
         '1292e000-0000-4000-8000-00000000f002', 'party', '{}'
$$, 'a player tells their own passage to the party');
-- Bug caught: the guard checking the old list, so a player could name a character of another campaign.
select throws_ok($$
  update public.canon_lore_passages set audience = 'members',
         audience_members = array['1292e000-0000-4000-8000-0000000000b9']::uuid[]
   where title = 'After the Mere'
$$, '42501', null, 'a player cannot tell their passage to a character of another campaign');
select lives_ok($$
  update public.canon_lore_passages set audience = 'members',
         audience_members = array['1292e000-0000-4000-8000-0000000000b3']::uuid[]
   where title = 'After the Mere'
$$, 'positive control: a player may tell it to one named character of their own campaign');

-- ── A trashed entry comes back as it was shown ──────────────────────────────────────────────────────────────────
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f001');
select public.trash_canon_entry('1292e000-0000-4000-8000-000000000201');
select is((select count(*)::int from public.canon_entries where id = '1292e000-0000-4000-8000-000000000201'), 0, 'positive control: the entry is in the trash');
select public.restore_canon_entry((select t.id from public.canon_trash t where t.entry_id = '1292e000-0000-4000-8000-000000000201'));
-- Bug caught: a snapshot or restore that names the old columns, bringing a shared entry back shown to nobody.
select is(
  (select audience::text || ':' || cardinality(audience_members) from public.canon_entries where id = '1292e000-0000-4000-8000-000000000201'),
  'party:0', 'a restored entry is still shared with the party');
select is(
  (select array_agg(audience::text || ':' || cardinality(audience_members) order by sort_order) from public.canon_lore_passages where entry_id = '1292e000-0000-4000-8000-000000000201'),
  array['nobody:0', 'party:0', 'party:0'], 'and so are its passages, each as it was');

-- ── Nothing a player reads names another character ──────────────────────────────────────────────────────────────
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f002');
select is_empty(
  $q$ select 1 from pg_proc p, unnest(p.proargnames) n
       where p.proname in ('get_player_canon', 'get_player_lore_passages', 'get_my_unread') and n in ('audience', 'audience_members', 'player_visible_to') $q$,
  'no player read returns the audience columns: a player is told whether a row is theirs, never who else has it');

select * from finish();
rollback;
