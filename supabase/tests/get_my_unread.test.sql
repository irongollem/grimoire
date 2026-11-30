begin;

create extension if not exists pgtap with schema extensions;
select plan(17);

-- "New for you" is an unread reveal (#1292 PR 4a): a person, place or handout revealed to my character, still shared
-- with me, not inherited, and not read since. Times: every reveal here is in the past; a read is stamped by the
-- server at now(), after them.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('12920000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'unread-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 6) n;
-- 1 DM · 2 Lotte (owns Tansy) · 3 Bram (owns Bram) · 4 Cass (minds Hob, a character she does not own) · 5 a stranger
-- · 6 Wick (sits down at the very end, owning a character that did not exist when anything was shared)

insert into public.campaigns (id, user_id, name, game_system) values
  ('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000001', 'The Kind Country', 'dnd5e-2014');

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('12920000-0000-4000-8000-000000000020', '12920000-0000-4000-8000-000000000002', '12920000-0000-4000-8000-000000000002', '12920000-0000-4000-8000-000000000010', 'Tansy', '2014'),
  ('12920000-0000-4000-8000-000000000021', '12920000-0000-4000-8000-000000000003', '12920000-0000-4000-8000-000000000003', '12920000-0000-4000-8000-000000000010', 'Bram', '2014'),
  ('12920000-0000-4000-8000-000000000022', '12920000-0000-4000-8000-000000000001', null, '12920000-0000-4000-8000-000000000010', 'Hob', '2014');

insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000001', 'dm', 'DM', null),
  ('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000002', 'player', 'Lotte', '12920000-0000-4000-8000-000000000020'),
  ('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000003', 'player', 'Bram', '12920000-0000-4000-8000-000000000021'),
  ('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000004', 'player', 'Cass', '12920000-0000-4000-8000-000000000022')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

-- Shared with Tansy (and Hob) as things are now; the reveal rows carry the moments.
insert into public.npcs (id, user_id, campaign_id, name, audience, audience_members) values
  ('12920000-0000-4000-8000-000000000030', '12920000-0000-4000-8000-000000000001', '12920000-0000-4000-8000-000000000010', 'Mira',
   'members', array['12920000-0000-4000-8000-000000000020', '12920000-0000-4000-8000-000000000022']::uuid[]);
insert into public.locations (id, user_id, campaign_id, name, audience, audience_members) values
  ('12920000-0000-4000-8000-000000000040', '12920000-0000-4000-8000-000000000001', '12920000-0000-4000-8000-000000000010', 'The Ferry Steps',
   'members', array['12920000-0000-4000-8000-000000000020']::uuid[]);
insert into public.scriptorium_documents (id, user_id, campaign_id, title, audience, audience_members) values
  ('12920000-0000-4000-8000-000000000050', '12920000-0000-4000-8000-000000000001', '12920000-0000-4000-8000-000000000010', 'A letter',
   'members', array['12920000-0000-4000-8000-000000000020']::uuid[]),
  ('12920000-0000-4000-8000-000000000051', '12920000-0000-4000-8000-000000000001', '12920000-0000-4000-8000-000000000010', 'An old map',
   'members', array['12920000-0000-4000-8000-000000000020']::uuid[]);
-- The sharing triggers logged reveals at now(); move them into the past, and mark the old map inherited.
update public.reveals set revealed_at = '2026-11-01T10:00:00Z' where campaign_id = '12920000-0000-4000-8000-000000000010';
update public.reveals set approximate = true where document_id = '12920000-0000-4000-8000-000000000051';

create function pg_temp.as_user(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"12920000-0000-4000-8000-00000000000%s","role":"authenticated"}', p_n), true);
$$;
create function pg_temp.unread() returns text language sql as $$
  select coalesce(string_agg(kind || ':' || coalesce(title, '-'), ',' order by kind, title), '')
    from public.get_my_unread('12920000-0000-4000-8000-000000000010');
$$;

set local role authenticated;
select pg_temp.as_user(2);

-- Bug caught: a reveal the player has not read does not light, or an inherited share does.
select is(pg_temp.unread(), 'handout:A letter,location:-,npc:-',
  'Tansy''s unread: the person, the place and the letter, not the inherited map');
select is((select count(*)::int from public.get_my_unread('12920000-0000-4000-8000-000000000010') where kind = 'npc' and title is null), 1,
  'a person is not named (a disguise is the projection''s business)');

-- A read clears it, stamped by the server whatever the client sends.
insert into public.player_read_items (user_id, campaign_id, entity_type, entity_id, read_at)
values ('12920000-0000-4000-8000-000000000002', '12920000-0000-4000-8000-000000000010', 'npc', '12920000-0000-4000-8000-000000000030', '2000-01-01T00:00:00Z');
-- Bug caught: a phone's clock writing a read time before the reveal, so the thing never clears.
select is((select read_at from public.player_read_items where user_id = '12920000-0000-4000-8000-000000000002' and entity_type = 'npc'),
  now(), 'the read is stamped by the server, not the client');
select is(pg_temp.unread(), 'handout:A letter,location:-', 'reading Mira clears her');

-- An edit after the read does not relight it.
reset role;
update public.npcs set name = 'Mira the Ferrywoman' where id = '12920000-0000-4000-8000-000000000030';
set local role authenticated;
select pg_temp.as_user(2);
-- Bug caught (the maintainer: "new means newly revealed"): a DM's edit lighting the dot again.
select is(pg_temp.unread(), 'handout:A letter,location:-', 'a DM edit after the read does not relight it');

-- An unshare drops it.
reset role;
update public.locations set audience = 'nobody', audience_members = '{}'::uuid[] where id = '12920000-0000-4000-8000-000000000040';
set local role authenticated;
select pg_temp.as_user(2);
-- Bug caught: a dot for a place the player can no longer open.
select is(pg_temp.unread(), 'handout:A letter', 'an unshared place is not news');

-- Bram has nothing revealed to him.
select pg_temp.as_user(3);
select is(pg_temp.unread(), '', 'another player sees none of Tansy''s reveals');

-- Cass minds Hob, which she does not own, and sat down after Mira was revealed to Hob.
select pg_temp.as_user(4);
-- Bug caught: a caretaker inheriting the character's whole history as new.
select is(pg_temp.unread(), '', 'a reveal from before a caretaker sat down is not news to her');
reset role;
insert into public.reveals (campaign_id, party_member_id, location_id, revealed_at)
select '12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000022', '12920000-0000-4000-8000-000000000040', now() + interval '1 minute';
update public.locations set audience = 'members', audience_members = array['12920000-0000-4000-8000-000000000022']::uuid[] where id = '12920000-0000-4000-8000-000000000040';
set local role authenticated;
select pg_temp.as_user(4);
select is(pg_temp.unread(), 'location:-', 'one revealed after she sat down is');

-- The DM previews Tansy: her set, and nothing is marked for her.
select pg_temp.as_user(1);
select is((select count(*)::int from public.get_my_unread('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000020')), 2,
  'the DM previewing Tansy sees her person and her letter (the DM has read neither)');
reset role;
select is((select count(*)::int from public.player_read_items where user_id = '12920000-0000-4000-8000-000000000002'), 1,
  'a preview writes nothing for the player');
set local role authenticated;
select pg_temp.as_user(1);

-- Refusals.
select lives_ok($$ select * from public.get_my_unread('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000020') $$,
  'positive control: the DM may preview a member');
select pg_temp.as_user(5);
-- Bug caught: a definer answering a caller who is not at the table.
select throws_ok($$ select * from public.get_my_unread('12920000-0000-4000-8000-000000000010') $$,
  '42501', 'Not authorized', 'a stranger is refused');
select pg_temp.as_user(2);
select throws_ok($$ select * from public.get_my_unread('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000021') $$,
  '42501', 'Only the campaign DM plays a character', 'a player cannot play another character (#1292 2c decision 2: one refusal for every read, with the reason)');
select lives_ok($$ select * from public.get_my_unread('12920000-0000-4000-8000-000000000010') $$, 'the member''s own read works');

-- A late joiner inherits a party share with no write and no news (replaces the old "reconcile on join" latch, which
-- the audience column made unnecessary: 'party' is stored as itself, so a new character is in it the moment it exists).
-- Bug caught: a late joiner's inherited shares all popping as new at once, or a party share that misses the newcomer.
reset role;
update public.npcs set audience = 'party', audience_members = '{}'::uuid[] where id = '12920000-0000-4000-8000-000000000030';
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  ('12920000-0000-4000-8000-000000000023', '12920000-0000-4000-8000-000000000006', '12920000-0000-4000-8000-000000000006', '12920000-0000-4000-8000-000000000010', 'Wick', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  ('12920000-0000-4000-8000-000000000010', '12920000-0000-4000-8000-000000000006', 'player', 'Wick', '12920000-0000-4000-8000-000000000023')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;
set local role authenticated;
select pg_temp.as_user(6);
select is((select count(*)::int from public.get_player_visible_npcs('12920000-0000-4000-8000-000000000010') where id = '12920000-0000-4000-8000-000000000030'), 1,
  'a late joiner reads a person shared with the whole party, with no write to the row');
select is(pg_temp.unread(), '', 'and a share from before they sat down is not news to the late joiner');

select * from finish();
rollback;
