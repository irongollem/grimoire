begin;

create extension if not exists pgtap with schema extensions;
select plan(41);

-- "New for you" for the canon (#1292 PR 4e). A truth, a secret, a lore entry and a passage are news to a character
-- when the DM newly tells them; never when it is edited, hidden and shown again, inherited by a late joiner or a new
-- faction member, or written by the player themself. The state columns (revealed_at, told_at) are stamped by the
-- server.
--
-- Times: inside one test transaction now() is constant. A reveal made here is stamped now(); `age()` moves the
-- reveals made so far into the past, and `read()` records a read 12 hours back, so a reveal made after it is news.

-- u(n): the fixed ids. Users 1 DM, 2 Lotte (Tansy), 3 Bram, 4 Cass (joins late). Campaign 10; party 20 Tansy, 21 Bram,
-- 22 Cass; faction 40.
create function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('12930000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.u(n)), true);
$$;
-- The canon kinds this member would be told are new, 'kind:title' sorted; the claims go back to the DM.
create function pg_temp.unread(n int) returns text language plpgsql as $$
declare v_out text;
begin
  perform pg_temp.as_user(n);
  select coalesce(string_agg(g.kind || ':' || coalesce(g.title, '-'), ',' order by g.kind, g.title), '')
    into v_out from public.get_my_unread(pg_temp.u(10)) g where g.kind like 'canon\_%';
  perform pg_temp.as_user(1);
  return v_out;
end;
$$;
create function pg_temp.both(a int, b int) returns text language sql as $$
  select pg_temp.unread(a) || '|' || pg_temp.unread(b);
$$;
create function pg_temp.age() returns void language sql as $$
  update public.reveals set revealed_at = now() - interval '1 day'
   where campaign_id = pg_temp.u(10) and not approximate and revealed_at >= now();
$$;
create function pg_temp.read(n int, p_kind text, p_id uuid) returns void language plpgsql as $$
begin
  insert into public.player_read_items (user_id, campaign_id, entity_type, entity_id)
  values (pg_temp.u(n), pg_temp.u(10), p_kind, p_id)
  on conflict (user_id, entity_type, entity_id) do update set read_at = now();
  -- The server stamps a read at now(); this one is moved back, so a reveal from now on is news.
  alter table public.player_read_items disable trigger player_read_items_stamp_read_at;
  update public.player_read_items set read_at = now() - interval '12 hours'
   where user_id = pg_temp.u(n) and entity_type = p_kind and entity_id = p_id;
  alter table public.player_read_items enable trigger player_read_items_stamp_read_at;
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select pg_temp.u(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'canon-unread-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 4) n;

insert into public.campaigns (id, user_id, name, game_system) values
  (pg_temp.u(10), pg_temp.u(1), 'The Kind Country', 'dnd5e-2014');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  (pg_temp.u(20), pg_temp.u(2), pg_temp.u(2), pg_temp.u(10), 'Tansy', '2014'),
  (pg_temp.u(21), pg_temp.u(3), pg_temp.u(3), pg_temp.u(10), 'Bram', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  (pg_temp.u(10), pg_temp.u(1), 'dm', 'DM', null),
  (pg_temp.u(10), pg_temp.u(2), 'player', 'Lotte', pg_temp.u(20)),
  (pg_temp.u(10), pg_temp.u(3), 'player', 'Bram', pg_temp.u(21))
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;

insert into public.factions (id, user_id, campaign_id, name) values (pg_temp.u(40), pg_temp.u(1), pg_temp.u(10), 'The Ferrymen');
insert into public.faction_party_members (user_id, faction_id, party_member_id, role) values
  (pg_temp.u(1), pg_temp.u(40), pg_temp.u(21), 'Oar');

select pg_temp.as_user(1);

-- Truths: 301 T1 for all, 302 T2 some, 305 T4 for all (a secret becomes it), 308 T3 some (a faction), 309 T5 some.
-- Secrets: 303 S1, 304 S2 (became T4). Lore 306 L1. Tansy's backstory 307 B1.
insert into public.canon_entries (id, user_id, campaign_id, part, knowledge, title) values
  (pg_temp.u(301), pg_temp.u(1), pg_temp.u(10), 'truth', 'all',  'T1'),
  (pg_temp.u(302), pg_temp.u(1), pg_temp.u(10), 'truth', 'some', 'T2'),
  (pg_temp.u(305), pg_temp.u(1), pg_temp.u(10), 'truth', 'all',  'T4'),
  (pg_temp.u(308), pg_temp.u(1), pg_temp.u(10), 'truth', 'some', 'T3'),
  (pg_temp.u(309), pg_temp.u(1), pg_temp.u(10), 'truth', 'some', 'T5');
insert into public.canon_entries (id, user_id, campaign_id, part, title, audience, audience_members, became_entry_id) values
  (pg_temp.u(303), pg_temp.u(1), pg_temp.u(10), 'secret', 'S1', 'members', array[pg_temp.u(20)], null),
  (pg_temp.u(304), pg_temp.u(1), pg_temp.u(10), 'secret', 'S2', 'members', array[pg_temp.u(20)], pg_temp.u(305));
insert into public.canon_entries (id, user_id, campaign_id, part, lore_kind, title) values
  (pg_temp.u(306), pg_temp.u(1), pg_temp.u(10), 'lore', 'history', 'L1');
insert into public.canon_entries (id, user_id, campaign_id, part, party_member_id, title) values
  (pg_temp.u(307), pg_temp.u(1), pg_temp.u(10), 'backstory', pg_temp.u(20), 'B1');
insert into public.canon_lore_passages (id, user_id, campaign_id, entry_id, title, sort_order, author_id) values
  (pg_temp.u(401), pg_temp.u(1), pg_temp.u(10), pg_temp.u(306), 'P1', 0, pg_temp.u(1)),
  (pg_temp.u(402), pg_temp.u(1), pg_temp.u(10), pg_temp.u(306), 'P2', 1, pg_temp.u(1));

-- ── A truth told to all ──────────────────────────────────────────────────────
-- Bug caught: an untold truth lighting a dot just because everyone could technically see it.
select is(pg_temp.both(2, 3), '|', 'an untold truth is nobody''s news');

update public.canon_entries set revealed_at = '2020-01-01T00:00:00Z' where id = pg_temp.u(301);
-- Bug caught: a client sending a past time so the truth sorts before every read marker and never lights.
select is((select revealed_at from public.canon_entries where id = pg_temp.u(301)), now(),
  'a client-sent time is stored as the server''s now()');
select is((select count(*)::int from public.reveals where canon_entry_id = pg_temp.u(301) and not approximate), 2,
  'telling a truth to all logs a reveal for each character');
select pg_temp.age();
select is(pg_temp.both(2, 3), 'canon_told:T1|canon_told:T1', 'both characters are told it');

select pg_temp.read(2, 'canon_told', pg_temp.u(301));
-- Bug caught: one player's read clearing the dot for the others.
select is(pg_temp.both(2, 3), '|canon_told:T1', 'Tansy''s read clears hers and not Bram''s');

update public.canon_entries set body = 'edited after the telling' where id = pg_temp.u(301);
-- Bug caught (the maintainer: "new means newly told"): a DM edit lighting a read truth again.
select is(pg_temp.both(2, 3), '|canon_told:T1', 'an edit after the read does not relight it');

alter table public.canon_entries disable trigger canon_entries_server_clock;
update public.canon_entries set revealed_at = '2026-11-01T00:00:00Z' where id = pg_temp.u(301);
alter table public.canon_entries enable trigger canon_entries_server_clock;
update public.canon_entries set revealed_at = '2099-01-01T00:00:00Z' where id = pg_temp.u(301);
-- Bug caught: a second write moving the moment a thing was told, or a client choosing it.
select is((select revealed_at from public.canon_entries where id = pg_temp.u(301)), '2026-11-01T00:00:00Z'::timestamptz,
  'a second write cannot move when it was told');
-- A server write (a data fix, a demo copy) has no signed-in user and sets the time it means.
select set_config('request.jwt.claims', '{}', true);
update public.canon_entries set revealed_at = '2026-10-01T00:00:00Z' where id = pg_temp.u(301);
-- Bug caught: the trigger silently putting back a maintainer's correction, so the fix looks applied and is not.
select is((select revealed_at from public.canon_entries where id = pg_temp.u(301)), '2026-10-01T00:00:00Z'::timestamptz,
  'a server write may set when it was told');
select pg_temp.as_user(1);

-- ── Tell more: only the newly named character is told ────────────────────────
insert into public.world_links (user_id, campaign_id, from_kind, from_canon_entry_id, to_kind, to_party_member_id, type)
values (pg_temp.u(1), pg_temp.u(10), 'canon', pg_temp.u(302), 'party_member', pg_temp.u(20), 'known_to');
-- Bug caught: knowing a truth that was never told counting as news.
select is((select count(*)::int from public.reveals where canon_entry_id = pg_temp.u(302)), 0,
  'a truth known to someone but not yet told is not news');
update public.canon_entries set revealed_at = now() where id = pg_temp.u(302);
select pg_temp.age();
select is(pg_temp.both(2, 3), 'canon_told:T2|canon_told:T1', 'telling it reaches only the character who knows it');

select pg_temp.read(2, 'canon_told', pg_temp.u(302));
insert into public.world_links (user_id, campaign_id, from_kind, from_canon_entry_id, to_kind, to_party_member_id, type)
values (pg_temp.u(1), pg_temp.u(10), 'canon', pg_temp.u(302), 'party_member', pg_temp.u(21), 'known_to');
-- Bug caught: a later "tell Bram too" relighting Tansy, who already knew.
select is(pg_temp.both(2, 3), '|canon_told:T1,canon_told:T2', 'naming Bram later lights it for Bram only');

-- A player tells the party (tell_party_canon_truth) is a telling.
insert into public.world_links (user_id, campaign_id, from_kind, from_canon_entry_id, to_kind, to_party_member_id, type)
values (pg_temp.u(1), pg_temp.u(10), 'canon', pg_temp.u(309), 'party_member', pg_temp.u(20), 'known_to');
select pg_temp.as_user(2);
select is(public.tell_party_canon_truth(pg_temp.u(309)), 1, 'Tansy tells the party a truth: one more character now knows it');
select pg_temp.as_user(1);
-- Bug caught: telling the party leaving the truth untold, so it never counts as told.
select is((select revealed_at from public.canon_entries where id = pg_temp.u(309)), now(), 'a player''s telling stamps it told');
-- Bug caught: the teller being told their own telling.
select is(pg_temp.both(2, 3), '|canon_told:T1,canon_told:T2,canon_told:T5',
  'only the newly named Bram is told; the teller is not');
select pg_temp.age();
select pg_temp.read(3, 'canon_told', pg_temp.u(301));
select pg_temp.read(3, 'canon_told', pg_temp.u(302));
select pg_temp.read(3, 'canon_told', pg_temp.u(309));

-- ── A secret ─────────────────────────────────────────────────────────────────
update public.canon_entries set revealed_at = now() where id = pg_temp.u(303);
select is(pg_temp.both(2, 3), 'canon_told:S1|', 'a revealed secret is news to the character it is shared with');
update public.canon_entries set revealed_at = null where id = pg_temp.u(303);
-- Bug caught: a hidden secret still lighting a dot the player cannot open.
select is(pg_temp.both(2, 3), '|', 'hiding it drops it');
update public.canon_entries set revealed_at = now() where id = pg_temp.u(303);
select is(pg_temp.both(2, 3), 'canon_told:S1|', 'showing it again lights it, unread');
select pg_temp.age();
select pg_temp.read(2, 'canon_told', pg_temp.u(303));
update public.canon_entries set revealed_at = null where id = pg_temp.u(303);
update public.canon_entries set revealed_at = now() where id = pg_temp.u(303);
-- Bug caught: hide then show relighting a secret the player already read.
select is(pg_temp.both(2, 3), '|', 'hiding and showing a read secret does not relight it');

-- A secret that became a truth the player sees is that truth's news, not its own.
update public.canon_entries set revealed_at = now() where id = pg_temp.u(304);
select is(pg_temp.both(2, 3), 'canon_told:S2|', 'while its truth is still untold the secret is news');
update public.canon_entries set revealed_at = now() where id = pg_temp.u(305);
-- Bug caught: the secret and the truth it became both lighting, one fact twice.
select is(pg_temp.both(2, 3), 'canon_told:T4|canon_told:T4', 'once the truth is told, only the truth is news');
select pg_temp.age();
select pg_temp.read(2, 'canon_told', pg_temp.u(305));
select pg_temp.read(3, 'canon_told', pg_temp.u(305));

-- ── Lore ─────────────────────────────────────────────────────────────────────
update public.canon_entries set audience = 'party' where id = pg_temp.u(306);
select is(pg_temp.both(2, 3), 'canon_lore:L1|canon_lore:L1', 'sharing a lore entry is news to who it is shared with');
select pg_temp.age();
select pg_temp.read(2, 'canon_lore', pg_temp.u(306));
select pg_temp.read(3, 'canon_lore', pg_temp.u(306));

update public.canon_lore_passages set audience = 'members', audience_members = array[pg_temp.u(20)], told_at = now() where id = pg_temp.u(402);
-- Bug caught: a passage told later not relighting a lore entry already read.
select is(pg_temp.both(2, 3), 'canon_lore:L1|', 'a passage told later relights the entry for who it was told to');
update public.canon_lore_passages set audience = 'nobody', audience_members = '{}' where id = pg_temp.u(402);
-- Bug caught: a dot for a passage taken back.
select is(pg_temp.both(2, 3), '|', 'taking the passage back drops it');
update public.canon_lore_passages set audience = 'members', audience_members = array[pg_temp.u(20)] where id = pg_temp.u(402);
select pg_temp.age();
select pg_temp.read(2, 'canon_lore', pg_temp.u(306));
update public.canon_lore_passages set body = 'reworded' where id = pg_temp.u(402);
select is(pg_temp.both(2, 3), '|', 'an edit to a read passage does not relight it');

-- ── The server keeps when a passage was told ─────────────────────────────────
update public.canon_lore_passages set told_at = '2020-01-01T00:00:00Z' where id = pg_temp.u(401);
select is((select told_at from public.canon_lore_passages where id = pg_temp.u(401)), now(),
  'a client-sent time on a passage is stored as now()');
alter table public.canon_lore_passages disable trigger canon_lore_passages_server_clock;
update public.canon_lore_passages set told_at = '2026-11-01T00:00:00Z' where id = pg_temp.u(401);
alter table public.canon_lore_passages enable trigger canon_lore_passages_server_clock;
update public.canon_lore_passages set told_at = '2099-01-01T00:00:00Z' where id = pg_temp.u(401);
select is((select told_at from public.canon_lore_passages where id = pg_temp.u(401)), '2026-11-01T00:00:00Z'::timestamptz,
  'a second write cannot move when a passage was told');
-- Bug caught: the clock rule also rewriting inserts, so a restore or demo copy loses its history.
insert into public.canon_lore_passages (id, user_id, campaign_id, entry_id, title, sort_order, author_id, told_at)
values (pg_temp.u(403), pg_temp.u(1), pg_temp.u(10), pg_temp.u(306), 'P3', 2, pg_temp.u(1), '2020-01-01T00:00:00Z');
select is((select told_at from public.canon_lore_passages where id = pg_temp.u(403)), '2020-01-01T00:00:00Z'::timestamptz,
  'an insert keeps the time it carries');
insert into public.canon_entries (id, user_id, campaign_id, part, title, revealed_at)
values (pg_temp.u(310), pg_temp.u(1), pg_temp.u(10), 'secret', 'S3', '2020-01-01T00:00:00Z');
select is((select revealed_at from public.canon_entries where id = pg_temp.u(310)), '2020-01-01T00:00:00Z'::timestamptz,
  'an entry insert keeps the time it carries');

-- ── A backstory ──────────────────────────────────────────────────────────────
insert into public.canon_lore_passages (id, user_id, campaign_id, entry_id, title, sort_order, author_id, audience, audience_members, told_at)
values (pg_temp.u(404), pg_temp.u(1), pg_temp.u(10), pg_temp.u(307), 'Q1', 0, pg_temp.u(1), 'members', array[pg_temp.u(20)], now());
select is(pg_temp.both(2, 3), 'canon_backstory:-|', 'a passage the DM told on my own backstory is news, and not to Bram');
select pg_temp.age();
select pg_temp.read(2, 'canon_backstory', pg_temp.u(307));

select pg_temp.as_user(2);
insert into public.canon_lore_passages (id, user_id, campaign_id, entry_id, title, sort_order, author_id, audience, audience_members, told_at)
values (pg_temp.u(405), pg_temp.u(2), pg_temp.u(10), pg_temp.u(307), 'Q2', 1, pg_temp.u(2),
        'party', '{}', '2020-01-01T00:00:00Z');
select pg_temp.as_user(1);
-- Bug caught: a player choosing when their own passage counts as told.
select is((select told_at from public.canon_lore_passages where id = pg_temp.u(405)), now(),
  'a player''s passage is told at the server''s now(), whatever they sent');
select is((select count(*)::int from public.reveals where canon_passage_id = pg_temp.u(405) and not approximate), 2,
  'positive control: the player''s passage was logged for both characters');
-- Bug caught: a player's own words lighting their own dot, or another character's shared backstory lighting Bram's.
select is(pg_temp.both(2, 3), '|', 'a player''s own passage and another character''s shared backstory are not news');

-- ── The inherited ────────────────────────────────────────────────────────────
-- T3 is known to the Ferrymen, whom Bram runs with, and told.
insert into public.world_links (user_id, campaign_id, from_kind, from_canon_entry_id, to_kind, to_faction_id, type)
values (pg_temp.u(1), pg_temp.u(10), 'canon', pg_temp.u(308), 'faction', pg_temp.u(40), 'known_to');
update public.canon_entries set revealed_at = now() where id = pg_temp.u(308);
select is(pg_temp.both(2, 3), '|canon_told:T3', 'a truth told to a faction is news to its members');

-- Cass joins the party late.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset) values
  (pg_temp.u(22), pg_temp.u(4), pg_temp.u(4), pg_temp.u(10), 'Cass', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id) values
  (pg_temp.u(10), pg_temp.u(4), 'player', 'Cass', pg_temp.u(22))
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;
-- Bug caught: a truth told to all touching no row at join, so the newcomer has no history for it and it reads as news
-- the moment anything logs it.
select is((select approximate from public.reveals where canon_entry_id = pg_temp.u(301) and party_member_id = pg_temp.u(22)),
  true, 'a late joiner inherits a truth told to all, approximate');
select is((select count(*)::int from public.reveals where party_member_id = pg_temp.u(22) and not approximate), 0,
  'everything a late joiner inherits is approximate');
-- Bug caught: a late joiner's whole inherited canon popping as new at once.
select is(pg_temp.unread(4), '', 'a late joiner is told nothing of what the party already had');

-- Cass joins the Ferrymen: the truths they know are inherited.
insert into public.faction_party_members (user_id, faction_id, party_member_id, role)
values (pg_temp.u(1), pg_temp.u(40), pg_temp.u(22), 'Oar');
select is((select approximate and revealed_at = (select r2.revealed_at from public.reveals r2
                                                   where r2.canon_entry_id = pg_temp.u(308) and r2.party_member_id = pg_temp.u(21))
             from public.reveals where canon_entry_id = pg_temp.u(308) and party_member_id = pg_temp.u(22)),
  true, 'a new faction member inherits the faction''s truth at its first moment, approximate');
update public.canon_entries set sort_order = sort_order + 1 where id in (pg_temp.u(301), pg_temp.u(308));
-- Bug caught: an unrelated update to the truth, later, lighting it for a character who inherited it.
select is(pg_temp.unread(4), '', 'a later unrelated update does not light it for the newcomer');

-- ── Telling several at once ──────────────────────────────────────────────────
insert into public.canon_entries (id, user_id, campaign_id, part, knowledge, title, revealed_at) values
  (pg_temp.u(311), pg_temp.u(1), pg_temp.u(10), 'truth', 'some', 'T6', now());
-- Bug caught: the link trigger reaching only some rows of a statement that names several characters.
insert into public.world_links (user_id, campaign_id, from_kind, from_canon_entry_id, to_kind, to_party_member_id, type)
values (pg_temp.u(1), pg_temp.u(10), 'canon', pg_temp.u(311), 'party_member', pg_temp.u(20), 'known_to'),
       (pg_temp.u(1), pg_temp.u(10), 'canon', pg_temp.u(311), 'party_member', pg_temp.u(21), 'known_to');
select is((select count(*)::int from public.reveals where canon_entry_id = pg_temp.u(311)), 2,
  'one statement naming two characters tells both');
-- Bug caught: a link retargeted by an update (no insert) never telling the new character.
update public.world_links set to_party_member_id = pg_temp.u(22)
 where from_canon_entry_id = pg_temp.u(311) and to_party_member_id = pg_temp.u(21);
select is((select count(*)::int from public.reveals where canon_entry_id = pg_temp.u(311) and party_member_id = pg_temp.u(22)), 1,
  'a link moved to another character tells that character');
-- An update that leaves the target alone tells no one new.
delete from public.reveals where canon_entry_id = pg_temp.u(311) and party_member_id = pg_temp.u(20);
update public.world_links set note = 'they whisper of it' where from_canon_entry_id = pg_temp.u(311);
select is((select count(*)::int from public.reveals where canon_entry_id = pg_temp.u(311) and party_member_id = pg_temp.u(20)), 0,
  'an edit that does not change who knows it writes no reveal');

select * from finish();
rollback;
