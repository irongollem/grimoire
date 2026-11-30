begin;

create extension if not exists pgtap with schema extensions;
select plan(22);

-- #1292 PR 6a: discovered_monsters and quest_beats hold their audience as a value (nobody | party | members), not
-- as a NULL-means-everyone array. What this pins, each a bug it fails on:
--   * the check constraint: 'members' with no list, or a list under 'party' / 'nobody', is refused (it would read as
--     both "named" and "nobody", and the two readers would disagree);
--   * a column default of 'party', so an insert that says nothing is still the party's, as NULL was;
--   * a late joiner reads a party-wide beat and discovery with no write to the row (the point of storing "the
--     party" as itself), while a row naming members, or nobody, stays closed to them;
--   * reveal_quest writes the pair in each of its four cases (whole party, hidden beat to named members, members
--     added to a shown beat, a shown party-wide beat left alone).
-- The one-time data mapping (NULL to party, '{}' to nobody, a list to members) runs once in the migration and cannot be
-- re-run here; it was checked against a table seeded in the old shape inside a rolled-back transaction.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('1292e000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'beats-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'beats-a@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'beats-b@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('1292e000-0000-4000-8000-00000000f004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'beats-late@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.campaigns (id, user_id, name, game_system) values
  ('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-00000000f001', 'Beats and discoveries', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292e000-0000-4000-8000-0000000000a1', '1292e000-0000-4000-8000-00000000f002', '1292e000-0000-4000-8000-00000000f002', '1292e000-0000-4000-8000-0000000000c1', 'Tansy', '2014'),
  ('1292e000-0000-4000-8000-0000000000a2', '1292e000-0000-4000-8000-00000000f003', '1292e000-0000-4000-8000-00000000f003', '1292e000-0000-4000-8000-0000000000c1', 'Bram', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-00000000f001', 'dm', 'DM', null),
  ('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-00000000f002', 'player', 'A', '1292e000-0000-4000-8000-0000000000a1'),
  ('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-00000000f003', 'player', 'B', '1292e000-0000-4000-8000-0000000000a2')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Beats: the default (says nothing), the party, a list, nobody.
insert into public.quests (id, user_id, campaign_id, title, status) values
  ('1292e000-0000-4000-8000-000000000100', '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-0000000000c1', 'quest-q', 'active');
insert into public.quest_beats (id, quest_id, campaign_id, title, visibility) values
  ('1292e000-0000-4000-8000-000000000101', '1292e000-0000-4000-8000-000000000100', '1292e000-0000-4000-8000-0000000000c1', 'beat-default', 'revealed');
insert into public.quest_beats (id, quest_id, campaign_id, title, visibility, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000102', '1292e000-0000-4000-8000-000000000100', '1292e000-0000-4000-8000-0000000000c1', 'beat-party', 'revealed', 'party', '{}'),
  ('1292e000-0000-4000-8000-000000000103', '1292e000-0000-4000-8000-000000000100', '1292e000-0000-4000-8000-0000000000c1', 'beat-A', 'revealed', 'members', array['1292e000-0000-4000-8000-0000000000a1']::uuid[]),
  ('1292e000-0000-4000-8000-000000000104', '1292e000-0000-4000-8000-000000000100', '1292e000-0000-4000-8000-0000000000c1', 'beat-nobody', 'revealed', 'nobody', '{}');
-- Discoveries: the same four.
insert into public.monsters (id, user_id, name) values
  ('1292e000-0000-4000-8000-000000000110', '1292e000-0000-4000-8000-00000000f001', 'monster-default'),
  ('1292e000-0000-4000-8000-000000000111', '1292e000-0000-4000-8000-00000000f001', 'monster-party'),
  ('1292e000-0000-4000-8000-000000000112', '1292e000-0000-4000-8000-00000000f001', 'monster-A'),
  ('1292e000-0000-4000-8000-000000000113', '1292e000-0000-4000-8000-00000000f001', 'monster-nobody');
insert into public.discovered_monsters (id, campaign_id, monster_id) values
  ('1292e000-0000-4000-8000-000000000120', '1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000110');
insert into public.discovered_monsters (id, campaign_id, monster_id, audience, audience_members) values
  ('1292e000-0000-4000-8000-000000000121', '1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000111', 'party', '{}'),
  ('1292e000-0000-4000-8000-000000000122', '1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000112', 'members', array['1292e000-0000-4000-8000-0000000000a1']::uuid[]),
  ('1292e000-0000-4000-8000-000000000123', '1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000113', 'nobody', '{}');

-- The default is the party: an insert that names no audience reads as NULL did.
select is((select audience::text from public.quest_beats where id = '1292e000-0000-4000-8000-000000000101'), 'party',
  'a beat inserted with no audience is the party''s (fails if the column default is not party)');
select is((select audience::text from public.discovered_monsters where id = '1292e000-0000-4000-8000-000000000120'), 'party',
  'a discovery inserted with no audience is the party''s (fails if the column default is not party)');

-- The check: one value for one list.
create function pg_temp.raises(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
select is(pg_temp.raises($$ update public.quest_beats set audience = 'members', audience_members = '{}' where id = '1292e000-0000-4000-8000-000000000101' $$),
  '23514', 'a beat of members with no members is refused (fails without the check constraint)');
select is(pg_temp.raises($$ update public.quest_beats set audience = 'party', audience_members = array['1292e000-0000-4000-8000-0000000000a1']::uuid[] where id = '1292e000-0000-4000-8000-000000000101' $$),
  '23514', 'a party-wide beat that also names members is refused');
select is(pg_temp.raises($$ update public.quest_beats set audience = 'nobody', audience_members = array['1292e000-0000-4000-8000-0000000000a1']::uuid[] where id = '1292e000-0000-4000-8000-000000000101' $$),
  '23514', 'a beat for nobody that names members is refused');
select is(pg_temp.raises($$ update public.discovered_monsters set audience = 'members', audience_members = '{}' where id = '1292e000-0000-4000-8000-000000000120' $$),
  '23514', 'a discovery of members with no members is refused (fails without the check constraint)');
select is(pg_temp.raises($$ update public.discovered_monsters set audience = 'party', audience_members = array['1292e000-0000-4000-8000-0000000000a1']::uuid[] where id = '1292e000-0000-4000-8000-000000000120' $$),
  '23514', 'a party-wide discovery that also names members is refused');
select is(pg_temp.raises($$ update public.discovered_monsters set audience = 'nobody', audience_members = array['1292e000-0000-4000-8000-0000000000a1']::uuid[] where id = '1292e000-0000-4000-8000-000000000120' $$),
  '23514', 'a discovery for nobody that names members is refused');
select is(pg_temp.raises($$ update public.quest_beats set audience = 'members', audience_members = array['1292e000-0000-4000-8000-0000000000a1']::uuid[] where id = '1292e000-0000-4000-8000-000000000101' $$),
  'ok', 'positive control: members with a list is accepted');
update public.quest_beats set audience = 'party', audience_members = '{}' where id = '1292e000-0000-4000-8000-000000000101';

-- A late joiner: a character and a seat that appear after every row above was written. No row is touched.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('1292e000-0000-4000-8000-0000000000a3', '1292e000-0000-4000-8000-00000000f004', '1292e000-0000-4000-8000-00000000f004', '1292e000-0000-4000-8000-0000000000c1', 'Lark', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-00000000f004', 'player', 'L', '1292e000-0000-4000-8000-0000000000a3')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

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

set local role authenticated;
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f004');
select is(pg_temp.seen($q$select id from public.get_player_visible_quest_beats('1292e000-0000-4000-8000-0000000000c1', null)$q$), '1292e000-0000-4000-8000-000000000101,1292e000-0000-4000-8000-000000000102', 'late joiner: reads the party-wide beats (default and party), not the beat for Tansy or for nobody (fails if the party is stored as a list of the characters then in it)');
select is(pg_temp.seen($q$select id from public.get_player_discoveries('1292e000-0000-4000-8000-0000000000c1')$q$), '1292e000-0000-4000-8000-000000000120,1292e000-0000-4000-8000-000000000121', 'late joiner: reads the party-wide discoveries, not Tansy''s or nobody''s (get_player_discoveries)');
select is(pg_temp.seen($q$select id from public.get_player_visible_monsters('1292e000-0000-4000-8000-0000000000c1')$q$), '1292e000-0000-4000-8000-000000000110,1292e000-0000-4000-8000-000000000111', 'late joiner: the Bestiary lists the party-wide discoveries'' monsters (get_player_visible_monsters)');
select is(pg_temp.seen($q$select id from public.discovered_monsters where campaign_id = '1292e000-0000-4000-8000-0000000000c1'$q$), '1292e000-0000-4000-8000-000000000120,1292e000-0000-4000-8000-000000000121', 'late joiner: the discovered_monsters policy admits the party-wide rows');
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f003');
select is(pg_temp.seen($q$select id from public.get_player_visible_quest_beats('1292e000-0000-4000-8000-0000000000c1', null)$q$), '1292e000-0000-4000-8000-000000000101,1292e000-0000-4000-8000-000000000102', 'Bram (not named on beat-A): reads the party-wide beats only');
select is(pg_temp.seen($q$select id from public.discovered_monsters where campaign_id = '1292e000-0000-4000-8000-0000000000c1'$q$), '1292e000-0000-4000-8000-000000000120,1292e000-0000-4000-8000-000000000121', 'Bram: not named on monster-A, nobody''s stays closed');
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f002');
select is(pg_temp.seen($q$select id from public.get_player_visible_quest_beats('1292e000-0000-4000-8000-0000000000c1', null)$q$), '1292e000-0000-4000-8000-000000000101,1292e000-0000-4000-8000-000000000102,1292e000-0000-4000-8000-000000000103', 'Tansy: the party-wide beats and the one naming her, never nobody''s');
select pg_temp.as_user('1292e000-0000-4000-8000-00000000f001');
select is(pg_temp.seen($q$select id from public.discovered_monsters where campaign_id = '1292e000-0000-4000-8000-0000000000c1'$q$), '1292e000-0000-4000-8000-000000000120,1292e000-0000-4000-8000-000000000121,1292e000-0000-4000-8000-000000000122,1292e000-0000-4000-8000-000000000123', 'the DM: every discovery, whatever its audience');
reset role;

-- reveal_quest writes the pair. Each quest has one entry beat.
create function pg_temp.entry(p_n text, p_visibility text, p_audience public.audience, p_members uuid[]) returns uuid language plpgsql as $$
declare v_q uuid := ('1292e000-0000-4000-8000-000000000' || p_n || '0')::uuid; v_b uuid := ('1292e000-0000-4000-8000-000000000' || p_n || '1')::uuid;
begin
  insert into public.quests (id, user_id, campaign_id, title) values (v_q, '1292e000-0000-4000-8000-00000000f001', '1292e000-0000-4000-8000-0000000000c1', 'entry-' || p_n);
  insert into public.quest_beats (id, quest_id, campaign_id, title, visibility, audience, audience_members)
    values (v_b, v_q, '1292e000-0000-4000-8000-0000000000c1', 'entry-' || p_n, p_visibility, p_audience, p_members);
  update public.quests set entry_beat_id = v_b where id = v_q;
  return v_q;
end $$;
create function pg_temp.pair(p_n text) returns text language sql as $$
  select audience::text || ':' || cardinality(audience_members) from public.quest_beats where id = ('1292e000-0000-4000-8000-000000000' || p_n || '1')::uuid
$$;
select pg_temp.entry('20', 'hidden', 'party', '{}');
select private.reveal_quest('1292e000-0000-4000-8000-0000000000c1', ('1292e000-0000-4000-8000-0000000002' || '00')::uuid, array['1292e000-0000-4000-8000-0000000000a1']::uuid[]);
select is(pg_temp.pair('20'), 'members:1', 'reveal_quest to Tansy rumors a hidden entry beat for her only (a hidden beat that was the party''s takes exactly the named members)');
select private.reveal_quest('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000200', array['1292e000-0000-4000-8000-0000000000a2']::uuid[]);
select is(pg_temp.pair('20'), 'members:2', 'a later reveal to Bram adds him without dropping Tansy');
select private.reveal_quest('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000200', null);
select is(pg_temp.pair('20'), 'party:0', 'a reveal to no one in particular widens the beat to the party and clears the list');
select private.reveal_quest('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000200', array['1292e000-0000-4000-8000-0000000000a1']::uuid[]);
select is(pg_temp.pair('20'), 'party:0', 'a reveal to Tansy leaves a beat the party already sees the party''s');
select pg_temp.entry('21', 'rumored', 'nobody', '{}');
select private.reveal_quest('1292e000-0000-4000-8000-0000000000c1', '1292e000-0000-4000-8000-000000000210', '{}');
select is(pg_temp.pair('21'), 'nobody:0', 'revealing a shown beat to an empty list leaves it for nobody (fails if the empty union is written as members)');

select * from finish();
rollback;
