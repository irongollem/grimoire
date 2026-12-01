-- #1298: a level is a grant, handed out by the DM and spent by the player (20261201172615).
--
-- What is held here, each with the bug it fails on:
--
--   arrival        a new character gets one start level at commit; one that joins a campaign holds levels up to its
--                  party level, once; a copy keeps its own grants and is given nothing more
--   grant_levels   the DM of the table gives a level; the owner of a character in no campaign gives it one; nobody else does
--   grant_level_to_party   the DM gives one to everybody who is not fallen and not level 20, and the party level follows
--   take_back_level        the newest unspent level goes; a spent level and the first level stay
--   apply_level_up / apply_de_level   a level-up spends the oldest unspent grant and records what it gave; undoing gives it back
--   remove_missing_character_content   a removed class's levels come back unspent, each exactly once
--   writes, reads  no client writes level_grants; a player who cannot see a character cannot see its grants
--   restore_level_grants   a restored backup replaces the grants, for whoever may give the character levels
--
--   1 Dana  DM of c01, c05, c03, c04     2 Pia  plays at c01, owns characters there      3 Rex  plays at c01
--   4 Oz    nobody's player              5 Sam  DM of c02                                6 Bea  owns characters in no campaign

begin;

create extension if not exists pgtap with schema extensions;
select plan(108);

create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('98000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid;
$$;
create function pg_temp.as_user(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', pg_temp.u(p_n::text)), true);
$$;
-- Definers, so a check reads the rows whoever is signed in.
create function pg_temp.rows(p_id text) returns integer language sql security definer as $$
  select count(*)::integer from public.level_grants where party_member_id = pg_temp.u(p_id);
$$;
create function pg_temp.unspent(p_id text) returns integer language sql security definer as $$
  select public.unspent_levels(pm) from public.party_members pm where pm.id = pg_temp.u(p_id);
$$;
create function pg_temp.lvl(p_id text) returns integer language sql security definer as $$
  select public.level(pm) from public.party_members pm where pm.id = pg_temp.u(p_id);
$$;
create function pg_temp.sources(p_id text) returns text language sql security definer as $$
  select coalesce(string_agg(s.source || ':' || s.n, ', ' order by s.source), 'none')
    from (select source, count(*) n from public.level_grants where party_member_id = pg_temp.u(p_id) group by source) s;
$$;
create function pg_temp.fighter() returns uuid language sql as $$
  select id from public.system_classes where ruleset = '2024' and class_name = 'Fighter';
$$;
create function pg_temp.entry(p_new boolean) returns jsonb language sql as $$
  select jsonb_build_object('class_name', 'Fighter', 'class_definition_id', pg_temp.fighter()::text, 'is_new_class', p_new, 'hp_gained', 0);
$$;
-- A character: Fighter `spent` (each level on record, unless told not to), holding `unspent` levels.
create function pg_temp.hero(p_id text, p_owner text, p_camp text, p_spent int, p_unspent int, p_recorded boolean default true)
returns void language plpgsql as $$
begin
  insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp)
  values (pg_temp.u(p_id), pg_temp.u(p_owner), pg_temp.u(p_owner), case when p_camp is null then null else pg_temp.u(p_camp) end,
          'Zzg ' || p_id, '2024', 20, 20);
  if p_spent > 0 then
    insert into public.character_classes (party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
    values (pg_temp.u(p_id), 'Fighter', p_spent, true, pg_temp.fighter(), 'system');
    if p_recorded then
      insert into public.level_grants (party_member_id, source, level, record)
      select pg_temp.u(p_id), 'start', n, pg_temp.entry(n = 1) from generate_series(1, p_spent) n;
    end if;
  end if;
  if p_unspent > 0 then
    perform private.add_levels(pg_temp.u(p_id), p_unspent, 'start', null);
  end if;
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select pg_temp.u(n::text), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'level-grants-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
  from generate_series(1, 6) n;

-- c00 holds the party at level 5 (the arrival tests); c01 is Dana's, with no party level; c02 is Sam's; c05 has its party at level 1;
-- c03 at level 9; c04 at level 1 and levels by experience.
insert into public.campaigns (id, user_id, name, game_system, party_level) values
  (pg_temp.u('c00'), pg_temp.u('1'), 'Zzg arrival', 'dnd5e-2024', 5),
  (pg_temp.u('c01'), pg_temp.u('1'), 'Zzg Dana''s table', 'dnd5e-2024', null),
  (pg_temp.u('c02'), pg_temp.u('5'), 'Zzg Sam''s table', 'dnd5e-2024', null),
  (pg_temp.u('c05'), pg_temp.u('1'), 'Zzg party', 'dnd5e-2024', 1),
  (pg_temp.u('c03'), pg_temp.u('1'), 'Zzg ahead', 'dnd5e-2024', 9),
  (pg_temp.u('c04'), pg_temp.u('1'), 'Zzg by experience', 'dnd5e-2024', 1);
insert into public.campaign_members (campaign_id, user_id, role, display_name)
select pg_temp.u(c), pg_temp.u(u), r, 'Zzg ' || u
  from (values ('c00', '1', 'dm'), ('c01', '1', 'dm'), ('c01', '2', 'player'), ('c01', '3', 'player'),
               ('c02', '5', 'dm'), ('c05', '1', 'dm'), ('c03', '1', 'dm'), ('c04', '1', 'dm')) v(c, u, r)
on conflict (campaign_id, user_id) do update set role = excluded.role;
insert into public.campaign_rules (campaign_id, rule_key, enabled) values (pg_temp.u('c04'), 'xp_levelling', true);

-- ── A character arrives with its levels ──────────────────────────────────────

-- Bug caught: a start level handed out when the row is inserted, so a copy (or a restore) that brings the character's
-- own levels in the same transaction is given one more.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values (pg_temp.u('a00'), pg_temp.u('6'), pg_temp.u('6'), null, 'Zzg new', '2024');
select is(pg_temp.rows('a00'), 0, 'nothing is granted until the transaction commits');

set constraints all immediate;
-- Bug caught: a new character with no level at all, which cannot be played.
select is(pg_temp.sources('a00'), 'start:1', 'a new character is given exactly one start level');
select is((select granted_by from public.level_grants where party_member_id = pg_temp.u('a00')), null, 'which nobody gave');

-- Bug caught: a character created straight into a campaign holding fewer levels than the party, or the start level added
-- on top of the party's.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values (pg_temp.u('a01'), pg_temp.u('6'), pg_temp.u('6'), pg_temp.u('c00'), 'Zzg joined', '2024');
select is(pg_temp.lvl('a01'), 5, 'a character made in a campaign at party level 5 arrives with 5 levels');
select is(pg_temp.sources('a01'), 'start:1, table:4', 'one start level and four from the table');

-- Bug caught: a character moved into a campaign keeping only its start level.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values (pg_temp.u('a02'), pg_temp.u('6'), pg_temp.u('6'), null, 'Zzg moved', '2024');
select is(pg_temp.lvl('a02'), 1, 'control: a character in no campaign has its one level');
-- (the join RPCs set this; the arrival is on the row, whichever way it joins)
select set_config('grimoire.pm_campaign_transition', 'on', true);
update public.party_members set campaign_id = pg_temp.u('c00') where id = pg_temp.u('a02');
select is(pg_temp.lvl('a02'), 5, 'moved into a campaign at party level 5 it holds 5 levels');
-- Bug caught: the table's levels given again each time the character joins.
update public.party_members set campaign_id = null where id = pg_temp.u('a02');
update public.party_members set campaign_id = pg_temp.u('c00') where id = pg_temp.u('a02');
select is(pg_temp.sources('a02'), 'start:1, table:4', 'leaving and rejoining the same table gives nothing more');
select set_config('grimoire.pm_campaign_transition', 'off', true);

-- Bug caught: the party's levels handed to a character already above them.
set constraints all deferred;
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values (pg_temp.u('a03'), pg_temp.u('6'), pg_temp.u('6'), pg_temp.u('c00'), 'Zzg veteran', '2024');
insert into public.character_classes (party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
values (pg_temp.u('a03'), 'Fighter', 6, true, pg_temp.fighter(), 'system');
set constraints all immediate;
select is(pg_temp.lvl('a03'), 6, 'a level 6 character joining a party at level 5 stays level 6');
select is(pg_temp.rows('a03'), 0, 'and is given nothing');

-- Bug caught: a campaign with no party level giving a joiner nothing, or more than the start level.
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values (pg_temp.u('a04'), pg_temp.u('6'), pg_temp.u('6'), pg_temp.u('c01'), 'Zzg open table', '2024');
select is(pg_temp.sources('a04'), 'start:1', 'a campaign with no party level gives a new character its one level');
set constraints all deferred;

-- A copy brings its own levels: two spent on record and one unspent.
select pg_temp.hero('b00', '2', null, 2, 1);
select pg_temp.as_user(2);
create temp table copy_of_b00 on commit drop as select public.clone_party_member(pg_temp.u('b00')) as id;
select is((select count(*)::int from public.level_grants where party_member_id = (select id from copy_of_b00)), 3,
  'a copy of a character holds its levels, spent and unspent');
set constraints all immediate;
-- Bug caught: the copy's arrival granting a start level on top of the levels it was copied with.
select is((select count(*)::int from public.level_grants where party_member_id = (select id from copy_of_b00)), 3,
  'and its arrival at commit gives it nothing more');
select is((select jsonb_agg(g.level order by g.level) from public.level_grants g where g.party_member_id = (select id from copy_of_b00) and g.record is not null),
  '[1, 2]'::jsonb, 'the copy keeps the records of its spent levels');
select is((select count(*)::int from public.level_grants g where g.party_member_id = (select id from copy_of_b00)
             and g.id in (select id from public.level_grants where party_member_id = pg_temp.u('b00'))), 0,
  'in rows of its own, not the original''s');
select is(pg_temp.rows('b00'), 3, 'and the original keeps its three');
set constraints all deferred;

-- Bug caught: a copy inside a campaign topped up to the party's level, so it is not the character it was copied from.
select pg_temp.hero('b01', '2', 'c03', 2, 1);
set constraints all immediate;
set constraints all deferred;
create temp table copy_of_b01 on commit drop as select private.copy_party_member(pg_temp.u('b01'), '{}'::jsonb) as id;
set constraints all immediate;
select is((select count(*)::int from public.level_grants where party_member_id = (select id from copy_of_b01)), 3,
  'a copy in a campaign whose party is ahead keeps the level of its original');
delete from public.party_members where id in (select id from copy_of_b01) or id = pg_temp.u('b01');
set constraints all deferred;

-- ── The characters the rest of the file acts on ─────────────────────────────

select pg_temp.hero('e01', '2', 'c01', 1, 0);     -- Pia's, at Dana's table
select pg_temp.hero('e02', '2', 'c01', 1, 0);     -- Pia's, to be given a level
select pg_temp.hero('e03', '6', null, 1, 0);      -- Bea's, in no campaign
select pg_temp.hero('e04', '2', 'c01', 20, 0, false); -- Pia's, level 20
select pg_temp.hero('e05', '2', 'c01', 18, 1, false); -- Pia's, level 19
select pg_temp.hero('e06', '2', 'c01', 1, 2);     -- Pia's, level 3: two unspent
select pg_temp.hero('e07', '2', 'c01', 2, 0);     -- Pia's, level 2: every level spent
select pg_temp.hero('e08', '2', 'c01', 0, 1);     -- Pia's, level 1, unspent
select pg_temp.hero('e10', '6', null, 1, 0);      -- Bea's: levels up and is de-levelled
select pg_temp.hero('e12', '6', null, 1, 1);      -- Bea's: restored from a backup
select pg_temp.hero('e13', '2', 'c01', 1, 1);     -- Pia's: restored by the DM
select pg_temp.hero('e14', '2', 'c01', 1, 0);     -- Pia's: holds a level the DM took back
insert into public.level_grants (party_member_id, source, taken_back_at) values (pg_temp.u('e14'), 'dm', now());
-- e10's two unspent levels, one older than the other.
insert into public.level_grants (party_member_id, source, created_at) values
  (pg_temp.u('e10'), 'dm', now() - interval '2 days'),
  (pg_temp.u('e10'), 'dm', now() - interval '1 day');
create temp table e10_old on commit drop as
  select id from public.level_grants where party_member_id = pg_temp.u('e10') and level is null order by created_at limit 1;
grant select on e10_old to authenticated;

-- Hero's tables: c05 has a party, c03 is ahead of it, c04 levels by experience.
select pg_temp.hero('f01', '2', 'c05', 3, 0, false);  -- level 3
select pg_temp.hero('f02', '3', 'c05', 1, 0);         -- level 1
select pg_temp.hero('f03', '6', 'c05', 1, 0);         -- fallen
select pg_temp.hero('f04', '2', 'c05', 20, 0, false); -- level 20
select pg_temp.hero('f05', '3', 'c05', 2, 0);         -- fell once and was restored: level 2
select pg_temp.hero('f06', '3', 'c03', 1, 0);
select pg_temp.hero('f07', '3', 'c04', 1, 0);
insert into public.character_memorials (party_member_id, campaign_id, kind, character_name, campaign_name, restored_at)
values (pg_temp.u('f03'), pg_temp.u('c05'), 'fallen', 'Zzg f03', 'Zzg party', null),
       (pg_temp.u('f05'), pg_temp.u('c05'), 'fallen', 'Zzg f05', 'Zzg party', now());

-- A class that goes missing (only a character at a table is reviewed): Pia's e11 is three levels of a homebrew class, the first on record.
insert into public.custom_classes (id, user_id, class_name, ruleset) values (pg_temp.u('d11'), pg_temp.u('2'), 'Zzg Moonblade', '2024');
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp)
values (pg_temp.u('e11'), pg_temp.u('2'), pg_temp.u('2'), pg_temp.u('c01'), 'Zzg e11', '2024', 20, 20);
insert into public.character_classes (party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
values (pg_temp.u('e11'), 'Zzg Moonblade', 3, true, pg_temp.u('d11'), 'custom');
insert into public.level_grants (party_member_id, source, level, record)
values (pg_temp.u('e11'), 'start', 1, jsonb_build_object('class_name', 'Zzg Moonblade', 'class_definition_id', pg_temp.u('d11')::text, 'is_new_class', true, 'hp_gained', 0));

set local role authenticated;

-- ── grant_levels: whose to give ─────────────────────────────────────────────

-- Bug caught: a stranger, a fellow player, the owner at a table, or another table's DM raising a level.
select pg_temp.as_user(4);
select throws_ok($$ select public.grant_levels(pg_temp.u('e02')) $$, '42501', 'Not authorized', 'a stranger cannot give a character a level');
select pg_temp.as_user(3);
select throws_ok($$ select public.grant_levels(pg_temp.u('e02')) $$, '42501', 'Not authorized', 'nor another player at the table');
select pg_temp.as_user(2);
select throws_ok($$ select public.grant_levels(pg_temp.u('e02')) $$, '42501', 'Not authorized',
  'nor the owner of a character in a campaign: the level is the DM''s to give');
select pg_temp.as_user(5);
select throws_ok($$ select public.grant_levels(pg_temp.u('e02')) $$, '42501', 'Not authorized', 'nor the DM of another table');
select is(pg_temp.rows('e02'), 1, 'and none of them wrote anything');
-- Bug caught: a character that is not there answering differently from one the caller may not act on.
select pg_temp.as_user(1);
select throws_ok($$ select public.grant_levels(pg_temp.u('fff')) $$, '42501', 'Not authorized', 'a character that is not there is refused alike');

-- Control: the DM gives it.
select lives_ok($$ select public.grant_levels(pg_temp.u('e02')) $$, 'the DM of the table gives a character a level');
select is(pg_temp.unspent('e02'), 1, 'it arrives unspent');
select is((select source || ' by ' || (granted_by = pg_temp.u('1'))::text from public.level_grants where party_member_id = pg_temp.u('e02') and level is null),
  'dm by true', 'recorded as the DM''s, with who gave it');

-- Bug caught: a character in no campaign having nobody to give it a level.
select pg_temp.as_user(6);
select lives_ok($$ select public.grant_levels(pg_temp.u('e03'), 2) $$, 'the owner of a character in no campaign gives it levels');
select is(pg_temp.sources('e03'), 'owner:2, start:1', 'recorded as the owner''s');
select pg_temp.as_user(3);
select throws_ok($$ select public.grant_levels(pg_temp.u('e03')) $$, '42501', 'Not authorized', 'and nobody else may');

-- Bug caught: a count that is not a count (null slips past "< 1"), written as no levels or a negative run.
select pg_temp.as_user(1);
select throws_ok($$ select public.grant_levels(pg_temp.u('e01'), null) $$, '22023', null, 'a null count is refused');
select throws_ok($$ select public.grant_levels(pg_temp.u('e01'), 0) $$, '22023', null, 'so is zero');
select throws_ok($$ select public.grant_levels(pg_temp.u('e01'), -1) $$, '22023', null, 'and a negative count');
select is(pg_temp.rows('e01'), 1, 'and nothing was written');

-- Bug caught: the 20-level cap off by one, or missing.
select throws_ok($$ select public.grant_levels(pg_temp.u('e04')) $$, '22023', 'A character cannot pass level 20', 'a level 20 character is given nothing');
select throws_ok($$ select public.grant_levels(pg_temp.u('e05'), 2) $$, '22023', 'A character cannot pass level 20', 'nor 2 levels from 19');
select is(pg_temp.unspent('e05'), 1, 'and the refusal wrote none');
select lives_ok($$ select public.grant_levels(pg_temp.u('e05'), 1) $$, 'but one level from 19 reaches 20');
select is(pg_temp.lvl('e05'), 20, 'exactly');

-- ── grant_level_to_party ────────────────────────────────────────────────────

select pg_temp.as_user(3);
select throws_ok($$ select public.grant_level_to_party(pg_temp.u('c05')) $$, '42501', 'Not authorized', 'a player cannot give the party a level');
select pg_temp.as_user(2);
select throws_ok($$ select public.grant_level_to_party(pg_temp.u('c05')) $$, '42501', 'Not authorized', 'nor a player whose character is at the table');
select pg_temp.as_user(5);
select throws_ok($$ select public.grant_level_to_party(pg_temp.u('c05')) $$, '42501', 'Not authorized', 'nor the DM of another table');
select is((select string_agg(pg_temp.lvl(id)::text, ',' order by id) from (values ('f01'), ('f02'), ('f05')) v(id)), '3,1,2',
  'and none of them gave a level');

select pg_temp.as_user(1);
-- Bug caught: a fallen hero given a level, a level 20 one pushed past the cap, a restored one left out.
select is(public.grant_level_to_party(pg_temp.u('c05')), 3, 'the DM gives one to everybody at the table who can take it');
select is((select string_agg(pg_temp.unspent(id)::text, ',' order by id) from (values ('f01'), ('f02'), ('f03'), ('f04'), ('f05')) v(id)),
  '1,1,0,0,1', 'not the fallen one, and not the level 20 one; the restored one is given its level');
-- Bug caught: the party level left behind (a newcomer arrives at the old level), or set to the highest character.
select is((select party_level from public.campaigns where id = pg_temp.u('c05')), 2::smallint,
  'the party level follows the lowest character who has not fallen');
-- Bug caught: a table that is ahead dragged back down to its lowest character.
select is(public.grant_level_to_party(pg_temp.u('c03')), 1, 'a table ahead of its party is given a level too');
select is((select party_level from public.campaigns where id = pg_temp.u('c03')), 9::smallint, 'and its party level is never lowered');
-- Bug caught: a table that levels by experience having its party level moved by the milestone.
select is(public.grant_level_to_party(pg_temp.u('c04')), 1, 'where levels come from experience the level is still given');
select is((select party_level from public.campaigns where id = pg_temp.u('c04')), 1::smallint, 'and the party level is left alone');

-- ── take_back_level ─────────────────────────────────────────────────────────

create temp table e06_newest on commit drop as
  select id from public.level_grants where party_member_id = pg_temp.u('e06') and level is null order by created_at desc, id desc limit 1;
-- Bug caught: a player taking away a level, the owner at a table included.
select pg_temp.as_user(3);
select throws_ok($$ select public.take_back_level(pg_temp.u('e06')) $$, '42501', 'Not authorized', 'another player cannot take a level back');
select pg_temp.as_user(2);
select throws_ok($$ select public.take_back_level(pg_temp.u('e06')) $$, '42501', 'Not authorized', 'nor the owner of a character at a table');
select pg_temp.as_user(4);
select throws_ok($$ select public.take_back_level(pg_temp.u('e06')) $$, '42501', 'Not authorized', 'nor a stranger');
select is(pg_temp.unspent('e06'), 2, 'and none of them took one');

select pg_temp.as_user(1);
select lives_ok($$ select public.take_back_level(pg_temp.u('e06')) $$, 'the DM takes a level back');
-- Bug caught: the oldest level taken, or a spent one.
select is((select taken_back_at is not null from public.level_grants where id = (select id from e06_newest)), true, 'the newest unspent level is the one that goes');
select is(pg_temp.unspent('e06'), 1, 'and one is left');
-- Bug caught: a taken-back level still counted in the character's level.
select is(pg_temp.lvl('e06'), 2, 'a level taken back no longer counts');
select is((select count(*)::int from public.level_grants where party_member_id = pg_temp.u('e06') and level = 1), 1, 'the spent level stays');
-- Bug caught: a taken-back level that can be taken back again, or spent.
select lives_ok($$ select public.take_back_level(pg_temp.u('e06')) $$, 'the DM takes the other one too');
select throws_ok($$ select public.take_back_level(pg_temp.u('e06')) $$, '22023', 'A character keeps its first level',
  'and the first level is never taken');

-- Bug caught: a spent level taken back, which would leave the sheet and the level out of step.
select throws_ok($$ select public.take_back_level(pg_temp.u('e07')) $$, '22023', 'Every level this character has is already spent',
  'a character whose levels are all spent has nothing to take back');
-- Bug caught: the first level of a character that holds it unspent taken back, leaving a level 0 character.
select throws_ok($$ select public.take_back_level(pg_temp.u('e08')) $$, '22023', 'A character keeps its first level', 'the only level a character has is not taken back');
select is(pg_temp.unspent('e08'), 1, 'and it is still held');

select pg_temp.as_user(6);
select lives_ok($$ select public.take_back_level(pg_temp.u('e03')) $$, 'the owner of a character in no campaign takes one of its levels back');
select is(pg_temp.unspent('e03'), 1, 'which leaves the other');

-- ── Spending a level ────────────────────────────────────────────────────────

-- Bug caught: a level at will, the way a character levelled before levels were given.
select pg_temp.as_user(2);
select throws_ok($$
  select public.apply_level_up(pg_temp.u('e07'), '{}'::jsonb, jsonb_build_object('op', 'update', 'id',
    (select id from public.character_classes where party_member_id = pg_temp.u('e07')), 'levels', 3))
$$, '22023', 'This character has no level to spend', 'a character holding no level cannot level up');
select is((select levels from public.character_classes where party_member_id = pg_temp.u('e07')), 2, 'and its class is unchanged');
-- Bug caught: a level the DM took back still spendable, which hands the player what was withdrawn.
select throws_ok($$
  select public.apply_level_up(pg_temp.u('e14'), '{}'::jsonb, jsonb_build_object('op', 'update', 'id',
    (select id from public.character_classes where party_member_id = pg_temp.u('e14')), 'levels', 2))
$$, '22023', 'This character has no level to spend', 'a level that was taken back cannot be spent');
select is((select levels from public.character_classes where party_member_id = pg_temp.u('e14')), 1, 'and its class is unchanged too');

-- e10 (Bea's) holds two levels, one older. Bug caught: the newest spent first, so the oldest never is.
select pg_temp.as_user(6);
select lives_ok(format($$
  select public.apply_level_up(pg_temp.u('e10'),
    jsonb_build_object('level_record', %L::jsonb),
    jsonb_build_object('op', 'update', 'id', (select id from public.character_classes where party_member_id = pg_temp.u('e10')), 'levels', 2))
$$, pg_temp.entry(false) || '{"hp_gained": 7}'), 'a character holding levels spends one');
select is((select level from public.level_grants where id = (select id from e10_old)), 2::smallint, 'it is the oldest that is spent');
select is(pg_temp.unspent('e10'), 1, 'and the newer one is still held');
-- Bug caught: the record filed under the wrong ordinal, so undoing it (which reads the top level) finds nothing.
select is((select public.level_choices(pm) -> '2' ->> 'hp_gained' from public.party_members pm where pm.id = pg_temp.u('e10')), '7',
  'what the level gave is stored at the ordinal of the level it became');
select is((select count(*)::int from public.level_grants where party_member_id = pg_temp.u('e10') and record is not null), 2, 'beside the first level''s record');

-- Bug caught: an undone level lost for good, or keeping its record so the next level inherits the picks.
select lives_ok($$ select public.apply_de_level(pg_temp.u('e10'), 2) $$, 'the level is undone');
select is((select level is null and record is null and taken_back_at is null from public.level_grants where id = (select id from e10_old)), true,
  'it is given back unspent, with its record gone');
select is(pg_temp.unspent('e10'), 2, 'so both levels are held again');
select is(pg_temp.lvl('e10'), 3, 'and the character is still level 3');

-- ── A class that goes missing ───────────────────────────────────────────────

reset role;
delete from public.custom_classes where id = pg_temp.u('d11');
select private.review_party_member_content(pg_temp.u('e11'));
create temp table e11_flag on commit drop as
  select id from public.character_content_reviews where party_member_id = pg_temp.u('e11') and kind = 'class';
grant select on e11_flag to authenticated;
select is((select count(*)::int from e11_flag), 1, 'control: the class that is gone is flagged');
set local role authenticated;
select pg_temp.as_user(2);
select lives_ok($$ select public.remove_missing_character_content((select id from e11_flag)) $$, 'its player removes it');
reset role;
-- Bug caught: the level on record counted twice (once freed, once refunded), or the unrecorded ones lost.
select is(pg_temp.unspent('e11'), 3, 'its three levels come back unspent, none counted twice');
select is(pg_temp.rows('e11'), 3, 'in three grants');
select is(pg_temp.lvl('e11'), 3, 'so the character keeps its level');
set local role authenticated;

-- ── Nobody writes a level ───────────────────────────────────────────────────

-- Bug caught: a client writing its own levels (the old counter on the character, which anybody who could update it could raise).
select pg_temp.as_user(2);
select throws_ok($$ insert into public.level_grants (party_member_id, source) values (pg_temp.u('e01'), 'dm') $$, '42501', null, 'an owner cannot insert a level');
select throws_ok($$ update public.level_grants set level = null, record = null where party_member_id = pg_temp.u('e01') $$, '42501', null, 'cannot update one');
select throws_ok($$ delete from public.level_grants where party_member_id = pg_temp.u('e01') $$, '42501', null, 'nor delete one');
select pg_temp.as_user(1);
select throws_ok($$ insert into public.level_grants (party_member_id, source) values (pg_temp.u('e01'), 'dm') $$, '42501', null, 'the DM cannot insert one directly either');
select throws_ok($$ update public.level_grants set taken_back_at = now() where party_member_id = pg_temp.u('e02') $$, '42501', null, 'nor update');
select throws_ok($$ delete from public.level_grants where party_member_id = pg_temp.u('e02') $$, '42501', null, 'nor delete');
select isnt_empty($$ select 1 from public.level_grants where party_member_id = pg_temp.u('e02') $$, 'control: the DM reads them');

-- ── Who sees a level ────────────────────────────────────────────────────────

-- Bug caught: a policy that shows grants to everybody who may read the table, whoever the character belongs to.
select pg_temp.as_user(4);
select is_empty($$ select 1 from public.level_grants where party_member_id in (pg_temp.u('e01'), pg_temp.u('e03')) $$, 'a stranger sees no grants');
select pg_temp.as_user(3);
select is_empty($$ select 1 from public.level_grants where party_member_id = pg_temp.u('e03') $$, 'a player does not see the grants of a character in somebody else''s pool');
select pg_temp.as_user(6);
select isnt_empty($$ select 1 from public.level_grants where party_member_id = pg_temp.u('e03') $$, 'control: its owner sees them');
select is_empty($$ select 1 from public.level_grants where party_member_id = pg_temp.u('e01') $$, 'and not those of a character at a table she is not at');
select pg_temp.as_user(2);
select isnt_empty($$ select 1 from public.level_grants where party_member_id = pg_temp.u('e01') $$, 'a player sees the grants of a character she can see');

-- ── restore_level_grants ────────────────────────────────────────────────────

-- Bug caught: a restore writing another account's character, which replaces its levels.
select pg_temp.as_user(4);
select throws_ok($$ select public.restore_level_grants(pg_temp.u('e12'), '[]'::jsonb) $$, '42501', 'Not authorized', 'a stranger cannot restore a character''s levels');
select pg_temp.as_user(3);
select throws_ok($$ select public.restore_level_grants(pg_temp.u('e13'), '[]'::jsonb) $$, '42501', 'Not authorized', 'nor a player for a character that is another''s');
select pg_temp.as_user(2);
select throws_ok($$ select public.restore_level_grants(pg_temp.u('e13'), '[]'::jsonb) $$, '42501', 'Not authorized', 'nor the owner of a character at a table');
select is(pg_temp.rows('e12') + pg_temp.rows('e13'), 4, 'and the refusals deleted nothing');

select pg_temp.as_user(6);
select throws_ok($$ select public.restore_level_grants(pg_temp.u('e12'), '{}'::jsonb) $$, '22023', 'restore_level_grants: a list is required', 'a restore that is not a list is refused');
select is(pg_temp.rows('e12'), 2, 'and the levels are still there');
create temp table e12_before on commit drop as select id from public.level_grants where party_member_id = pg_temp.u('e12');
select lives_ok(format($$ select public.restore_level_grants(pg_temp.u('e12'), %L::jsonb) $$,
  jsonb_build_array(jsonb_build_object('source', 'start', 'level', 1, 'record', pg_temp.entry(true)),
                    jsonb_build_object('source', 'dm'), jsonb_build_object('source', 'dm'))),
  'the owner of a character in no campaign restores its levels');
-- Bug caught: the restored levels added to the ones the arrival gave, so a character comes back with both.
select is(pg_temp.rows('e12'), 3, 'they replace the ones it had');
select is((select count(*)::int from public.level_grants where id in (select id from e12_before)), 0, 'none of the old rows is left');
select is(pg_temp.unspent('e12'), 2, 'and what was unspent in the backup is unspent');
select is((select public.level_choices(pm) -> '1' ->> 'is_new_class' from public.party_members pm where pm.id = pg_temp.u('e12')), 'true', 'with the record of the spent level');
select pg_temp.as_user(1);
select lives_ok($$ select public.restore_level_grants(pg_temp.u('e13'), '[{"source": "dm"}]'::jsonb) $$, 'the DM restores the levels of a character at the table');
select is(pg_temp.sources('e13'), 'dm:1', 'which takes the backup''s');

select * from finish();
rollback;
