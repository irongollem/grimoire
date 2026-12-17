-- #1456: locations.map_recipe describes the picture in map_url, so a new or removed picture takes the recipe with it.
-- Kept in the database because map_url has many writers (the app's uploads, the map editor, two RPCs, the Familiar,
-- the MCP server), and a recipe left beside a picture it did not draw lets the next Keep paint over that picture
-- without asking. No new fact is stored.
--
-- A write that brings its own recipe keeps it: Keep stamps `keptAt`, so its recipe always differs from the stored one.

create function public.drop_stale_map_recipe() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.map_recipe := null;
  return new;
end;
$$;

revoke execute on function public.drop_stale_map_recipe() from public, anon, authenticated;

create trigger locations_drop_stale_map_recipe
  before update on public.locations
  for each row
  when (new.map_url is distinct from old.map_url and new.map_recipe is not distinct from old.map_recipe)
  execute procedure public.drop_stale_map_recipe();
