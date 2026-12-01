-- Epic #943 wave 5: a character's class has one shape (20261003105148).
--
-- What is held here:
--
--   pinned rows   every class row names its definition; a subclass is a
--                 definition too
--   no mirror     party_members has no class or subclass column: the class rows
--                 are the only place a class lives, and nothing copies them
--   classless     a character with no class rows has no class, and that is valid
--
--   1 Dana  DM of c1 (2014)        2 Pia  plays at c1

begin;

create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
select ('94600000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'one-class-model-' || n || '@example.invalid', '', '{}'::jsonb, '{}'::jsonb
from generate_series(1, 2) as n;

insert into public.campaigns (id, user_id, name, game_system) values
  ('94600000-0000-4000-8000-0000000000c1', '94600000-0000-4000-8000-000000000001', 'Dana''s table', 'dnd5e-2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name) values
  ('94600000-0000-4000-8000-0000000000c1', '94600000-0000-4000-8000-000000000001', 'dm', 'Dana'),
  ('94600000-0000-4000-8000-0000000000c1', '94600000-0000-4000-8000-000000000002', 'player', 'Pia')
on conflict (campaign_id, user_id) do update set role = excluded.role;

create function pg_temp.pm(p_suffix text) returns public.party_members language sql security definer as $$
  select * from public.party_members where id = ('94600000-0000-4000-8000-0000000000' || p_suffix)::uuid;
$$;
create function pg_temp.class_id(p_edition text, p_name text) returns uuid language sql as $$
  select id from public.system_classes where ruleset = p_edition and class_name = p_name;
$$;

-- ── Classless is a valid state ───────────────────────────────────────────────

insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values ('94600000-0000-4000-8000-0000000000e1', '94600000-0000-4000-8000-000000000002', '94600000-0000-4000-8000-000000000002',
        null, 'Typed', '2014');
select is(public.sorcerer_level(pg_temp.pm('e1')), 0,
  'a character with no class row has no sorcerer level');

-- ── Every class row is pinned ────────────────────────────────────────────────

select col_not_null('public', 'character_classes', 'class_definition_id', 'a class row always names its definition');
select col_not_null('public', 'character_classes', 'class_definition_kind', 'and which kind of definition it is');
select throws_ok($$
  insert into public.character_classes (party_member_id, class_name, levels, is_primary)
  values ('94600000-0000-4000-8000-0000000000e1', 'Sorcerer', 3, true)
$$, '23502', null, 'a class row with only a name is refused');
select throws_ok($$
  insert into public.character_classes (party_member_id, class_name, subclass_name, levels, is_primary, class_definition_id, class_definition_kind)
  values ('94600000-0000-4000-8000-0000000000e1', 'Sorcerer', 'Wild Magic', 3, true, pg_temp.class_id('2014', 'Sorcerer'), 'system')
$$, '23514', null, 'so is a subclass with only a name');

-- ── The class rows are the class ─────────────────────────────────────────────

insert into public.custom_subclasses (id, user_id, class_name, subclass_name) values
  ('94600000-0000-4000-8000-000000000091', '94600000-0000-4000-8000-000000000002', 'Sorcerer', 'Wild Magic');
insert into public.character_classes
  (id, party_member_id, class_name, subclass_name, levels, is_primary, sort_order, class_definition_id, class_definition_kind, subclass_definition_id)
values ('94600000-0000-4000-8000-0000000000f1', '94600000-0000-4000-8000-0000000000e1', 'Sorcerer', 'Wild Magic', 3, true, 0,
        pg_temp.class_id('2014', 'Sorcerer'), 'system', '94600000-0000-4000-8000-000000000091');
select is(public.sorcerer_level(pg_temp.pm('e1')), 3, 'and a Sorcerer by its class row has its sorcerer level');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"94600000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select isnt_empty($$
  update public.party_members set notes = 'edited'
   where id = '94600000-0000-4000-8000-0000000000e1' returning id
$$, 'control: its owner can still edit the character');
reset role;

-- A second class, written non-primary.
insert into public.character_classes
  (id, party_member_id, class_name, levels, is_primary, sort_order, class_definition_id, class_definition_kind)
values ('94600000-0000-4000-8000-0000000000f2', '94600000-0000-4000-8000-0000000000e1', 'Fighter', 1, false, 1,
        pg_temp.class_id('2014', 'Fighter'), 'system');
select is((select class_name from public.character_classes where party_member_id = '94600000-0000-4000-8000-0000000000e1' and is_primary),
  'Sorcerer', 'a second class does not displace the primary one');
update public.character_classes set is_primary = false where id = '94600000-0000-4000-8000-0000000000f1';
update public.character_classes set is_primary = true where id = '94600000-0000-4000-8000-0000000000f2';
select is((select class_name from public.character_classes where party_member_id = '94600000-0000-4000-8000-0000000000e1' and is_primary),
  'Fighter', 'making another class primary moves the primary flag to it');

-- Levelling down below the subclass level takes the subclass off: its name and
-- its definition together, or the pair check refuses the whole de-level.
-- The top spent level (4: Sorcerer 3 + Fighter 1, so the last is a Sorcerer level) is the one that chose the subclass.
insert into public.level_grants (party_member_id, source, level, record)
values ('94600000-0000-4000-8000-0000000000e1', 'start', 4, jsonb_build_object(
  'class_name', 'Sorcerer', 'class_definition_id', pg_temp.class_id('2014', 'Sorcerer')::text, 'is_new_class', false,
  'hp_gained', 0, 'subclass', 'Wild Magic'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"94600000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select lives_ok($$ select public.apply_de_level('94600000-0000-4000-8000-0000000000e1', (select sum(levels)::int from public.character_classes where party_member_id = '94600000-0000-4000-8000-0000000000e1')) $$, 'a de-level that clears a pinned subclass goes through');
reset role;
select is((select coalesce(subclass_name, '-') || ' / ' || coalesce(subclass_definition_id::text, '-') || ' / ' || levels
             from public.character_classes where id = '94600000-0000-4000-8000-0000000000f1'),
  '- / - / 2', 'and takes the subclass name and its definition off together');

delete from public.character_classes where id = '94600000-0000-4000-8000-0000000000f2';
select is((select string_agg(class_name, ',') from public.character_classes where party_member_id = '94600000-0000-4000-8000-0000000000e1'),
  'Sorcerer', 'losing a class leaves the one that remains');
delete from public.character_classes where party_member_id = '94600000-0000-4000-8000-0000000000e1';
select is((select count(*)::int from public.character_classes where party_member_id = '94600000-0000-4000-8000-0000000000e1'),
  0, 'and losing the last one leaves the character without a class');

-- ── The mirror is gone, and stays gone ─────────────────────────────────────

select hasnt_column('public', 'party_members', 'class', 'party_members has no class column: the class rows are the class');
select hasnt_column('public', 'party_members', 'subclass', 'nor a subclass column');
select hasnt_function('public', 'mirror_party_member_class', 'no function mirrors a class onto the character');
select hasnt_function('public', 'refresh_party_member_class_mirror', 'and none refreshes such a mirror from the class rows');
select hasnt_trigger('public', 'character_classes', 'character_classes_refresh_mirror', 'a change to the class rows writes nothing to the character');

select * from finish();
rollback;
