-- #911 wave 3a: a species' traits are feature rows carrying their rules; `traits`, `carries_as_larger` and
-- `natural_armor_ac` are gone (migration 20261130162333).
--
-- The migration's data step (a row per trait, Powerful Build's flag and the natural armour column as effects, a
-- homebrew species' rows owned like the species) ran once, against whatever the database held; it was exercised on
-- homebrew fixtures in a rolled-back transaction before it was written here, and cannot be re-run after the columns
-- it read are dropped. What can be held to account for good is what it leaves behind (the library's rows) and every
-- function that copies, moves, adopts or deletes a species: each must carry the rows its `features` map lists.

begin;

create extension if not exists pgtap with schema extensions;
select plan(36);

-- ── The shape ───────────────────────────────────────────────────────────────

select hasnt_column('public', 'library_species', 'traits', 'library_species no longer holds traits as prose');
select hasnt_column('public', 'species', 'traits', 'species no longer holds traits as prose');
select hasnt_column('public', 'library_species', 'natural_armor_ac', 'library_species no longer holds natural armour as a column');
select hasnt_column('public', 'species', 'natural_armor_ac', 'species no longer holds natural armour as a column');
select has_column('public', 'library_species', 'features', 'library_species lists its trait rows in a features map');
select has_column('public', 'species', 'features', 'species lists its trait rows in a features map');
select is(
  (select count(*)::int from public.library_species ls, jsonb_array_elements(coalesce(ls.subraces, '[]'::jsonb)) s
    where s ? 'traits' or not (s ? 'features')),
  0, 'no library subrace keeps traits as prose, and every one lists its features'
);

-- The kind is the marker of a dedicated feature: the four are accepted, nothing else is.
select lives_ok(
  $$ insert into public.class_features (name, kind) values ('Probe trait', 'species_trait'), ('Probe background', 'background_feature') $$,
  'a species trait and a background feature are rows of class_features'
);
select throws_ok(
  $$ insert into public.class_features (name, kind) values ('Probe', 'bogus') $$,
  '23514', null, 'any other kind is refused'
);

-- ── The library's rows ──────────────────────────────────────────────────────

select is(
  (select count(*)::int from public.library_species where features = '{}'::jsonb and exists (
     select 1 from public.class_features cf where cf.kind = 'species_trait' and cf.source_document_key = library_species.source_document_key
        and cf.source_record_key like library_species.source_record_key || '\_%')),
  0, 'every library species that has trait rows lists them'
);

create function pg_temp.library_trait(p_species text, p_ruleset text, p_trait text) returns public.class_features
language sql stable as $$
  select cf.*
    from public.library_species ls
    cross join lateral jsonb_array_elements_text(ls.features -> '1') as m(feature_id)
    join public.class_features cf on cf.id::text = m.feature_id
   where ls.name = p_species and ls.ruleset = p_ruleset and cf.name = p_trait;
$$;

select is(
  (select (pg_temp.library_trait('Firbolg', '2014', 'Giant''s Heft')).kind), 'species_trait',
  'a library trait is a row of kind species_trait, listed at level 1 of its species'
);
select is(
  (select (pg_temp.library_trait('Firbolg', '2014', 'Giant''s Heft')).user_id), null,
  'a library trait is official: it has no owner'
);
select is(
  (select (pg_temp.library_trait('Firbolg', '2014', 'Giant''s Heft')).source_record_key), 'grimoire_2014_firbolg_giant_s_heft',
  'a library trait is identified by its species'' record key and its own slug'
);
select is(
  (select (pg_temp.library_trait('Firbolg', '2014', 'Giant''s Heft')).mechanics -> 'passive'),
  '[{"kind":"size","purpose":"carry","steps":1}]'::jsonb,
  'Powerful Build''s carry effect sits on the row that was flagged, as a size effect'
);
select is(
  (select (pg_temp.library_trait('Loxodon', '2024', 'Heavy Frame')).mechanics -> 'passive' -> 0 ->> 'kind'), 'size',
  'a renamed trait (Heavy Frame) carries the effect: it was found by its flag, never by its name (#1288)'
);
select is(
  (select (pg_temp.library_trait('Firbolg', '2014', 'Tongue of Branch and Beast')).mechanics), '{}'::jsonb,
  'a trait that carried no rule has no mechanics'
);
select is(
  (select (pg_temp.library_trait('Lizardfolk', '2014', 'Scaled Hide')).mechanics -> 'passive' -> 0),
  '{"kind":"ac_base","label":"Scaled Hide","base":13,"add":[{"kind":"ability","ability":"dex"}],"allows_shield":true,"when":{"armor":"none"}}'::jsonb,
  'natural armour is an ac_base effect on the trait that states it, with the ability its words add and only while no armour is worn (#911 wave 5a)'
);
select is(
  (select (pg_temp.library_trait('Shellfolk', '2014', 'Carapace')).mechanics -> 'passive' -> 0 -> 'add'), '[]'::jsonb,
  'a base that ignores Dexterity adds nothing (the words say so)'
);
-- Senses the words state outright are effects (the migration's one prose read): the row's mechanics say how far it sees.
select is(
  (select (pg_temp.library_trait('Owlfolk', '2024', 'Moonlit Eyes')).mechanics -> 'passive'),
  '[{"kind":"sense","sense":"darkvision","feet":120}]'::jsonb,
  'a library trait whose words give Darkvision a range of 120 feet carries a darkvision effect of 120, under a name that does not say so'
);
select is(
  (select (pg_temp.library_trait('Shifter', '2014', 'Night Eyes')).mechanics -> 'passive'),
  '[{"kind":"sense","sense":"darkvision","feet":60}]'::jsonb,
  'and one that gives it 60 carries 60 (the engine''s resolveSenses reads exactly this)'
);
select is(
  (select count(*)::int
     from public.class_features cf
    where cf.kind = 'species_trait' and cf.user_id is null
      and cf.description ~* 'darkvision with a range of [0-9]+ feet'
      and not coalesce(cf.mechanics -> 'passive' @> '[{"kind":"sense","sense":"darkvision"}]', false)),
  0, 'no library trait that states a darkvision range was left without the effect'
);
-- A trait named for the sense states its range without saying the word in the 2014 SRD ("You can see in dim light within 60
-- feet..."); the migration reads the range from the prose under the trait's name, so no such library trait lost its sense.
select is(
  (select count(*)::int
     from public.class_features cf
    where cf.kind = 'species_trait' and cf.user_id is null and cf.name ~* '^(superior )?darkvision$'
      and cf.description ~* '[0-9]+[ -]*(feet|foot|ft)'
      and not coalesce(cf.mechanics -> 'passive' @> '[{"kind":"sense","sense":"darkvision"}]', false)),
  0, 'no library trait named Darkvision that states a range was left without the effect, whether or not its words say the sense'
);
select is(
  (select count(*)::int from public.class_features cf
    where cf.kind = 'species_trait' and cf.user_id is null and cf.mechanics <> '{}'::jsonb
      -- A spell the trait grants is one its words name (the id's words, since a database built from migrations holds no
      -- library spells to join): "srd_srd_2024_enlargereduce" is stated by "Enlarge/Reduce".
      and (exists (
             select 1 from jsonb_array_elements(cf.mechanics #> '{grants,spells}') as g(spell)
              where regexp_replace(lower(cf.description), '[^a-z]', '', 'g')
                    not like '%' || regexp_replace(regexp_replace(g.spell ->> 'spell_id', '^(srd_)+(2024_)?', ''), '[^a-z]', '', 'g') || '%')
       or (cf.mechanics ? 'passive' and not coalesce(cf.mechanics -> 'passive' @> '[{"kind":"size"}]' or cf.mechanics -> 'passive' @> '[{"kind":"ac_base"}]'
               -- A switched-on trait (Draw In, #911 wave 5a): its effects hold only while its own toggle is on.
               or (cf.mechanics ? 'toggle' and not exists (
                     select 1 from jsonb_array_elements(cf.mechanics -> 'passive') as e(effect)
                      where e.effect #>> '{when,toggle}' is distinct from cf.mechanics #>> '{toggle,key}'))
               -- A defense the trait states (#911 wave 6a): the words name every damage type it resists.
               or (cf.mechanics -> 'passive' @> '[{"kind":"defense"}]' and not exists (
                     select 1 from jsonb_array_elements(cf.mechanics -> 'passive') as e(effect),
                                   jsonb_array_elements_text(e.effect -> 'damage_types') as t(type)
                      where e.effect ->> 'kind' = 'defense' and cf.description !~* ('resistance[^.]*' || t.type)))
               -- A speed the trait states (#911 wave 6b): the words name each movement, and the armor that stops it.
               or (cf.mechanics -> 'passive' @> '[{"kind":"speed"}]' and not exists (
                     select 1 from jsonb_array_elements(cf.mechanics -> 'passive') as e(effect)
                      where e.effect ->> 'kind' = 'speed'
                        and (cf.description !~* ((e.effect ->> 'mode') || '[a-z]* speed') or cf.description !~* coalesce(e.effect #>> '{when,armor}', ''))))
               or (cf.mechanics -> 'passive' @> '[{"kind":"hp_max"}]' and cf.description ~* 'hit point maximum increases')
               or (cf.mechanics -> 'passive' @> '[{"kind":"armor_speed_exempt"}]' and cf.description ~* 'speed is not reduced by wearing heavy armor')
               -- A disguise (#911 wave 9): the words say the holder's appearance changes.
               or (cf.mechanics -> 'passive' @> '[{"kind":"unlocks","system":"disguise"}]' and cf.description ~* '(appearance|look|face|shape)')
               or (cf.mechanics -> 'passive' @> '[{"kind":"sense"}]' and (cf.description ~* '(darkvision|blindsight|tremorsense|truesight)' or cf.name ~* '(darkvision|blindsight|tremorsense|truesight)'))
               -- Advantage on saving throws the trait states: the words name what each is against, or each ability.
               or (cf.mechanics -> 'passive' @> '[{"kind":"d20_mode","mode":"advantage"}]' and cf.description ~* 'advantage'
                   and not exists (
                     select 1 from jsonb_array_elements(cf.mechanics -> 'passive') as e(effect),
                                   jsonb_array_elements_text(
                                     coalesce(e.effect #> '{test,against}', '[]'::jsonb) || coalesce(e.effect #> '{test,abilities}', '[]'::jsonb)
                                   ) as w(word)
                      where e.effect ->> 'kind' = 'd20_mode'
                        and cf.description !~* case w.word when 'int' then 'intelligence' when 'wis' then 'wisdom' when 'cha' then 'charisma'
                                                           when 'con' then 'constitution' when 'str' then 'strength' when 'dex' then 'dexterity'
                                                           when 'magic' then '(magic|spell)' else w.word end)), false)))),
  0, 'no library trait gained an effect its own words do not state'
);

-- ── Fixtures: a table's DM, the DM's homebrew species, a player ─────────────

select set_config('grimoire.bypass_quota', 'on', true);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data) values
  ('97000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'species-dm@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('97000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'species-newcomer@example.invalid', '', '{}'::jsonb, '{}'::jsonb),
  ('97000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'species-player@example.invalid', '', '{}'::jsonb, '{}'::jsonb);

insert into public.campaigns (id, user_id, name, game_system) values
  ('97000000-0000-4000-8000-000000000010', '97000000-0000-4000-8000-000000000001', 'Heftland', 'dnd5e-2014'),
  ('97000000-0000-4000-8000-000000000050', '97000000-0000-4000-8000-000000000001', 'Second table', 'dnd5e-2014');

-- A homebrew species of the campaign: two traits of its own and one on a subrace.
insert into public.class_features (id, user_id, campaign_id, name, kind, ruleset, mechanics) values
  ('97000000-0000-4000-8000-000000000031', '97000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000010', 'Stout Frame', 'species_trait', '2014',
   '{"passive":[{"kind":"size","purpose":"carry","steps":1}]}'),
  ('97000000-0000-4000-8000-000000000032', '97000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000010', 'Night Eyes', 'species_trait', '2014',
   '{"passive":[{"kind":"sense","sense":"darkvision","feet":90}]}'),
  ('97000000-0000-4000-8000-000000000033', '97000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000010', 'Deep Sight', 'species_trait', '2014',
   '{"passive":[{"kind":"sense","sense":"darkvision","feet":120}]}');
insert into public.species (id, user_id, campaign_id, name, speed, ruleset, features, subraces) values
  ('97000000-0000-4000-8000-000000000020', '97000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000010', 'Stoutfolk',
   '{"walk":30}', '2014',
   '{"1":["97000000-0000-4000-8000-000000000031","97000000-0000-4000-8000-000000000032"]}',
   '[{"name":"Deep","description":"","features":{"1":["97000000-0000-4000-8000-000000000033"]}}]');

-- ── The demo copy carries the trait rows, with ids of its own ───────────────

create temp table copied as
  select private.copy_demo_template('97000000-0000-4000-8000-000000000010', '97000000-0000-4000-8000-000000000002', 'species-traits') as campaign_id;

select is(
  (select count(*)::int from public.species s join copied c on c.campaign_id = s.campaign_id where s.name = 'Stoutfolk' and s.user_id = '97000000-0000-4000-8000-000000000002'),
  1, 'the copy has the newcomer''s own Stoutfolk'
);
select is(
  (select count(*)::int
     from public.species s join copied c on c.campaign_id = s.campaign_id
     cross join lateral jsonb_array_elements_text(s.features -> '1') as m(feature_id)
     join public.class_features cf on cf.id::text = m.feature_id
    where s.name = 'Stoutfolk' and cf.user_id = '97000000-0000-4000-8000-000000000002'
      and cf.campaign_id = c.campaign_id and cf.kind = 'species_trait'),
  2, 'both of the species'' traits in the copy are rows owned by the newcomer, in the copied campaign (bug: ids left pointing at the author''s rows)'
);
select is(
  (select count(*)::int
     from public.species s
     cross join lateral jsonb_array_elements_text(s.features -> '1') as m(feature_id)
    where s.name = 'Stoutfolk' and s.user_id = '97000000-0000-4000-8000-000000000002'
      and m.feature_id in ('97000000-0000-4000-8000-000000000031', '97000000-0000-4000-8000-000000000032')),
  0, 'the copy''s map names none of the template''s ids'
);
select is(
  (select cf.mechanics -> 'passive' -> 0 ->> 'kind'
     from public.species s
     cross join lateral jsonb_array_elements_text(s.features -> '1') as m(feature_id)
     join public.class_features cf on cf.id::text = m.feature_id
    where s.name = 'Stoutfolk' and s.user_id = '97000000-0000-4000-8000-000000000002' and cf.name = 'Stout Frame'),
  'size', 'the copied trait keeps its effect'
);
select is(
  (select cf.name
     from public.species s
     cross join lateral jsonb_array_elements(s.subraces) as sub(entry)
     cross join lateral jsonb_array_elements_text(sub.entry -> 'features' -> '1') as m(feature_id)
     join public.class_features cf on cf.id::text = m.feature_id
    where s.name = 'Stoutfolk' and s.user_id = '97000000-0000-4000-8000-000000000002' and cf.user_id = '97000000-0000-4000-8000-000000000002'),
  'Deep Sight', 'a subrace''s trait is remapped into the copy too'
);

-- ── Moving a campaign's content moves the trait rows with the species ───────

select private.move_campaign_content('97000000-0000-4000-8000-000000000010', '97000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000003', false, false);

select is(
  (select user_id::text from public.species where id = '97000000-0000-4000-8000-000000000020'),
  '97000000-0000-4000-8000-000000000003', 'the species moved to the new owner'
);
select is(
  (select count(*)::int from public.class_features
    where id in ('97000000-0000-4000-8000-000000000031', '97000000-0000-4000-8000-000000000032', '97000000-0000-4000-8000-000000000033')
      and user_id = '97000000-0000-4000-8000-000000000003'),
  3, 'its trait rows, on the species and on the subrace, moved with it (bug: the species arrives with traits its owner cannot read)'
);

-- ── Adopting a player's species brings its traits on the table's terms ──────

insert into public.class_features (id, user_id, name, kind, mechanics) values
  ('97000000-0000-4000-8000-000000000061', '97000000-0000-4000-8000-000000000003', 'Own Heft', 'species_trait',
   '{"passive":[{"kind":"size","purpose":"carry","steps":1}]}'),
  ('97000000-0000-4000-8000-000000000062', '97000000-0000-4000-8000-000000000003', 'Own Sight', 'species_trait', '{}');
insert into public.species (id, user_id, name, speed, features, subraces) values
  ('97000000-0000-4000-8000-000000000060', '97000000-0000-4000-8000-000000000003', 'Playerkin', '{"walk":30}',
   '{"1":["97000000-0000-4000-8000-000000000061"]}',
   '[{"name":"Far","description":"","features":{"1":["97000000-0000-4000-8000-000000000062"]}}]');

select is(
  (select count(*)::int from private.content_nested_refs('species', '97000000-0000-4000-8000-000000000060') where kind = 'feat' and lvl = '1'),
  2, 'a species'' trait rows, its subraces'' included, are what its review lists as nested features'
);

create temp table adopted as
  select private.adopt_content('species', '97000000-0000-4000-8000-000000000060', '97000000-0000-4000-8000-000000000050', '97000000-0000-4000-8000-000000000003') as species_id;

select is(
  (select count(*)::int
     from public.species s join adopted a on a.species_id = s.id
     cross join lateral jsonb_array_elements_text(s.features -> '1') as m(feature_id)
     join public.class_features cf on cf.id::text = m.feature_id
    where cf.user_id = '97000000-0000-4000-8000-000000000001' and cf.campaign_id = '97000000-0000-4000-8000-000000000050'
      and cf.kind = 'species_trait' and cf.name = 'Own Heft' and cf.mechanics -> 'passive' @> '[{"kind":"size"}]'
      and cf.provenance ->> 'adopted_from' = '97000000-0000-4000-8000-000000000061'),
  1, 'the adopted species lists the table''s own copy of its trait, with its effect (bug: the copy listing the player''s row)'
);
select is(
  (select count(*)::int
     from public.species s join adopted a on a.species_id = s.id
     cross join lateral jsonb_array_elements(s.subraces) as sub(entry)
     cross join lateral jsonb_array_elements_text(sub.entry -> 'features' -> '1') as m(feature_id)
     join public.class_features cf on cf.id::text = m.feature_id
    where cf.user_id = '97000000-0000-4000-8000-000000000001' and cf.name = 'Own Sight'),
  1, 'a subrace''s trait is adopted too'
);

-- ── Deleting a species deletes its own trait rows, and only those ───────────

delete from public.species where id = (select species_id from adopted);

select is(
  (select count(*)::int from public.class_features
    where user_id = '97000000-0000-4000-8000-000000000001' and campaign_id = '97000000-0000-4000-8000-000000000050' and kind = 'species_trait'),
  0, 'a deleted species takes its trait rows with it, on the species and on a subrace'
);
select is(
  (select count(*)::int from public.class_features where id in ('97000000-0000-4000-8000-000000000061', '97000000-0000-4000-8000-000000000062')),
  2, 'the player''s own rows, which the adopted copy only copied, stay'
);
select is(
  (select count(*)::int from public.class_features where kind = 'species_trait' and user_id is null and name not like 'Probe%'),
  (select count(*)::int from public.class_features where kind = 'species_trait' and user_id is null and name not like 'Probe%' and id in (
     select m.feature_id::uuid from public.library_species ls
       cross join lateral jsonb_each(ls.features) as lvl(level, ids)
       cross join lateral jsonb_array_elements_text(lvl.ids) as m(feature_id)
     union
     select m.feature_id::uuid from public.library_species ls
       cross join lateral jsonb_array_elements(coalesce(ls.subraces, '[]'::jsonb)) as sub(entry)
       cross join lateral jsonb_each(sub.entry -> 'features') as lvl(level, ids)
       cross join lateral jsonb_array_elements_text(lvl.ids) as m(feature_id))),
  'every official trait row is listed by a library species (nothing orphaned)'
);

select * from finish();
rollback;
