-- #911 stack review: a character at full health stays at full health when its maximum starts counting what its rules add.
--
-- Where does this fact live today? `party_members.current_hp`. 20261130231442 raised the maximum the app works out (Dwarven
--   Toughness, Draconic Resilience) and left current hit points at the stored hit dice number, so a rested character would read
--   as wounded.
-- Why can no existing table hold it? It does: this updates that column. No new table and no new column.
-- What does it replace? Nothing.
--
-- A one-time write to players' rows, approved by the maintainer (1 Dec 2026; six characters in production then). Only a
-- character whose current hit points are at least its stored maximum: a wounded one keeps the number it has. The bonus is one
-- per character level for the species trait and one per level of the class for Draconic Resilience, as the rows say.

with species_hp as (
  select cf.id::text as id from public.class_features cf
   where cf.user_id is null and cf.kind = 'species_trait' and cf.name in ('Dwarven Toughness', 'Dwarven Stoutness')
     and cf.mechanics -> 'passive' @> '[{"kind":"hp_max"}]'
), class_hp(id) as (
  values ('1ac8b33e-33d3-4e5b-a251-d6cc72db3aab'), ('38956c6f-a00b-4493-99d8-2831f4458714')
), spent as (
  select party_member_id, sum(levels)::int as levels from public.character_classes group by party_member_id
), bonus as (
  select party_member_id, sum(amount)::int as amount from (
    select pm.id as party_member_id, s.levels as amount
      from public.party_members pm
      join spent s on s.party_member_id = pm.id
      cross join lateral (select public.origin_grants(pm) -> 'species' as species) o
      cross join lateral (values (o.species -> 'features'), (o.species -> 'subrace' -> 'features')) m(map)
      cross join lateral jsonb_each(case when jsonb_typeof(m.map) = 'object' then m.map else '{}'::jsonb end) l
      cross join lateral jsonb_array_elements_text(l.value) f(id)
     where l.key::int <= s.levels and f.id in (select id from species_hp)
    union all
    select cc.party_member_id, cc.levels
      from public.character_classes cc
      cross join lateral (select public.subclass_feature_map(cc) as map) m
      cross join lateral jsonb_each(case when jsonb_typeof(m.map) = 'object' then m.map else '{}'::jsonb end) l
      cross join lateral jsonb_array_elements_text(l.value) f(id)
     where l.key::int <= cc.levels and f.id in (select id from class_hp)
  ) held group by party_member_id
)
update public.party_members pm
   set current_hp = pm.max_hp + b.amount
  from bonus b
 where b.party_member_id = pm.id
   and pm.current_hp >= pm.max_hp
   and pm.current_hp < pm.max_hp + b.amount;
