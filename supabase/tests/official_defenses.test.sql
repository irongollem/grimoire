begin;

create extension if not exists pgtap with schema extensions;
select plan(4);

-- #911 wave 6a (20261130161119): the defenses the books state are effects on the rows that state them. The library's own species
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

-- Bug caught: the trait found by name alone, so another species' trait of the same name is filled or this one missed.
select is(pg_temp.trait('grimoire_2024_aasimar', '', 'Gravebane Blood'),
  '[{"kind":"defense","level":"resistance","damage_types":["necrotic","radiant"]}]'::jsonb, 'a species trait carries the resistances it states');
-- Bug caught: "from nonmagical sources" dropped, so magical blows are halved too.
select is(pg_temp.trait('grimoire_elementborn', 'Earth', 'Mountain Bones') -> 0 -> 'unless', '["magical"]'::jsonb, 'a lineage''s trait keeps its qualifier');
-- Bug caught: the trait's save advantage lost beside its resistance.
select is(jsonb_array_length(pg_temp.trait('grimoire_2024_serpentkin', '', 'Venom Ward')), 2, 'and the advantage in the same sentence');
select is((select count(*)::int from public.class_features cf, jsonb_array_elements(cf.mechanics -> 'passive') e
            where cf.user_id is null and e ->> 'kind' = 'condition_immunity'
              and exists (select 1 from jsonb_array_elements_text(e -> 'conditions') c where c !~ '^[A-Z]')), 0,
  'every condition immunity names its condition as the rules spell it');

select * from finish();
rollback;
