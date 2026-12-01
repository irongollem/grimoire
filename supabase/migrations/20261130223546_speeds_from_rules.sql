-- #911 wave 6b: a character's speeds come from its rules.
--
-- Where does this fact live today? The walking speed is `party_members.speed`; what a species flies, swims, climbs or burrows
--   is `library_species.speed` / `species.speed` and its subraces' `speed`, which no character screen read; what raises or stops
--   a speed (Fast Movement, Unarmored Movement, Roving, wings under heavy armor) is only in the prose of its feature row.
-- Why can no existing table hold it? They do: `origin_grants` now answers the species' and subrace's speed with the grants it
--   already answers, and the rows' own `mechanics.passive` carries the rest. No new table and no new column.
-- What does it replace? Each screen's own reading of `party_members.speed` (moved in the same change).
--
-- Chosen by hand from each row's own text: only what is always on. What needs an action, a choice or a place (Dragon Wings,
-- Large Form, Wild Surge, Sky's Blessing outdoors) stays prose. A feature row is found by its id and name, a species trait by
-- its species, subrace and name, once, here. A row that is not there is skipped and reported; one that already holds an
-- effect of the same kind is left alone. 2024 speed bonuses raise every speed a creature has, 2014 ones the walking speed.

create or replace function public.origin_grants(p_row public.party_members)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'species', (
      select jsonb_build_object('name', s.name, 'features', s.features, 'speed', s.speed, 'subrace', (
               select jsonb_build_object('name', sub.entry ->> 'name', 'features', sub.entry -> 'features', 'speed', sub.entry -> 'speed')
                 from jsonb_array_elements(case when jsonb_typeof(s.subraces) = 'array' then s.subraces else '[]'::jsonb end) as sub(entry)
                where sub.entry ->> 'name' = p_row.subrace
                limit 1))
        from (select ls.name, ls.features, ls.speed, ls.subraces from public.library_species ls where ls.id = p_row.species_id
              union all
              select sp.name, sp.features, sp.speed, sp.subraces from public.species sp where sp.id = case when p_row.species_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_row.species_id::uuid end) s
       limit 1),
    'background', (
      select jsonb_build_object('name', b.name, 'features', b.features)
        from (select lb.name, lb.features from public.library_backgrounds lb where lb.id = p_row.background_id
              union all
              select bg.name, bg.features from public.backgrounds bg where bg.id = case when p_row.background_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_row.background_id::uuid end) b
       limit 1));
$$;

-- The imported name was misspelled.
update public.class_features set name = 'Unarmored Movement'
 where id = '83102d0c-4259-4ea5-88b1-39951ace7a81' and name = 'Unarmoed Movement' and user_id is null;

create temp table speeds_new (feature_id uuid, effects jsonb);

insert into speeds_new
select cf.id, v.effects from (values
  ('ebf13389-e833-4daf-986e-e05122ccbf1a'::uuid, 'Fast Movement', '[{"kind":"speed","mode":"walk","op":"add","value":[{"kind":"flat","value":10}],"when":{"armor":"not_heavy"}}]'::jsonb),
  ('57f22cea-3c55-45b3-81a4-97814e62ca7e'::uuid, 'Fast Movement', '[{"kind":"speed","mode":"all","op":"add","value":[{"kind":"flat","value":10}],"when":{"armor":"not_heavy"}}]'::jsonb),
  ('6da04e9c-f515-476b-8a4e-40adf450f74f'::uuid, 'Unarmored Movement', '[{"kind":"speed","mode":"walk","op":"add","value":[{"kind":"by_level","values":{"2":10,"6":15,"10":20,"14":25,"18":30}}],"when":{"armor":"none","shield":false}}]'::jsonb),
  ('83102d0c-4259-4ea5-88b1-39951ace7a81'::uuid, 'Unarmored Movement', '[{"kind":"speed","mode":"all","op":"add","value":[{"kind":"by_level","values":{"2":10,"6":15,"10":20,"14":25,"18":30}}],"when":{"armor":"none","shield":false}}]'::jsonb),
  ('8c4869f0-1164-48d0-be6e-668f636934a1'::uuid, 'Roving', '[{"kind":"speed","mode":"all","op":"add","value":[{"kind":"flat","value":10}],"when":{"armor":"not_heavy"}},{"kind":"speed","mode":"climb","op":"as_walk","value":[]},{"kind":"speed","mode":"swim","op":"as_walk","value":[]}]'::jsonb),
  ('a77195fe-d4f2-4d2b-bf15-3ffc829c5e63'::uuid, 'Second-Story Work', '[{"kind":"speed","mode":"climb","op":"as_walk","value":[]}]'::jsonb),
  ('8d6d4c7c-4eb9-48d4-9b77-a72ef86ad133'::uuid, 'Up, Over, and In', '[{"kind":"speed","mode":"climb","op":"as_walk","value":[]}]'::jsonb),
  ('262b87c2-f19d-40b5-b131-61ef4d53c183'::uuid, 'Slippery as an Eel', '[{"kind":"speed","mode":"walk","op":"add","value":[{"kind":"flat","value":10}]},{"kind":"d20_mode","mode":"advantage","test":{"roll":"initiative"}}]'::jsonb)
) as v(id, name, effects) join public.class_features cf on cf.id = v.id and cf.name = v.name and cf.user_id is null;

with wanted(species_id, subrace, trait, effects) as (values
  ('grimoire_birdfolk', '', 'Feathered Wings', '[{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"medium"}},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"heavy"}}]'::jsonb),
  ('grimoire_fairy', '', 'Gossamer Wings', '[{"kind":"speed","mode":"fly","op":"as_walk","value":[]},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"medium"}},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"heavy"}}]'::jsonb),
  ('grimoire_owlfolk', '', 'Hushed Wings', '[{"kind":"speed","mode":"fly","op":"as_walk","value":[]},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"medium"}},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"heavy"}}]'::jsonb),
  ('grimoire_elementborn', 'Water', 'Current Swimmer', '[{"kind":"speed","mode":"swim","op":"add","value":[{"kind":"flat","value":30}]}]'::jsonb),
  ('grimoire_2024_birdfolk', '', 'Feathered Wings', '[{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"medium"}},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"heavy"}}]'::jsonb),
  ('grimoire_2024_fairy', '', 'Gossamer Wings', '[{"kind":"speed","mode":"fly","op":"as_walk","value":[]},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"medium"}},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"heavy"}}]'::jsonb),
  ('grimoire_2024_owlfolk', '', 'Hushed Wings', '[{"kind":"speed","mode":"fly","op":"as_walk","value":[]},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"medium"}},{"kind":"speed","mode":"fly","op":"cap","value":[{"kind":"flat","value":0}],"when":{"armor":"heavy"}}]'::jsonb),
  ('grimoire_2024_elementborn', 'Water', 'Current Swimmer', '[{"kind":"speed","mode":"swim","op":"add","value":[{"kind":"flat","value":30}]}]'::jsonb),
  ('srd_srd_dwarf', '', 'Speed', '[{"kind":"armor_speed_exempt"}]'::jsonb)
), maps as (
  select ls.id as species_id, ''::text as subrace, ls.features as features from public.library_species ls
  union all
  select ls.id, s ->> 'name', s -> 'features'
  from public.library_species ls,
       jsonb_array_elements(case when jsonb_typeof(ls.subraces) = 'array' then ls.subraces else '[]'::jsonb end) s
), listed as (
  select m.species_id, m.subrace, f.value as feature_id
  from maps m, jsonb_each(case when jsonb_typeof(m.features) = 'object' then m.features else '{}'::jsonb end) l,
       jsonb_array_elements_text(l.value) f
)
insert into speeds_new
select cf.id, w.effects
from wanted w
join listed l on l.species_id = w.species_id and l.subrace = w.subrace
join public.class_features cf on cf.id::text = l.feature_id and cf.name = w.trait and cf.kind = 'species_trait' and cf.user_id is null;

do $$
declare v_n integer;
begin
  select count(*) into v_n from speeds_new;
  raise notice 'speeds_from_rules: % of 17 rows found', v_n;
end $$;

update public.class_features cf
   set mechanics = coalesce(cf.mechanics, '{}'::jsonb)
                   || jsonb_build_object('passive', coalesce(cf.mechanics -> 'passive', '[]'::jsonb) || n.effects)
  from speeds_new n
 where n.feature_id = cf.id
   and not exists (
     select 1 from jsonb_array_elements(coalesce(cf.mechanics -> 'passive', '[]'::jsonb)) have
     where have ->> 'kind' in (select e ->> 'kind' from jsonb_array_elements(n.effects) e));

drop table speeds_new;
