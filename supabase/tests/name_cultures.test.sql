begin;

create extension if not exists pgtap with schema extensions;
select plan(54);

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


-- ── The integrity checks themselves (supabase/checks/content_integrity.sql) ──────────────────────────────────────
-- The check file runs against production, where pgTAP cannot reach it, so its name-culture branches are copied here
-- verbatim (scripts/names/build-migration.test.ts holds each one equal to the file). Each case plants one dangling
-- reference and asserts that its branch counts more rows than it did before: a branch that counts nothing, or the
-- wrong thing, stays at its baseline and fails here.
create function pg_temp.nc_checks() returns table (label text, n bigint) language sql as $chk$
  select null::text, null::bigint where false
  union all select 'locations.name_culture_id (library id) -> library_roll_tables',
    (select count(*) from locations x
       where x.name_culture_id is not null
         and x.name_culture_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  union all select 'locations.name_culture_id (uuid) -> roll_tables',
    (select count(*) from locations x
       where x.name_culture_id ~ '^[0-9a-f]{8}-'
         and not exists (select 1 from roll_tables s where s.id::text = x.name_culture_id))
  union all select 'factions.name_culture_id (library id) -> library_roll_tables',
    (select count(*) from factions x
       where x.name_culture_id is not null
         and x.name_culture_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  union all select 'factions.name_culture_id (uuid) -> roll_tables',
    (select count(*) from factions x
       where x.name_culture_id ~ '^[0-9a-f]{8}-'
         and not exists (select 1 from roll_tables s where s.id::text = x.name_culture_id))
  union all select 'species.name_culture_id (library id) -> library_roll_tables',
    (select count(*) from species x
       where x.name_culture_id is not null
         and x.name_culture_id !~ '^[0-9a-f]{8}-'
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  union all select 'species.name_culture_id (uuid) -> roll_tables',
    (select count(*) from species x
       where x.name_culture_id ~ '^[0-9a-f]{8}-'
         and not exists (select 1 from roll_tables s where s.id::text = x.name_culture_id))
  union all select 'library_species.name_culture_id -> library_roll_tables',
    (select count(*) from library_species x
       where x.name_culture_id is not null
         and not exists (select 1 from library_roll_tables s where s.id = x.name_culture_id))
  -- A culture's every entry names its slot and its concept; the engine draws parts by slot.
  union all select 'library_roll_tables (name culture) entries without slot or concept',
    (select count(*) from library_roll_tables lt
       cross join lateral jsonb_array_elements(
         case when jsonb_typeof(lt.entries) = 'array' then lt.entries else '[]'::jsonb end) as e
       where lt.name_patterns is not null
         and (e->>'slot' is distinct from 'start' and e->>'slot' is distinct from 'end'
              or coalesce(e->>'concept', '') = ''))
$chk$;
create temp table nc_before as select * from pg_temp.nc_checks();
select is((select count(*)::int from nc_before), 8, 'the check file has eight name-culture branches (library id and uuid on three tables, library species, entries)');

insert into public.locations (id, user_id, campaign_id, name, name_culture_id) values
  ('c0170000-0000-4000-8000-000000000030', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Dangling lib place', 'nc_nowhere'),
  ('c0170000-0000-4000-8000-000000000031', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Dangling uuid place', 'c0170000-0000-4000-8000-0000000000ee');
insert into public.factions (id, user_id, campaign_id, name, name_culture_id) values
  ('c0170000-0000-4000-8000-000000000032', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Dangling lib faction', 'nc_nowhere'),
  ('c0170000-0000-4000-8000-000000000033', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Dangling uuid faction', 'c0170000-0000-4000-8000-0000000000ee');
insert into public.species (id, user_id, campaign_id, name, name_culture_id) values
  ('c0170000-0000-4000-8000-000000000034', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Dangling lib species', 'nc_nowhere'),
  ('c0170000-0000-4000-8000-000000000035', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Dangling uuid species', 'c0170000-0000-4000-8000-0000000000ee');
insert into public.library_species (id, name, ruleset, speed, source_document_key, source_record_key, name_culture_id)
values ('nc_test_species', 'Test Species', '2014', '{"walk": 30}'::jsonb, 'nc-test', 'nc-test', 'nc_nowhere');
insert into public.library_roll_tables (id, name, dice, entries, source, name_patterns)
values ('nc_test_noconcept', 'Bad parts', null, '[{"label":"gull","slot":"start","weight":1}]', 'grimoire-dungeon-craft', array['family']);

select ok((select n from pg_temp.nc_checks() where label = 'locations.name_culture_id (library id) -> library_roll_tables')
        > (select n from nc_before where label = 'locations.name_culture_id (library id) -> library_roll_tables'), 'a place pinning a library culture that is not there is counted');
select ok((select n from pg_temp.nc_checks() where label = 'locations.name_culture_id (uuid) -> roll_tables')
        > (select n from nc_before where label = 'locations.name_culture_id (uuid) -> roll_tables'), 'a place pinning a campaign table that is not there is counted');
select ok((select n from pg_temp.nc_checks() where label = 'factions.name_culture_id (library id) -> library_roll_tables')
        > (select n from nc_before where label = 'factions.name_culture_id (library id) -> library_roll_tables'), 'a faction pinning a library culture that is not there is counted');
select ok((select n from pg_temp.nc_checks() where label = 'factions.name_culture_id (uuid) -> roll_tables')
        > (select n from nc_before where label = 'factions.name_culture_id (uuid) -> roll_tables'), 'a faction pinning a campaign table that is not there is counted');
select ok((select n from pg_temp.nc_checks() where label = 'species.name_culture_id (library id) -> library_roll_tables')
        > (select n from nc_before where label = 'species.name_culture_id (library id) -> library_roll_tables'), 'a species pinning a library culture that is not there is counted');
select ok((select n from pg_temp.nc_checks() where label = 'species.name_culture_id (uuid) -> roll_tables')
        > (select n from nc_before where label = 'species.name_culture_id (uuid) -> roll_tables'), 'a species pinning a campaign table that is not there is counted');
select ok((select n from pg_temp.nc_checks() where label = 'library_species.name_culture_id -> library_roll_tables')
        > (select n from nc_before where label = 'library_species.name_culture_id -> library_roll_tables'), 'a library species pinning a culture that is not there is counted');
select ok((select n from pg_temp.nc_checks() where label = 'library_roll_tables (name culture) entries without slot or concept')
        > (select n from nc_before where label = 'library_roll_tables (name culture) entries without slot or concept'), 'a library culture entry without a concept is counted');

-- The library-species check is not vacuous: rows exist, one of them pins a culture, and the branch counts nothing for a good pin.
update public.library_species set name_culture_id = 'grimoire_names_coastal' where id = 'nc_test_species';
select cmp_ok((select count(*)::int from public.library_species), '>', 0, 'library_species has rows (the fixture, when the database is empty)');
select cmp_ok((select count(*)::int from public.library_species where name_culture_id is not null), '>', 0, 'at least one library species pins a culture');
select is((select n from pg_temp.nc_checks() where label = 'library_species.name_culture_id -> library_roll_tables'),
          (select n from nc_before where label = 'library_species.name_culture_id -> library_roll_tables'), 'a good library pin adds nothing to the check');

-- ── The prune (scripts/names/build-migration.mjs pruneSql, held equal to this text by its test) ─────────────────────
insert into public.library_species (id, name, ruleset, speed, source_document_key, source_record_key, name_culture_id)
values ('nc_prune_species', 'Prune Species', '2014', '{"walk": 30}'::jsonb, 'nc-test', 'nc-prune', 'nc_prune_gone');
update public.locations set name_culture_id = 'nc_prune_gone' where id = 'c0170000-0000-4000-8000-000000000030';
update public.factions set name_culture_id = 'nc_prune_gone' where id = 'c0170000-0000-4000-8000-000000000032';
update public.species set name_culture_id = 'nc_prune_gone' where id = 'c0170000-0000-4000-8000-000000000034';
update public.locations set name_culture_id = 'nc_kept' where id = 'c0170000-0000-4000-8000-000000000031';
insert into public.roll_tables (id, user_id, campaign_id, name, dice, entries) values
  ('c0170000-0000-4000-8000-000000000060', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000010', 'Mentions', null,
   '[{"label":"A {{table:nc_prune_gone}} and {{table:nc_prune_gone}} and {{table:nc_kept}}","weight":1},{"label":"plain","weight":1},{"weight":2}]');

-- Nothing points at a culture that is going: its pins are cleared, and a {{table:<id>}} token becomes the engine's own "(missing table)".
update public.library_species set name_culture_id = null where name_culture_id in (select 'nc_prune_gone'::text);
update public.species set name_culture_id = null where name_culture_id in (select 'nc_prune_gone'::text);
update public.locations set name_culture_id = null where name_culture_id in (select 'nc_prune_gone'::text);
update public.factions set name_culture_id = null where name_culture_id in (select 'nc_prune_gone'::text);
do $prune$
declare r record;
begin
  for r in select t.id from (select 'nc_prune_gone'::text) as t(id) loop
    update public.roll_tables rt set entries = (
      select jsonb_agg(
        case when jsonb_typeof(x.e -> 'label') = 'string'
             then jsonb_set(x.e, '{label}', to_jsonb(replace(x.e ->> 'label', '{{table:' || r.id || '}}', '(missing table)')))
             else x.e end order by x.ord)
        from jsonb_array_elements(rt.entries) with ordinality as x(e, ord))
     where jsonb_typeof(rt.entries) = 'array' and rt.entries::text like '%{{table:' || r.id || '}}%';
  end loop;
end $prune$;

select is((select name_culture_id from public.library_species where id = 'nc_prune_species'), null, 'the prune clears a library species that pinned the removed culture');
select is((select name_culture_id from public.species where id = 'c0170000-0000-4000-8000-000000000034'), null, 'the prune clears a campaign species that pinned it');
select is((select name_culture_id from public.locations where id = 'c0170000-0000-4000-8000-000000000030'), null, 'the prune clears a place that pinned it');
select is((select name_culture_id from public.factions where id = 'c0170000-0000-4000-8000-000000000032'), null, 'the prune clears a faction that pinned it');
select is((select name_culture_id from public.locations where id = 'c0170000-0000-4000-8000-000000000031'), 'nc_kept', 'the prune leaves a pin on another culture alone');
select is((select entries -> 0 ->> 'label' from public.roll_tables where id = 'c0170000-0000-4000-8000-000000000060'),
          'A (missing table) and (missing table) and {{table:nc_kept}}', 'the prune turns every token of the removed table into the engine''s own "(missing table)", and keeps another table''s token');
select is((select entries -> 1 ->> 'label' from public.roll_tables where id = 'c0170000-0000-4000-8000-000000000060'), 'plain', 'an entry without a token is untouched');
select is((select jsonb_array_length(entries) from public.roll_tables where id = 'c0170000-0000-4000-8000-000000000060'), 3, 'no entry is lost, including one without a label');

-- ── A player never reads the pin ─────────────────────────────────────────────────────────────────────────────────
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
values ('c0170000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nc-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb);
insert into public.party_members (id, user_id, owner_user_id, campaign_id, name, ruleset)
values ('c0170000-0000-4000-8000-000000000040', 'c0170000-0000-4000-8000-000000000002', 'c0170000-0000-4000-8000-000000000002', 'c0170000-0000-4000-8000-000000000010', 'Ada', '2014');
insert into public.campaign_members (campaign_id, user_id, role, display_name, party_member_id)
values ('c0170000-0000-4000-8000-000000000010', 'c0170000-0000-4000-8000-000000000002', 'player', 'Ada', 'c0170000-0000-4000-8000-000000000040')
on conflict (campaign_id, user_id) do update set role = excluded.role, party_member_id = excluded.party_member_id;
update public.locations set audience = 'party', name_culture_id = 'grimoire_names_coastal' where id = 'c0170000-0000-4000-8000-000000000020';
update public.factions set audience = 'party', name_culture_id = 'grimoire_names_coastal' where id = 'c0170000-0000-4000-8000-000000000021';
select is((select name_culture_id from public.locations where id = 'c0170000-0000-4000-8000-000000000020'), 'grimoire_names_coastal', 'the DM''s place carries its pin');
select is((select name_culture_id from public.factions where id = 'c0170000-0000-4000-8000-000000000021'), 'grimoire_names_coastal', 'the DM''s faction carries its pin');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0170000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select name from public.get_player_visible_locations('c0170000-0000-4000-8000-000000000010') where id = 'c0170000-0000-4000-8000-000000000020'), 'Harbour', 'the player is shown the place (so the null below is the projection, not a row they cannot see)');
select is((select name_culture_id from public.get_player_visible_locations('c0170000-0000-4000-8000-000000000010') where id = 'c0170000-0000-4000-8000-000000000020'), null, 'get_player_visible_locations gives a player no name culture');
select is((select name from public.get_player_visible_factions('c0170000-0000-4000-8000-000000000010') where id = 'c0170000-0000-4000-8000-000000000021'), 'Guild', 'the player is shown the faction');
select is((select name_culture_id from public.get_player_visible_factions('c0170000-0000-4000-8000-000000000010') where id = 'c0170000-0000-4000-8000-000000000021'), null, 'get_player_visible_factions gives a player no name culture');
reset role;

-- ── The demo copy (private.copy_demo_template) ───────────────────────────────────────────────────────────────────
insert into public.campaigns (id, user_id, name, game_system)
values ('c0170000-0000-4000-8000-000000000050', 'c0170000-0000-4000-8000-000000000001', 'Template', 'dnd5e-2014');
insert into public.roll_tables (id, user_id, campaign_id, name, dice, entries, name_patterns)
values ('c0170000-0000-4000-8000-000000000051', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000050', 'Template culture', null, '[]', array['family']);
insert into public.locations (id, user_id, campaign_id, name, name_culture_id) values ('c0170000-0000-4000-8000-000000000052', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000050', 'Tplace', 'c0170000-0000-4000-8000-000000000051');
insert into public.factions (id, user_id, campaign_id, name, name_culture_id) values ('c0170000-0000-4000-8000-000000000053', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000050', 'Tfaction', 'grimoire_names_coastal');
insert into public.species (id, user_id, campaign_id, name, name_culture_id) values ('c0170000-0000-4000-8000-000000000054', 'c0170000-0000-4000-8000-000000000001', 'c0170000-0000-4000-8000-000000000050', 'Tspecies', 'c0170000-0000-4000-8000-000000000051');
select lives_ok($$select private.copy_demo_template('c0170000-0000-4000-8000-000000000050', 'c0170000-0000-4000-8000-000000000002', 'v1')$$,
  'a template whose pins are a table it carries, or a library culture, copies');
select is((select l.name_culture_id from public.locations l where l.name = 'Tplace' and l.campaign_id <> 'c0170000-0000-4000-8000-000000000050'),
          (select r.id::text from public.roll_tables r where r.name = 'Template culture' and r.campaign_id <> 'c0170000-0000-4000-8000-000000000050'),
          'the copy''s pin follows the copied table, not the template''s');
select is((select f.name_culture_id from public.factions f where f.name = 'Tfaction' and f.campaign_id <> 'c0170000-0000-4000-8000-000000000050'), 'grimoire_names_coastal', 'a library pin is copied as it is');
-- One demo per account: clear the first copy before the next.
delete from public.campaigns where user_id = 'c0170000-0000-4000-8000-000000000002' and demo_source = 'v1';
update public.locations set name_culture_id = 'c0170000-0000-4000-8000-0000000000ee' where id = 'c0170000-0000-4000-8000-000000000052';
select throws_ok($$select private.copy_demo_template('c0170000-0000-4000-8000-000000000050', 'c0170000-0000-4000-8000-000000000002', 'v1')$$, 'P0001', 'The demo template pins a name culture outside itself (locations)',
  'a place pinning a campaign table outside the template refuses the copy');
update public.locations set name_culture_id = 'c0170000-0000-4000-8000-000000000051' where id = 'c0170000-0000-4000-8000-000000000052';
update public.factions set name_culture_id = 'c0170000-0000-4000-8000-000000000051' where id = 'c0170000-0000-4000-8000-000000000053';
select lives_ok($$select private.copy_demo_template('c0170000-0000-4000-8000-000000000050', 'c0170000-0000-4000-8000-000000000002', 'v1')$$, 'a faction pinning a table the template carries copies');
update public.factions set name_culture_id = 'c0170000-0000-4000-8000-0000000000ee' where id = 'c0170000-0000-4000-8000-000000000053';
select throws_ok($$select private.copy_demo_template('c0170000-0000-4000-8000-000000000050', 'c0170000-0000-4000-8000-000000000002', 'v1')$$, 'P0001', 'The demo template pins a name culture outside itself (factions)',
  'a faction pinning a campaign table outside the template refuses the copy');
update public.factions set name_culture_id = 'grimoire_names_coastal' where id = 'c0170000-0000-4000-8000-000000000053';
update public.species set name_culture_id = 'c0170000-0000-4000-8000-0000000000ee' where id = 'c0170000-0000-4000-8000-000000000054';
select throws_ok($$select private.copy_demo_template('c0170000-0000-4000-8000-000000000050', 'c0170000-0000-4000-8000-000000000002', 'v1')$$, 'P0001', 'The demo template pins a name culture outside itself (species)',
  'a species pinning a campaign table outside the template refuses the copy');

select * from finish();
rollback;
