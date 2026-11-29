-- #1291 wave 2: a character's level is its class rows plus its unspent levels (20261129133358).
--
--   public.level(pm)   the class rows' levels plus party_members.unspent_levels; nothing stores the sum
--   apply_level_up     spends an unspent level if the character holds one (its level stays), else adds one;
--                      every class starts at level one, the first included; never past 20; the client's
--                      `level` key is ignored
--   apply_de_level     takes a class level away, and with it the character's level
--   set_character_down snapshots the derived level
--
--   1 Ann  owns e1 (2024 Fighter 3, 2 unspent), e2 (classless, 2 unspent), e3 (Fighter 20)

begin;

create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('91291000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'levels-1@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

-- set_character_down needs a table; Ann runs her own.
insert into public.campaigns (id, user_id, name, game_system) values
  ('91291000-0000-4000-8000-0000000000c1', '91291000-0000-4000-8000-000000000001', 'Ann''s table', 'dnd5e-2024');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('91291000-0000-4000-8000-0000000000c1', '91291000-0000-4000-8000-000000000001', 'dm', 'Ann')
on conflict (campaign_id, user_id) do update set role = excluded.role;

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset, max_hp, current_hp, unspent_levels) values
  ('91291000-0000-4000-8000-0000000000e1', '91291000-0000-4000-8000-000000000001', '91291000-0000-4000-8000-000000000001',
   '91291000-0000-4000-8000-0000000000c1', 'Ann''s Fighter', '2024', 20, 20, 2),
  ('91291000-0000-4000-8000-0000000000e2', '91291000-0000-4000-8000-000000000001', '91291000-0000-4000-8000-000000000001',
   null, 'Ann''s Wanderer', '2024', 10, 10, 2),
  ('91291000-0000-4000-8000-0000000000e3', '91291000-0000-4000-8000-000000000001', '91291000-0000-4000-8000-000000000001',
   null, 'Ann''s Veteran', '2024', 200, 200, 0);
insert into public.character_classes (id, party_member_id, class_name, levels, is_primary, class_definition_id, class_definition_kind)
select v.id::uuid, v.pm::uuid, 'Fighter', v.lvl, true, sc.id, 'system'
  from (values ('91291000-0000-4000-8000-0000000000a1', '91291000-0000-4000-8000-0000000000e1', 3),
               ('91291000-0000-4000-8000-0000000000a3', '91291000-0000-4000-8000-0000000000e3', 20)) as v(id, pm, lvl)
  join public.system_classes sc on sc.ruleset = '2024' and sc.class_name = 'Fighter';

create function pg_temp.lvl(p_suffix text) returns integer language sql security definer as $$
  select public.level(pm) from public.party_members pm where pm.id = ('91291000-0000-4000-8000-0000000000' || p_suffix)::uuid;
$$;
create function pg_temp.unspent(p_suffix text) returns integer language sql security definer as $$
  select unspent_levels from public.party_members where id = ('91291000-0000-4000-8000-0000000000' || p_suffix)::uuid;
$$;
create function pg_temp.class_levels(p_suffix text) returns integer language sql security definer as $$
  select coalesce(sum(levels), 0)::integer from public.character_classes
   where party_member_id = ('91291000-0000-4000-8000-0000000000' || p_suffix)::uuid;
$$;

-- ── The level is derived ─────────────────────────────────────────────────────
-- Bug caught: the level read from the class rows alone, so a character holding unspent levels reads too low.
select is(pg_temp.lvl('e1'), 5, 'Fighter 3 holding 2 unspent levels is level 5');
-- Bug caught: a classless character reading as level 0 (or null) because it has no class rows.
select is(pg_temp.lvl('e2'), 2, 'a classless character holding 2 levels is level 2');
select hasnt_column('public', 'party_members', 'level', 'party_members.level is gone: the level is stored nowhere');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91291000-0000-4000-8000-000000000001","role":"authenticated"}', true);

-- ── Spending an unspent level ────────────────────────────────────────────────
-- The client's `level` key is sent and ignored: the server says what the level is.
select lives_ok($$
  select public.apply_level_up('91291000-0000-4000-8000-0000000000e1', '{"level": 99}'::jsonb,
    jsonb_build_object('op', 'update', 'id', '91291000-0000-4000-8000-0000000000a1', 'levels', 4))
$$, 'Fighter 3 with unspent levels levels up, whatever level the client claims');
-- Bug caught: a level-up with an unspent level adding a level instead of spending one.
select is(pg_temp.unspent('e1'), 1, 'one unspent level was spent');
select is(pg_temp.lvl('e1'), 5, 'so the character is still level 5');
select is(pg_temp.class_levels('e1'), 4, 'and Fighter is level 4');

-- ── A classless character spends its levels one at a time ────────────────────
-- Bug caught: the first class taking the character's whole level in one pass (Fighter 2 from a classless level 2).
select throws_ok($$
  select public.apply_level_up('91291000-0000-4000-8000-0000000000e2', '{}'::jsonb,
    jsonb_build_object('op', 'add', 'class_name', 'Fighter', 'levels', 2, 'is_primary', true, 'class_definition_kind', 'system',
      'class_definition_id', (select id from public.system_classes where ruleset = '2024' and class_name = 'Fighter')))
$$, 'P0001', 'apply_level_up: a new class starts at level one', 'a first class cannot start above level one');
select lives_ok($$
  select public.apply_level_up('91291000-0000-4000-8000-0000000000e2',
    '{"saving_throw_proficiencies": ["str", "con"]}'::jsonb,
    jsonb_build_object('op', 'add', 'class_name', 'Fighter', 'levels', 1, 'is_primary', true, 'class_definition_kind', 'system',
      'class_definition_id', (select id from public.system_classes where ruleset = '2024' and class_name = 'Fighter')))
$$, 'a classless character takes its first class at level one');
-- #1309. Bug caught: the level that opened a first class wrote no saving throws, so a character who took its class
-- by levelling up never had the class's saves.
reset role;
select is((select saving_throw_proficiencies from public.party_members where id = '91291000-0000-4000-8000-0000000000e2'),
  array['str', 'con']::text[], 'the first class''s saving throws reach the character');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91291000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(pg_temp.lvl('e2'), 2, 'spending a held level: the character is still level 2');
select is(pg_temp.unspent('e2'), 1, 'with one level left to spend');

-- ── Adding a level when none is held ─────────────────────────────────────────
-- Bug caught: level 21. With nothing unspent a level-up adds a level, and 20 is the last.
select throws_ok($$
  select public.apply_level_up('91291000-0000-4000-8000-0000000000e3', '{}'::jsonb,
    jsonb_build_object('op', 'update', 'id', '91291000-0000-4000-8000-0000000000a3', 'levels', 21))
$$, 'P0001', 'apply_level_up: a character cannot pass level 20', 'a level-20 character holding nothing cannot level up');
-- Bug caught: the cap skipped whenever a level is held, so a row already past 20 (older data; the commit-time cap has
-- not run on it yet, as here, where it is deferred) spends its held level and takes a class to 21.
update public.party_members set unspent_levels = 1 where id = '91291000-0000-4000-8000-0000000000e3';
select throws_ok($$
  select public.apply_level_up('91291000-0000-4000-8000-0000000000e3', '{}'::jsonb,
    jsonb_build_object('op', 'update', 'id', '91291000-0000-4000-8000-0000000000a3', 'levels', 21))
$$, 'P0001', 'apply_level_up: a character cannot pass level 20', 'a character already past 20 cannot spend a held level');
update public.party_members set unspent_levels = 0 where id = '91291000-0000-4000-8000-0000000000e3';

-- ── Nothing passes level 20 ─────────────────────────────────────────────────
-- The owner may write unspent_levels directly (level at will), but not past 20 in total. The cap is checked at
-- commit; immediate here so the test sees it.
set constraints all immediate;
-- Bug caught: Fighter 20 holding unspent levels on top, a level-21-plus character the old 1..20 column refused.
select throws_ok($$
  update public.party_members set unspent_levels = 1 where id = '91291000-0000-4000-8000-0000000000e3'
$$, '23514', null, 'a level-20 character cannot be given an unspent level');
select lives_ok($$
  update public.party_members set unspent_levels = 3 where id = '91291000-0000-4000-8000-0000000000e2'
$$, 'a classless level 2 may hold up to 20');
set constraints all deferred;

-- ── De-level ─────────────────────────────────────────────────────────────────
-- The top spent level is on record, as a level-up writes it; the de-level takes back what the record names.
reset role;
update public.party_members pm set level_choices = jsonb_build_object(
  (select sum(levels) from public.character_classes where party_member_id = pm.id)::text,
  jsonb_build_object('class_name', 'Fighter',
    'class_definition_id', (select id::text from public.system_classes where ruleset = '2024' and class_name = 'Fighter'),
    'is_new_class', false, 'hp_gained', 0))
 where id = '91291000-0000-4000-8000-0000000000e1';
set local role authenticated;
select lives_ok($$ select public.apply_de_level('91291000-0000-4000-8000-0000000000e1', (select sum(levels)::int from public.character_classes where party_member_id = '91291000-0000-4000-8000-0000000000e1')) $$,
  'de-level takes a Fighter level away, from the level''s record');
-- Bug caught: a de-level refunding the level as unspent instead of taking it away.
select is(pg_temp.lvl('e1'), 4, 'the character drops to level 4');
select is(pg_temp.unspent('e1'), 1, 'its unspent level untouched');

-- ── The memorial snapshots the derived level ─────────────────────────────────
select public.set_character_down('91291000-0000-4000-8000-0000000000e1', 'retired', null, null, null, null, null);
reset role;
-- Bug caught: the memorial recording the class rows' sum (3) or nothing, now that no column holds the level.
select is((select level from public.character_memorials where party_member_id = '91291000-0000-4000-8000-0000000000e1'), 4,
  'the memorial records the character''s level, unspent levels included');

select * from finish();
rollback;
