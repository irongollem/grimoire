-- #1403: what a magic item's charges do is data, not words: when they come back, how many, and which spells the item casts
-- for how many charges.
--
-- 1. Where does this fact live today? Recharge is free text in `items.recharge` / `library_items.recharge` ("Regains 1d6+4
--    charges daily at dawn"), which the item editor re-read with a regex every time it opened; the spells an item casts are
--    `items.spell_ids`, a uuid[] that can name only a homebrew spell (library items have no such column, so a library wand
--    could not name its fireball), each costing one charge because nothing said otherwise.
-- 2. Why no new column or table: `recharge` keeps its name and becomes the structured fact (jsonb
--    { when: dawn | dusk | short_rest | long_rest, regain: "all" | dice, destroy_on_last?: true }); the spells join the
--    rules the item already carries, `mechanics.spells: [{ spell_id, cost, level? }]`, where a library row can hold them
--    too. The maximum stays `charges`; what is left stays `party_inventory.current_charges`.
-- 3. What does it replace? The recharge text (converted once below, then gone) and `items.spell_ids` (moved into
--    mechanics, then dropped). In production on 2 Dec 2026: six homebrew items had recharge text ("dawn", "3 charges at
--    dawn", "up to 3 charges at dawn", "1d4 at dusk", "no") and five had spells; no library item had either.
--
-- A backup or bundle with the old fields is translated on the way in (src/lib/campaign/legacyItems.ts).

-- The old words, read once. "no", or anything that names no time, is no recharge.
create or replace function pg_temp.recharge_of(p text) returns jsonb language sql immutable as $$
  select case
    when p is null or btrim(p) = '' then null
    when p ~* '\m(dawn|dusk|short rest|long rest)\M' then jsonb_strip_nulls(jsonb_build_object(
      'when', case
                when p ~* '\mdusk\M' then 'dusk'
                when p ~* '\mshort rest\M' then 'short_rest'
                when p ~* '\mlong rest\M' then 'long_rest'
                else 'dawn' end,
      'regain', coalesce(substring(p from '(?i)(\d+d\d+(?:\s*[+-]\s*\d+)?|\d+)\s*(?:expended\s+)?(?:charges?\s+)?(?:daily\s+)?at'), 'all'),
      'destroy_on_last', case when p ~* 'destroy' then true end))
    else null end
$$;

alter table public.items alter column recharge type jsonb using pg_temp.recharge_of(recharge);
alter table public.library_items alter column recharge type jsonb using pg_temp.recharge_of(recharge);
comment on column public.items.recharge is 'When spent charges come back and how many (#1403): { when: dawn | dusk | short_rest | long_rest, regain: "all" | dice, destroy_on_last?: true }. Null: they do not. The maximum is `charges`; what is left is `party_inventory.current_charges`.';
comment on column public.library_items.recharge is 'When spent charges come back and how many (#1403): { when: dawn | dusk | short_rest | long_rest, regain: "all" | dice, destroy_on_last?: true }. Null: they do not.';

-- The spells an item casts, at one charge each as before, into its rules.
update public.items i
   set mechanics = coalesce(i.mechanics, '{}'::jsonb) || jsonb_build_object('spells',
         (select jsonb_agg(jsonb_build_object('spell_id', s::text, 'cost', 1) order by n)
            from unnest(i.spell_ids) with ordinality as u(s, n)))
 where cardinality(i.spell_ids) > 0
   and not coalesce(i.mechanics ? 'spells', false);

alter table public.items drop column spell_ids;

-- The player's view of an item is a row of `items`: recreated without the dropped column.
create or replace function public.get_player_visible_items(p_play_as_member_id uuid DEFAULT NULL::uuid) RETURNS SETOF public.items
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$

declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  -- A DM plays one character, in that character's campaign; reader_of refuses a non-DM that names one, and a character
  -- of another campaign. Anyone else reads as their own seat, row by row.
  if p_play_as_member_id is not null then
    v_play_campaign := coalesce(null::uuid, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;
  return query
  with vault as (
    select pi.item_id,
           bool_and(pi.is_identified)  as all_identified,
           bool_and(pi.curse_revealed) as all_curse_revealed,
           -- Whether the character being read for carries a copy they have identified.
           bool_or(pi.is_identified and pi.carried_by = coalesce(v_play_as, private.my_party_member_id(pi.campaign_id))) as own_identified
    from party_inventory pi
    join campaign_members cm on cm.campaign_id = pi.campaign_id
    where cm.user_id = (select auth.uid())
      and pi.item_id is not null
    group by pi.item_id
  )
  select
    i.id,
    i.user_id,
    i.name,
    i.item_type,
    i.subtype,
    i.rarity,
    i.requires_attunement,
    i.attunement_requirements,
    i.weight,
    i.cost,
    i.damage_rolls,
    i.properties,
    i.charges,
    i.recharge,
    case when v.item_id is not null and not v.all_identified then null else private.withhold_secret_blocks(i.description) end,
    i.source,
    i.tags,
    case when v.item_id is not null and not v.all_identified then null else i.image_url end,
    i.created_at,
    i.updated_at,
    case when v.item_id is not null and not v.all_identified then null else i.image_focal_point end,
    i.weapon_range,
    i.versatile_damage,
    i.source_title,
    i.source_url,
    case when v.item_id is not null and v.all_curse_revealed then private.withhold_secret_blocks(i.curse_description) else null end,
    i.is_arcane_focus,
    private.withhold_secret_blocks(i.mundane_description),
    i.mundane_image_url,
    i.mundane_image_focal_point,
    i.bundle_items,
    i.campaign_id,
    null::text,                      -- dm_notes (DM-only)
    i.ruleset,
    i.conceptual_key,
    i.source_document_key,
    i.source_record_key,
    i.source_revision,
    i.source_license,
    i.provenance - 'imported',
    i.mastery,
    i.ai_provenance,
    case when v.item_id is not null and not v.all_identified then null else private.withhold_secret_blocks(i.content) end,
    i.content_player_writable,
    i.armor,
    -- The item's rules follow the reader's own copy: another copy still unidentified (in the party's loot) must not take the
    -- bonus off the one they know. Every reader of the rules asks each row whether it is identified.
    case when v.item_id is not null and not v.all_identified and v.own_identified is not true then '{}'::jsonb else i.mechanics end,
    case when v.item_id is not null and not v.all_identified then null else i.bases end,
    i.worn_slot,
    i.is_ration
  from items i
  left join vault v on v.item_id = i.id
  where
    exists (
      select 1
      from party_inventory pi
      join campaign_members cm on cm.campaign_id = pi.campaign_id
      where pi.item_id = i.id
        and cm.user_id = (select auth.uid())
        and (v_play_campaign is null or pi.campaign_id = v_play_campaign)
    )
    or exists (
      select 1
      from store_items si
      join locations l on l.id = si.location_id
      where si.item_id = i.id
        and (v_play_campaign is null or l.campaign_id = v_play_campaign)
        and private.in_audience(l.audience, l.audience_members, coalesce(v_play_as, private.reader_of(l.campaign_id)))
        and l.is_inventory_shared = true
        and si.visible = true
    );
end;
$$;

revoke all on function public.get_player_visible_items(uuid) from public;
grant all on function public.get_player_visible_items(uuid) to authenticated, service_role;

-- An invention's recharge is the structured fact too.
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
      (v_new ->> 'charges')::int,
      -- A recharge is data (#1403): the validator hands it over as { when, regain }, never words.
      case when jsonb_typeof(v_new -> 'recharge') = 'object' then v_new -> 'recharge' end,
      coalesce(v_new ->> 'description', ''),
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

-- The generators ask for a recharge as data too (the item generator, and an invention's charges). Words would now be
-- dropped as no recharge (src/rules/items/itemRules.ts parseItemRecharge), so the prompt asks for the shape. replace() changes
-- a prompt only where it still says the old words, so a prompt an admin rewrote is left as it is.
update public.ai_system_prompts
   set content = replace(content, '"recharge": "string or null",',
         '"recharge": {"when": "dawn" | "dusk" | "short_rest" | "long_rest", "regain": "all" or a whole number or dice like "1d6+1", "destroy_on_last": true or left out} or null,')
 where generator_type = 'item' and content like '%"recharge": "string or null",%';
update public.ai_system_prompts
   set content = replace(content, '{"kind": "charges", "max": 3}',
         '{"kind": "charges", "max": 3, "recharge": {"when": "dawn" | "dusk" | "short_rest" | "long_rest", "regain": "all" or a whole number or dice like "1d3"} or null}')
 where generator_type = 'recipe_invention' and content like '%{"kind": "charges", "max": 3}%';
