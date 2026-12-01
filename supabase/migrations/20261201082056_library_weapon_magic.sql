-- A weapon's own magic as data (#1359 part a, #911): the plain bonuses and "its damage is magical" of the library's magic weapons
-- and ammunition, read from their text this once. No table and no column: `mechanics.weapon` (src/types/itemRules.types.ts) sits in
-- the `mechanics` the library and campaign items already have. Extra damage dice, critical ranges and the rest are written by hand
-- when the repeated rows fold into one entry each (#1359 part c).
--
-- Ammunition first: four rows and a family the importer called weapons, which nothing could load into a quiver.
update public.library_items set item_type = 'ammunition'
 where item_type = 'weapon'
   and (id like 'srd\_srd\_2024\_ammunition\_%' or id like 'srd\_a5e\_ammunition\_%' or id = 'srd_toh_phase_arrow');

with magic as (
  select id, name, mechanics,
         regexp_replace(regexp_replace(description, '[_*\\]', '', 'g'), '\s+', ' ', 'g') as text
    from public.library_items
   where item_type in ('weapon', 'ammunition') and rarity <> 'mundane'
     -- The publishers' magic items. The app's own arrows (adamantine, silvered) are made of something, not magic.
     and source in ('srd', 'srd-2014', 'srd-2024', 'a5e', 'toh', 'vom')
     and not (mechanics ? 'weapon')
), read as (
  select id, mechanics,
         -- "You gain a +2 bonus to attack rolls and damage rolls made with this magic weapon."
         regexp_match(text, '(?:gain|have|grants|grants you) (?:a )?\+([123]) bonus (?:to|on) attack(?: rolls)?( and damage)?') as bonus,
         -- "Longsword (+2)": the text says only "the bonus is determined by the weapon's rarity".
         (regexp_match(name, '^[A-Z][A-Za-z, ]* \(?\+([123])\)?$'))[1] as named
    from magic
)
update public.library_items li
   set mechanics = li.mechanics || jsonb_build_object('weapon',
         '{"magical": true}'::jsonb
         || case
              when r.bonus is not null then
                jsonb_build_object('attack', r.bonus[1]::integer)
                || case when r.bonus[2] is null then '{}'::jsonb else jsonb_build_object('damage', r.bonus[1]::integer) end
              when r.named is not null then jsonb_build_object('attack', r.named::integer, 'damage', r.named::integer)
              else '{}'::jsonb
            end)
  from read r
 where r.id = li.id;

-- Weapons whose text replaces their base's damage type ("deals Radiant damage instead of Slashing damage").
update public.library_items
   set damage_rolls = jsonb_set(damage_rolls::jsonb, '{0,type}', to_jsonb(lower((regexp_match(description, '(?:which|the weapon) deals? (\w+) damage instead of'))[1])))
 where item_type = 'weapon'
   and id in ('srd_srd_sun_blade', 'srd_srd_2024_sun_blade', 'srd_vom_thirsting_scalpel', 'srd_vom_umbral_chopper', 'srd_vom_scourge_of_devotion', 'srd_a5e_mindblade')
   and jsonb_typeof(damage_rolls::jsonb) = 'array' and jsonb_array_length(damage_rolls::jsonb) > 0
   and description ~ '(?:which|the weapon) deals? \w+ damage instead of';

-- An invention's own weapon magic reaches the item it becomes, as its passive effects do.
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
      charges, recharge, description, tags, ai_provenance)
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

  insert into crafting_recipe_outputs (recipe_id, item_id, library_item_id, quantity, position)
  values (v_recipe, v_output_item, v_output_library, greatest(coalesce((v_draft ->> 'quantity')::int, 1), 1), 0);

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

    insert into crafting_recipe_ingredients (recipe_id, item_id, library_item_id, quantity, position)
    values (v_recipe, v_ing_item, v_ing_library, greatest(coalesce((v_ing ->> 'quantity')::int, 1), 1), v_pos);
    v_pos := v_pos + 1;
  end loop;

  return v_recipe;
end;
$$;
