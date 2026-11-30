-- A character carries what its species, subrace and background grant, as a computed field (#911 wave 5a).
--
-- What a character holds is read on every screen that shows the party (Jack of All Trades, armour class, defenses). Its class
-- rows answer with their own feature maps since 20261130154037; the species and the background were still two reads of their
-- own per cold start. The member row answers for them, in the same request, as it does for `level` and `proficiency_bonus`.
--
-- One Fact, One Place: no table and no column. The maps and names live on the species and the background and are only read
-- through here. The function runs as the caller, so a species the caller may not read grants nothing, as it did before.
-- The shape: {"species": {"name", "features", "subrace": {"name", "features"} | null} | null, "background": {"name", "features"} | null}.
-- A subrace the species does not list (a name left over from another species) is null.

create function public.origin_grants(p_row public.party_members)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'species', (
      select jsonb_build_object('name', s.name, 'features', s.features, 'subrace', (
               select jsonb_build_object('name', sub.entry ->> 'name', 'features', sub.entry -> 'features')
                 from jsonb_array_elements(case when jsonb_typeof(s.subraces) = 'array' then s.subraces else '[]'::jsonb end) as sub(entry)
                where sub.entry ->> 'name' = p_row.subrace
                limit 1))
        from (select ls.name, ls.features, ls.subraces from public.library_species ls where ls.id = p_row.species_id
              union all
              select sp.name, sp.features, sp.subraces from public.species sp where sp.id = case when p_row.species_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_row.species_id::uuid end) s
       limit 1),
    'background', (
      select jsonb_build_object('name', b.name, 'features', b.features)
        from (select lb.name, lb.features from public.library_backgrounds lb where lb.id = p_row.background_id
              union all
              select bg.name, bg.features from public.backgrounds bg where bg.id = case when p_row.background_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_row.background_id::uuid end) b
       limit 1));
$$;

revoke execute on function public.origin_grants(public.party_members) from public, anon;
grant execute on function public.origin_grants(public.party_members) to authenticated, service_role;
