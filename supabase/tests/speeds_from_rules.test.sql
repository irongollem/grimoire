begin;

create extension if not exists pgtap with schema extensions;
select plan(4);

-- #911 wave 6b (20261130223546): the speeds the books state are effects on the rows that state them. The library's own species
-- are in every environment, so they stand for the rest.
create function pg_temp.trait(p_species text, p_subrace text, p_name text) returns jsonb language sql as $$
  with maps as (
    select ''::text as subrace, ls.features from public.library_species ls where ls.id = p_species
    union all
    select s ->> 'name', s -> 'features' from public.library_species ls, jsonb_array_elements(ls.subraces) s where ls.id = p_species
  )
  select cf.mechanics -> 'passive'
    from maps m, jsonb_each(m.features) l, jsonb_array_elements_text(l.value) f
    join public.class_features cf on cf.id::text = f
   where m.subrace = p_subrace and cf.name = p_name;
$$;

-- Bug caught: a flying species in heavy armor keeps its flight.
select is((select array_agg(e #>> '{when,armor}' order by e #>> '{when,armor}') from jsonb_array_elements(pg_temp.trait('grimoire_2024_birdfolk', '', 'Feathered Wings')) e where e ->> 'op' = 'cap' and e ->> 'mode' = 'fly'),
  array['heavy', 'medium'], 'wings stop in medium and in heavy armor');
-- Bug caught: a flat 30 left where the text says "equal to your walking speed".
select ok(exists (select 1 from jsonb_array_elements(pg_temp.trait('grimoire_fairy', '', 'Gossamer Wings')) e where e ->> 'op' = 'as_walk' and e ->> 'mode' = 'fly'), 'a fly speed equal to the walking speed follows it');
-- Bug caught: a lineage's only swim speed is in its trait, so it would not swim at all.
select is(pg_temp.trait('grimoire_elementborn', 'Water', 'Current Swimmer') #>> '{0,mode}', 'swim', 'a lineage that swims does');
select is((select count(*)::int from public.class_features cf, jsonb_array_elements(cf.mechanics -> 'passive') e
            where cf.user_id is null and e ->> 'kind' = 'speed' and e ->> 'op' <> 'as_walk' and jsonb_array_length(e -> 'value') = 0), 0,
  'every speed bonus and cap says how much');

select * from finish();
rollback;
