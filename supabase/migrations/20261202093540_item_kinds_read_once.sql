-- #1305 wave 1, review of PR #1398: the kinds an item is read as, read once where they are still only words.
--
-- 1. Ammunition. weaponAmmoTag (src/rules/ammunition.ts) no longer reads a weapon's name, so a launcher says what it
--    fires by an ammo tag, as ammunition stacks already do (`ammunitionTags`, src/lib/library/open5eImport.ts). No
--    library launcher carries one (2 Dec 2026: 26 weapons with the ammunition property, every subtype a category such as
--    "Martial Ranged Weapons"), so without this a longbow would draw bolts or sling bullets. The rule the name match
--    applied, applied once to the stored rows; imports tag new launchers the same way from now on.
--    Where does this fact live: in `tags`, the field ammunition stacks are already matched by. No new column.
-- 2. A crafting invention's new item carries `worn_slot` and `is_ration` (20261202090531, 20261202090532), set by the
--    invent-recipe validator from the draft's words, the one moment they are read.

create or replace function pg_temp.launcher_tag(p_name text) returns text language sql immutable as $$
  select case
           when p_name ~* 'longbow|shortbow' or (p_name ~* 'bow' and p_name !~* 'crossbow') then 'arrow'
           when p_name ~* 'crossbow' then 'bolt'
           when p_name ~* 'sling' then 'bullet'
           when p_name ~* 'blowgun' then 'needle'
         end;
$$;

update public.library_items
   set tags = tags || pg_temp.launcher_tag(name)
 where item_type = 'weapon' and 'ammunition' = any(properties)
   and not tags && array['arrow', 'bolt', 'bullet', 'needle', 'dart', 'firearm-bullet', 'firearm']
   and pg_temp.launcher_tag(name) is not null;
update public.items
   set tags = tags || pg_temp.launcher_tag(name)
 where item_type = 'weapon' and 'ammunition' = any(properties)
   and not tags && array['arrow', 'bolt', 'bullet', 'needle', 'dart', 'firearm-bullet', 'firearm']
   and pg_temp.launcher_tag(name) is not null;

create or replace function private.materialise_crafting_invention(p_invention_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row crafting_inventions%rowtype;
  v_owner uuid;
  v_draft jsonb;
  v_new jsonb;
  v_output_item uuid;
  v_output_library text;
  v_recipe uuid;
  v_ing jsonb;
  v_ing_item uuid;
  v_ing_library text;
  v_pos int := 0;
begin
  select * into v_row from crafting_inventions where id = p_invention_id;
  select c.user_id into v_owner from campaigns c where c.id = v_row.campaign_id;
  v_draft := v_row.draft;

  -- The output: an existing item, or a new one carrying the AI label.
  v_new := v_draft -> 'item' -> 'new';
  if v_new is not null and jsonb_typeof(v_new) = 'object' then
    insert into items (
      user_id, campaign_id, name, item_type, subtype, rarity, requires_attunement,
      attunement_requirements, weight, cost, damage_rolls, armor, mechanics, properties,
      charges, recharge, description, tags, worn_slot, is_ration, ai_provenance)
    values (
      v_owner, v_row.campaign_id, v_new ->> 'name', v_new ->> 'item_type', v_new ->> 'subtype',
      v_new ->> 'rarity', coalesce((v_new ->> 'requires_attunement')::boolean, false),
      v_new ->> 'attunement_requirements', (v_new ->> 'weight')::numeric, v_new ->> 'cost',
      case when jsonb_typeof(v_new -> 'damage_rolls') = 'array' then v_new -> 'damage_rolls' end,
      case when jsonb_typeof(v_new -> 'armor') = 'object' then v_new -> 'armor' end, 
      case when jsonb_typeof(v_new -> 'passive') = 'array' and jsonb_array_length(v_new -> 'passive') > 0 then jsonb_build_object('passive', v_new -> 'passive') else '{}'::jsonb end
        || case when jsonb_typeof(v_new -> 'weapon') = 'object' then jsonb_build_object('weapon', v_new -> 'weapon') else '{}'::jsonb end,
      coalesce(array(select jsonb_array_elements_text(coalesce(v_new -> 'properties', '[]'::jsonb))), '{}'::text[]),
      (v_new ->> 'charges')::int, v_new ->> 'recharge', coalesce(v_new ->> 'description', ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(v_new -> 'tags', '[]'::jsonb))), '{}'::text[]),
      -- Where it is worn and whether it feeds a traveller, as the validator read them from the draft's words once (#1305).
      case when v_new ->> 'worn_slot' in ('head', 'neck', 'shoulders', 'hands', 'waist', 'feet', 'clothes')
           then (v_new ->> 'worn_slot')::public.inventory_slot end,
      coalesce((v_new ->> 'is_ration')::boolean, false),
      v_row.ai_provenance)
    returning id into v_output_item;
  else
    v_output_item := (v_draft -> 'item' -> 'ref' ->> 'item_id')::uuid;
    v_output_library := v_draft -> 'item' -> 'ref' ->> 'library_item_id';
    if not private.invention_ref_ok(v_output_item, v_output_library, v_row.campaign_id, v_owner) then
      raise exception 'The draft names an item outside this campaign' using errcode = '42501';
    end if;
  end if;

  insert into crafting_recipes (
    user_id, campaign_id, name, description, discipline, dc, requires_proficiency,
    requires_tools, crafting_time, crafting_time_unit, audience, audience_members, discoverable, ai_provenance)
  values (
    v_owner, v_row.campaign_id, v_draft -> 'recipe' ->> 'name',
    coalesce(v_draft -> 'recipe' ->> 'description', ''), v_row.discipline,
    (v_draft -> 'recipe' ->> 'dc')::int,
    coalesce((v_draft -> 'recipe' ->> 'requires_proficiency')::boolean, false),
    coalesce((v_draft -> 'recipe' ->> 'requires_tools')::boolean, true),
    (v_draft -> 'recipe' ->> 'crafting_time')::int,
    v_draft -> 'recipe' ->> 'crafting_time_unit', 'members', array[v_row.party_member_id], false,
    v_row.ai_provenance)
  returning id into v_recipe;

  insert into crafting_recipe_outputs (recipe_id, item_id, library_item_id, base_library_item_id, quantity, position)
  values (v_recipe, v_output_item, v_output_library, v_draft -> 'item' -> 'ref' ->> 'base_library_item_id', greatest(coalesce((v_draft ->> 'quantity')::int, 1), 1), 0);

  for v_ing in select value from jsonb_array_elements(coalesce(v_draft -> 'ingredients', '[]'::jsonb)) loop
    v_ing_item := null;
    v_ing_library := null;
    v_new := v_ing -> 'new';
    if v_new is not null and jsonb_typeof(v_new) = 'object' then
      -- A new material the DM accepts with the draft: a plain campaign item.
      insert into items (user_id, campaign_id, name, item_type, rarity, cost, description, tags, ai_provenance)
      values (v_owner, v_row.campaign_id, v_new ->> 'name', coalesce(v_new ->> 'item_type', 'crafting_material'),
              v_new ->> 'rarity', v_new ->> 'cost', coalesce(v_new ->> 'description', ''),
              coalesce(array(select jsonb_array_elements_text(coalesce(v_new -> 'tags', '[]'::jsonb))), '{}'::text[]),
              v_row.ai_provenance)
      returning id into v_ing_item;
    else
      v_ing_item := (v_ing -> 'ref' ->> 'item_id')::uuid;
      v_ing_library := v_ing -> 'ref' ->> 'library_item_id';
      if not private.invention_ref_ok(v_ing_item, v_ing_library, v_row.campaign_id, v_owner) then
        raise exception 'The draft names an item outside this campaign' using errcode = '42501';
      end if;
    end if;

    insert into crafting_recipe_ingredients (recipe_id, item_id, library_item_id, base_library_item_id, quantity, position)
    values (v_recipe, v_ing_item, v_ing_library, v_ing -> 'ref' ->> 'base_library_item_id', greatest(coalesce((v_ing ->> 'quantity')::int, 1), 1), v_pos);
    v_pos := v_pos + 1;
  end loop;

  return v_recipe;
end;
$$;

revoke all on function private.materialise_crafting_invention(uuid) from public;
