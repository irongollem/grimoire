begin;

create extension if not exists pgtap with schema extensions;
select plan(21);

-- Name cultures (#1449): a culture is a roll table with name_patterns; a place, faction or species pins one by
-- name_culture_id. The check must refuse a culture that could not build a name, and the library book must be whole.

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('c0170000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nc-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

-- ── The check, on the campaign's table ──────────────────────────────────────────────────────────────────────────
select lives_ok($$insert into public.roll_tables (user_id, name, dice, entries, name_patterns)
  values ('c0170000-0000-4000-8000-000000000001', 'Ok', null, '[]', array['family','given_short'])$$,
  'a weighted table with known patterns is a culture');
select lives_ok($$insert into public.roll_tables (user_id, name, dice, entries, name_patterns)
  values ('c0170000-0000-4000-8000-000000000001', 'Plain', '1d6', '[]', null)$$,
  'a null name_patterns is an ordinary table, die and all (the check would refuse every existing table otherwise)');
select throws_ok($$insert into public.roll_tables (user_id, name, dice, entries, name_patterns)
  values ('c0170000-0000-4000-8000-000000000001', 'Bad', null, '[]', '{}')$$,
  '23514', null, 'an empty pattern list is refused (a culture that builds nothing)');
select throws_ok($$insert into public.roll_tables (user_id, name, dice, entries, name_patterns)
  values ('c0170000-0000-4000-8000-000000000001', 'Bad', null, '[]', array['family','surname'])$$,
  '23514', null, 'an unknown pattern id is refused');
select throws_ok($$insert into public.roll_tables (user_id, name, dice, entries, name_patterns)
  values ('c0170000-0000-4000-8000-000000000001', 'Bad', '1d6', '[]', array['family'])$$,
  '23514', null, 'a culture with a die is refused (it is rolled by weights)');
select throws_ok($$insert into public.roll_tables (user_id, name, dice, entries, name_patterns)
  values ('c0170000-0000-4000-8000-000000000001', 'Bad', null, '[]', array['family', null])$$,
  '23514', null, 'a null among the patterns is refused (null <@ list is not true)');

-- ── The same check, on the library table ─────────────────────────────────────────────────────────────────────────
select lives_ok($$insert into public.library_roll_tables (id, name, dice, entries, source, name_patterns)
  values ('nc_test_ok', 'Ok', null, '[]', 'grimoire-dungeon-craft', array['compound_given_house'])$$,
  'a library culture with a known pattern is accepted');
select throws_ok($$insert into public.library_roll_tables (id, name, dice, entries, source, name_patterns)
  values ('nc_test_empty', 'Bad', null, '[]', 'grimoire-dungeon-craft', '{}')$$,
  '23514', null, 'an empty pattern list is refused on the library table too');
select throws_ok($$insert into public.library_roll_tables (id, name, dice, entries, source, name_patterns)
  values ('nc_test_unknown', 'Bad', null, '[]', 'grimoire-dungeon-craft', array['nickname'])$$,
  '23514', null, 'an unknown pattern id is refused on the library table too');
select throws_ok($$insert into public.library_roll_tables (id, name, dice, entries, source, name_patterns)
  values ('nc_test_die', 'Bad', '1d8', '[]', 'grimoire-dungeon-craft', array['family'])$$,
  '23514', null, 'a library culture with a die is refused');

-- ── The four pins ────────────────────────────────────────────────────────────────────────────────────────────────
select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'public' and column_name = 'name_culture_id' and data_type = 'text' and is_nullable = 'YES'
      and table_name in ('locations', 'factions', 'species', 'library_species')),
  4, 'locations, factions, species and library_species each have a nullable text name_culture_id (a uuid or a library id fits)');

insert into public.campaigns (id, user_id, name, game_system)
values ('c0170000-0000-4000-8000-000000000010', 'c0170000-0000-4000-8000-000000000001', 'Names', 'dnd5e-2014');
select lives_ok($$insert into public.locations (id, user_id, campaign_id, name, name_culture_id)
  values ('c0170000-0000-4000-8000-000000000020', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Harbour', 'c0170000-0000-4000-8000-000000000099')$$,
  'a place can pin a campaign table by uuid string');
select lives_ok($$insert into public.factions (id, user_id, campaign_id, name, name_culture_id)
  values ('c0170000-0000-4000-8000-000000000021', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Guild', 'grimoire_names_coastal')$$,
  'a faction can pin a library culture by id');

-- ── The book ─────────────────────────────────────────────────────────────────────────────────────────────────────
select is((select publisher from public.content_sources where key = 'grimoire-names'), 'Dungeon Grimoire',
  'the Grimoire Names book exists, published by Dungeon Grimoire');
select is((select count(*)::int from public.campaign_enabled_sources where source_slug = 'grimoire-names'), 0,
  'no campaign has the book on by default (it is opt-in, not in enable_default_sources)');
select is(
  (select count(*)::int from public.library_roll_tables where source = 'grimoire-names' and id like 'grimoire\_names\_%' and name_patterns is not null),
  11, 'the book holds its eleven cultures');
select is(
  (select count(*)::int from public.library_roll_tables lt
     cross join lateral jsonb_array_elements(lt.entries) e
    where lt.source = 'grimoire-names' and lt.name_patterns is not null
      and (e->>'slot' not in ('start', 'end') or coalesce(e->>'concept', '') = '' or coalesce(e->>'label', '') = '')),
  0, 'every part of every library culture has its text, a slot and a concept');
select is(
  (select count(*)::int from public.library_roll_tables lt
    where lt.source = 'grimoire-names'
      and not (exists (select 1 from jsonb_array_elements(lt.entries) e where e->>'slot' = 'start')
               and exists (select 1 from jsonb_array_elements(lt.entries) e where e->>'slot' = 'end'))),
  0, 'every library culture has both starts and ends (its compound patterns need both)');
select is(
  (select count(*)::int from public.library_species s
    where s.name_culture_id is not null
      and not exists (select 1 from public.library_roll_tables t where t.id = s.name_culture_id and t.name_patterns is not null)),
  0, 'a library species that names a culture names one that exists and is a culture');
select ok(
  exists (select 1 from public.get_library_dungeon_craft_sources() where source = 'grimoire-names' and count = 11),
  'the Dungeon Craft books picker lists Grimoire Names with its eleven tables');
select ok(
  not exists (select 1 from public.library_species where name in ('Human', 'Half-Elf', 'Half-Orc') and name_culture_id is not null),
  'human, half-elf and half-orc name no culture (the engine falls to the human grid)');

select * from finish();
rollback;
