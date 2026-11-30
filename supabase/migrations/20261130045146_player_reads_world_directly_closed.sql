-- #1292 PR 6d (part B): a player no longer selects `deities`, `pantheons` or `crafting_recipes` directly.
--
-- Where does this fact live today? Unchanged: `audience` + `audience_members` on each of the three tables. No table or
-- column is created and nothing is copied.
--
-- Why? A player who selected one of these tables straight through the API got `audience_members`, the ids of every
-- other character the row was shown to. The design is that a player is told whether a row is theirs and never who else
-- has it, so players read through the definer projections (`get_player_deities`, `get_player_recipes`), which return an
-- empty member list. Every player screen already does (#1292 2d, 6b, 6c), except the character-creation wizard's deity
-- hints, which moves in the same change. So the member branch of the three select policies goes: what is left is the
-- DM (and, for a recipe, its author and the library authors' shared rows). Pantheons have no player read at all: a
-- player meets a pantheon only as the id and name `get_player_deities` embeds, and in the Open Book snapshot.
--
-- What else read these tables as the caller? The recipe's three child tables (ingredients, outputs, modifiers) select
-- through `recipe_id in (select id from crafting_recipes)`, which ran under the recipes policy, so a player's bench
-- read them only because the member branch let the parent row through. They keep that clause, so the DM, author and
-- library rules still live only in `crafting_recipes_select`, and add the one question the dropped branch used to
-- answer: was this recipe shown to the reader? `private.recipe_shown_to_reader` asks it as a definer (the player can no
-- longer see the parent row) and returns a boolean, never a member list. Children carry no audience of their own.
-- The invoker functions that join `deities` (`get_connections`, `get_world_ties`) are DM surfaces; the players' ties
-- come from `get_player_connections` / `get_player_world_ties`, definers.

-- A boolean that is total: false when the recipe is absent, campaign-less, or not shown to the reader, never NULL.
create function private.recipe_shown_to_reader(p_recipe_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select private.is_campaign_member(r.campaign_id)
       and private.in_audience(r.audience, r.audience_members, private.reader_of(r.campaign_id))
      from public.crafting_recipes r
     where r.id = p_recipe_id and r.campaign_id is not null
  ), false)
$$;

revoke execute on function private.recipe_shown_to_reader(uuid) from public, anon;
grant execute on function private.recipe_shown_to_reader(uuid) to authenticated, service_role;

drop policy crafting_recipe_ingredients_select on public.crafting_recipe_ingredients;
create policy crafting_recipe_ingredients_select on public.crafting_recipe_ingredients
  for select using (recipe_id in (select id from public.crafting_recipes) or private.recipe_shown_to_reader(recipe_id));

drop policy crafting_recipe_outputs_select on public.crafting_recipe_outputs;
create policy crafting_recipe_outputs_select on public.crafting_recipe_outputs
  for select using (recipe_id in (select id from public.crafting_recipes) or private.recipe_shown_to_reader(recipe_id));

drop policy crafting_recipe_modifiers_select on public.crafting_recipe_modifiers;
create policy crafting_recipe_modifiers_select on public.crafting_recipe_modifiers
  for select using (recipe_id in (select id from public.crafting_recipes) or private.recipe_shown_to_reader(recipe_id));

drop policy deities_select on public.deities;
create policy deities_select on public.deities for select using (private.is_campaign_dm(campaign_id));

drop policy pantheons_select on public.pantheons;
create policy pantheons_select on public.pantheons for select using (private.is_campaign_dm(campaign_id));

drop policy crafting_recipes_select on public.crafting_recipes;
create policy crafting_recipes_select on public.crafting_recipes for select using (
  ((select auth.uid()) = user_id)
  or (campaign_id is not null and private.is_campaign_dm(campaign_id))
  or (campaign_id is null and user_id = any ((select private.dm_library_authors())::uuid[]))
);
