-- #1292 PR 6c: the table tables take the audience value.
--
-- `notes`, `puzzle_rooms`, `crafting_recipes`, `scriptorium_documents` (books and handouts) and `npc_memories` each held
-- `player_visible_to uuid[]` and a `shared_with_party` latch that `stamp_shared_with_party` derived from the list and
-- `reconcile_party_shares` widened on every party change (the latch tables of PR 6; PR 6b did the world tables). Each
-- now holds the one value 6a and 6b gave the others:
--
--   audience         public.audience not null default 'nobody'    nobody | party | members
--   audience_members uuid[]          not null default '{}'        the named characters, only for 'members'
--   check ((audience = 'members') = (cardinality(audience_members) > 0))
--
-- The three questions CLAUDE.md asks before a column is added:
--   1. Where does this fact live today? In `player_visible_to` + `shared_with_party` on these same rows, and nowhere
--      else (`puzzle_rooms.shared_hints` is "what", a different fact, and stays).
--   2. Why can no existing table hold it? It is a column on the row it describes, so no table is added.
--   3. What does it replace? Both columns on all five tables and their ten `zzz_shared_with_party_*` triggers, dropped
--      here with every reader and writer moved in this file, so a stale `= any (x.player_visible_to)` fails loudly.
--
-- NAME CLASH. `scriptorium_documents` already had a text column `audience` ('dm' | 'players'): who an authored book is
-- DRAWN FOR (#1226 story 8). That is a different fact from who may read the row, so it is not folded into the new
-- column; it is renamed `drawn_for` (beside `drawn_from`) and its check with it, and the enum takes the name.
--
-- Data. `shared_with_party` true becomes 'party'; otherwise a non-empty list becomes 'members' with that list; an empty
-- list becomes 'nobody'. A list that names everyone but whose latch is false stays 'members' (a guess would widen who
-- reads a row). Decision 2 (a fallen character's player keeps what the party was told) changes no row: it is read
-- through in_audience, so a note shared with the party after a character fell now reaches that character's player.
--
-- Players read notes, puzzles, recipes through projections that return the row; those return `audience` and an EMPTY
-- `audience_members` (a player is told whether a row is theirs, never who else it is shown to). Handouts and memories
-- return their explicit columns only. A player's direct read of `crafting_recipes` (its select policy) is the one table
-- read that still returns the pair; it is the same exposure `deities` and `pantheons` have had since 6b.
--
-- `reconcile_party_shares` and `stamp_shared_with_party` stay for canon_entries and canon_lore_passages until 6d.
-- Ring triggers and `live_sync_registry` are unchanged: no table is added.

-- The old text `audience` of a book is who it is drawn for.
alter table public.scriptorium_documents rename column audience to drawn_for;
alter table public.scriptorium_documents rename constraint scriptorium_documents_audience to scriptorium_documents_drawn_for;

alter table public.notes
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.puzzle_rooms
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.crafting_recipes
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.scriptorium_documents
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.npc_memories
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';

-- The mapping changes no one's row as far as the app is concerned: keep updated_at (an editor's optimistic lock),
-- the stamp triggers and the rings out of it.
alter table public.notes disable trigger user;
alter table public.puzzle_rooms disable trigger user;
alter table public.crafting_recipes disable trigger user;
alter table public.scriptorium_documents disable trigger user;
alter table public.npc_memories disable trigger user;

update public.notes
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.puzzle_rooms
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.crafting_recipes
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.scriptorium_documents
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.npc_memories
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;

alter table public.notes enable trigger user;
alter table public.puzzle_rooms enable trigger user;
alter table public.crafting_recipes enable trigger user;
alter table public.scriptorium_documents enable trigger user;
alter table public.npc_memories enable trigger user;

alter table public.notes add constraint notes_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.puzzle_rooms add constraint puzzle_rooms_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.crafting_recipes add constraint crafting_recipes_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.scriptorium_documents add constraint scriptorium_documents_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.npc_memories add constraint npc_memories_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));

-- Everything that named an old column goes before the columns do.
drop policy crafting_recipes_select on public.crafting_recipes;
drop trigger notes_record_reveals on public.notes;
drop trigger puzzle_rooms_record_reveals on public.puzzle_rooms;
drop trigger scriptorium_documents_record_reveals on public.scriptorium_documents;
drop trigger zzz_shared_with_party_insert on public.notes;
drop trigger zzz_shared_with_party_update on public.notes;
drop trigger zzz_shared_with_party_insert on public.puzzle_rooms;
drop trigger zzz_shared_with_party_update on public.puzzle_rooms;
drop trigger zzz_shared_with_party_insert on public.crafting_recipes;
drop trigger zzz_shared_with_party_update on public.crafting_recipes;
drop trigger zzz_shared_with_party_insert on public.scriptorium_documents;
drop trigger zzz_shared_with_party_update on public.scriptorium_documents;
drop trigger zzz_shared_with_party_insert on public.npc_memories;
drop trigger zzz_shared_with_party_update on public.npc_memories;
drop index public.scriptorium_documents_shared_idx;
alter table public.scriptorium_documents drop constraint scriptorium_documents_share_needs_campaign;

alter table public.notes drop column player_visible_to, drop column shared_with_party;
alter table public.puzzle_rooms drop column player_visible_to, drop column shared_with_party;
alter table public.crafting_recipes drop column player_visible_to, drop column shared_with_party;
alter table public.scriptorium_documents drop column player_visible_to, drop column shared_with_party;
alter table public.npc_memories drop column player_visible_to, drop column shared_with_party;

create index scriptorium_documents_shared_idx on public.scriptorium_documents (campaign_id) where audience <> 'nobody';
alter table public.scriptorium_documents add constraint scriptorium_documents_share_needs_campaign
  check (campaign_id is not null or audience = 'nobody');

create policy crafting_recipes_select on public.crafting_recipes for select using (
  ((select auth.uid()) = user_id)
  or (campaign_id is not null and private.is_campaign_member(campaign_id)
      and private.in_audience(audience, audience_members, private.reader_of(campaign_id)))
  or (campaign_id is not null and private.is_campaign_dm(campaign_id))
  or (campaign_id is null and user_id = any ((select private.dm_library_authors())::uuid[])));

-- ── Reveal-log triggers: who in the audience learned it (the party at the table; a later joiner inherits, silently) ──
CREATE OR REPLACE FUNCTION private.record_note_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.campaign_id is null or new.audience = 'nobody' then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.in_audience(new.audience, new.audience_members, pm.id)),
    p_note_id => new.id);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.record_puzzle_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.campaign_id is null or new.audience = 'nobody' then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.in_audience(new.audience, new.audience_members, pm.id)),
    p_puzzle_id => new.id);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_handout_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.campaign_id is null or new.audience = 'nobody' then
    return null;
  end if;
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.in_audience(new.audience, new.audience_members, pm.id)),
    p_document_id => new.id);
  return null;
end;
$function$;

create trigger notes_record_reveals
  after insert or update of audience, audience_members on public.notes
  for each row execute function private.record_note_reveals();
create trigger puzzle_rooms_record_reveals
  after insert or update of audience, audience_members on public.puzzle_rooms
  for each row execute function private.record_puzzle_reveals();
create trigger scriptorium_documents_record_reveals
  after insert or update of audience, audience_members on public.scriptorium_documents
  for each row execute function public.record_handout_reveals();

CREATE OR REPLACE FUNCTION public.signal_handout_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'UPDATE' then
    perform private.ring_campaigns(
      array(select n.campaign_id from new_rows n where n.audience <> 'nobody'
            union
            select o.campaign_id from old_rows o where o.audience <> 'nobody'),
      'scriptorium_documents');
  elsif tg_op = 'INSERT' then
    perform private.ring_campaigns(
      array(select n.campaign_id from new_rows n where n.audience <> 'nobody'),
      'scriptorium_documents');
  else
    perform private.ring_campaigns(
      array(select o.campaign_id from old_rows o where o.audience <> 'nobody'),
      'scriptorium_documents');
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.scriptorium_documents_unshare_on_rescope()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- Party member ids (and 'the party' itself) belong to one campaign. A document leaving that campaign
  -- (rescoped by the DM, or set null by the campaign's deletion) would
  -- otherwise carry ids that either mean nothing or, worse, fail the CHECK
  -- above and block deleting the campaign.
  if new.campaign_id is distinct from old.campaign_id then
    new.audience := 'nobody';
    new.audience_members := '{}'::uuid[];
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.normalize_npc_memory()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' and new.user_id is not null then
    new.user_id := old.user_id;
  end if;
  select n.campaign_id into new.campaign_id from public.npcs n where n.id = new.npc_id;
  if new.campaign_id is null then
    raise exception 'A memory belongs to an NPC in a campaign';
  end if;
  new.body := btrim(new.body);
  new.party_member_ids := array(
    select pm.id from public.party_members pm
     where pm.campaign_id = new.campaign_id and pm.id = any (new.party_member_ids)
     order by pm.id);
  -- Named members are the campaign's own characters; none left (or an audience that names nobody) is nobody.
  new.audience_members := case when new.audience = 'members' then array(
    select pm.id from public.party_members pm
     where pm.campaign_id = new.campaign_id and private.in_audience('members'::public.audience, new.audience_members, pm.id)
     order by pm.id) else '{}'::uuid[] end;
  if new.audience = 'members' and cardinality(new.audience_members) = 0 then
    new.audience := 'nobody';
  end if;
  if new.secret_entity_id is not null and not (
    case new.secret_entity_type
      when 'location' then exists (select 1 from public.locations x where x.id = new.secret_entity_id and x.campaign_id = new.campaign_id)
      when 'item'     then exists (select 1 from public.items x where x.id = new.secret_entity_id and x.campaign_id = new.campaign_id)
      when 'puzzle'   then exists (select 1 from public.puzzle_rooms x where x.id = new.secret_entity_id and x.campaign_id = new.campaign_id)
      when 'note'     then exists (select 1 from public.notes x where x.id = new.secret_entity_id and x.campaign_id = new.campaign_id)
      when 'faction'  then exists (select 1 from public.factions x where x.id = new.secret_entity_id and x.campaign_id = new.campaign_id)
      when 'quest'    then exists (select 1 from public.quests x where x.id = new.secret_entity_id and x.campaign_id = new.campaign_id)
      else false
    end) then
    raise exception 'A memory can only disclose a secret from its own campaign';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.is_puzzle_player_visible(p_puzzle_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from puzzle_rooms p
    where p.id = p_puzzle_id
      and private.in_audience(p.audience, p.audience_members, private.reader_of(p.campaign_id))
  );
$function$;

CREATE OR REPLACE FUNCTION public.get_craftable_output_items(p_campaign_id uuid)
 RETURNS TABLE(id uuid, name text, image_url text, image_focal_point jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with visible_recipes as (
    select r.id
    from crafting_recipes r
    where r.campaign_id = p_campaign_id
      and (
        r.user_id = (select auth.uid())
        or (
          private.is_campaign_member(r.campaign_id)
          and private.in_audience(r.audience, r.audience_members, private.reader_of(r.campaign_id))
        )
      )
  )
  select i.id, i.name, i.image_url, i.image_focal_point
  from items i
  where i.id in (
    select o.item_id from crafting_recipe_outputs o
      where o.recipe_id in (select v.id from visible_recipes v) and o.item_id is not null
    union
    select g.item_id from crafting_recipe_ingredients g
      where g.recipe_id in (select v.id from visible_recipes v) and g.item_id is not null
  );
$function$;

CREATE OR REPLACE FUNCTION public.craft_experiment(p_party_member_id uuid, p_discipline text, p_row_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_campaign uuid;
  v_rows int;
  v_hide_hints boolean;
  v_result jsonb;
begin
  v_campaign := private.craft_bench_guard(p_party_member_id, p_row_ids, false);

  if p_discipline is null then
    raise exception 'Lay out between one and eight items' using errcode = '22023';
  end if;

  -- One element per dish; a row id repeats when its stack fills several.
  v_rows := cardinality(p_row_ids);

  -- No row means the rule's default, which is on (defaultEnabled in the client registry).
  select not coalesce(
    (select cr.enabled from campaign_rules cr
      where cr.campaign_id = v_campaign and cr.rule_key = 'crafting_near_miss_hints'),
    true)
    into v_hide_hints;

  with
  placed as (
    -- One row per dish, so a stack laid twice is two dishes. Its tags come from whichever
    -- catalogue the row references. `idx` is the dish's bit (0-7) in the masks below.
    select pi.item_id, pi.library_item_id, coalesce(i.tags, li.tags) as tags,
           (d.ord - 1)::int as idx
    from unnest(p_row_ids) with ordinality as d(id, ord)
    join party_inventory pi on pi.id = d.id
    left join items i on i.id = pi.item_id
    left join library_items li on li.id = pi.library_item_id
  ),
  sized as (
    -- Only recipes within one ingredient of the laid-out count can match or be a near miss.
    -- A recipe with no ingredients cannot be found by materials at all.
    select r.id, r.name, r.created_at, count(g.id)::int as n_ing
    from crafting_recipes r
    join crafting_recipe_ingredients g on g.recipe_id = r.id
    where r.campaign_id = v_campaign
      and r.discipline = p_discipline
      and r.discoverable
      and not private.in_audience(r.audience, r.audience_members, p_party_member_id)
    group by r.id
    having count(g.id) between greatest(v_rows - 1, 1) and v_rows + 1
  ),
  fits as (
    -- Per ingredient, the bitmask of dishes that could fill it: the same item, or a row carrying
    -- all its tags. 0 means nothing laid out fits it.
    select g.recipe_id, g.position, g.id,
           coalesce(bit_or(1 << p.idx), 0) as mask
    from crafting_recipe_ingredients g
    join sized z on z.id = g.recipe_id
    left join placed p on
      (g.item_id is not null and p.item_id = g.item_id)
      or (g.library_item_id is not null and p.library_item_id = g.library_item_id)
      or (g.item_id is null and g.library_item_id is null
          and cardinality(g.tags) > 0 and p.tags @> g.tags)
    group by g.recipe_id, g.position, g.id
  ),
  scored as (
    -- One aggregated pass, then the matching on at most eight bits per recipe
    -- (private.craft_max_matching). An earlier recursive-CTE version scanned the unindexed edge
    -- list per search state and took seconds on a campaign of hundreds of broad-tag recipes
    -- (audit, 24 Oct 2026); this one is linear in the recipes and cheap per recipe.
    select z.id, z.name, z.created_at, z.n_ing,
           private.craft_max_matching(array_agg(f.mask order by f.position, f.id), v_rows) as m
    from sized z
    join fits f on f.recipe_id = z.id
    group by z.id, z.name, z.created_at, z.n_ing
  )
  select coalesce(
    (select jsonb_build_object('result', 'match', 'recipe_id', sc.id, 'name', sc.name)
       from scored sc
      where sc.n_ing = v_rows and sc.m = v_rows
      order by sc.created_at, sc.id
      limit 1),
    case
      when not v_hide_hints and exists (select 1 from scored sc where sc.n_ing = v_rows + 1 and sc.m = v_rows)
        then jsonb_build_object('result', 'near', 'hint', 'missing')
      when not v_hide_hints and exists (select 1 from scored sc where sc.n_ing = v_rows - 1 and sc.m = sc.n_ing)
        then jsonb_build_object('result', 'near', 'hint', 'extra')
      else jsonb_build_object('result', 'none')
    end
  ) into v_result;

  if v_result ->> 'result' = 'match' then
    -- The reveal: the character joins the recipe's audience, so RLS lets the player read it
    -- from now on. The row's ring triggers tell every open client.
    -- Guarded so two simultaneous matches append the character once, and pinned to the campaign.
    update crafting_recipes
       set audience = private.audience_after_adding(audience, audience_members, array[p_party_member_id]),
           audience_members = private.audience_members_after_adding(audience, audience_members, array[p_party_member_id])
     where id = (v_result ->> 'recipe_id')::uuid
       and campaign_id = v_campaign
       and not private.in_audience(audience, audience_members, p_party_member_id);
  end if;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION private.materialise_crafting_invention(p_invention_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      attunement_requirements, weight, cost, damage_rolls, armor_class, properties,
      charges, recharge, description, tags, ai_provenance)
    values (
      v_owner, v_row.campaign_id, v_new ->> 'name', v_new ->> 'item_type', v_new ->> 'subtype',
      v_new ->> 'rarity', coalesce((v_new ->> 'requires_attunement')::boolean, false),
      v_new ->> 'attunement_requirements', (v_new ->> 'weight')::numeric, v_new ->> 'cost',
      case when jsonb_typeof(v_new -> 'damage_rolls') = 'array' then v_new -> 'damage_rolls' end,
      v_new ->> 'armor_class',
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
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_notes(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF notes
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_reader uuid := private.reader_of(p_campaign_id, p_play_as_member_id);
begin
  return query
  select
    n.id,
    n.user_id,
    n.title,
    private.withhold_secret_blocks(n.content),
    n.tags,
    n.is_pinned,
    n.created_at,
    n.updated_at,
    n.campaign_id,
    n.session_start_year,
    n.session_start_month,
    n.session_start_day,
    n.session_end_year,
    n.session_end_month,
    n.session_end_day,
    n.session_real_date,
    n.linked_calendar_event_id,
    n.sort_order,
    n.ai_provenance,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    n.session_id,
    -- The reading (below): a player hears a note they may read, so they are told it has one.
    n.reading_hash,
    n.reading_voice,
    n.reading_chars,
    n.reading_at,
    n.audience,                                            -- audience (#1292 6c): nobody, the party or members
    '{}'::uuid[]                                           -- audience_members: the other characters' ids are not the reader's to see
  from notes n
  where n.campaign_id = p_campaign_id
    and private.in_audience(n.audience, n.audience_members, v_reader);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_puzzles(p_campaign_id uuid DEFAULT NULL::uuid, p_puzzle_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF puzzle_rooms
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$

declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  -- A DM plays one character, in that character's campaign (asked for by id, with no campaign named, the character's
  -- own); reader_of refuses a non-DM that names one, and a character of another campaign. Anyone else reads as their
  -- own seat, row by row.
  if p_play_as_member_id is not null then
    v_play_campaign := coalesce(p_campaign_id, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;

  return query select
    p.id,
    p.user_id,
    p.name,
    p.puzzle_type,
    p.difficulty,
    private.withhold_secret_blocks(p.description),   -- player-facing "The Room" setup
    null::text,                          -- solution (DM-only)
    -- hints: keep only the entries the DM has revealed via shared_hints
    coalesce((
      select jsonb_agg(h order by (h->>'order')::int)
      from jsonb_array_elements(coalesce(p.hints, '[]'::jsonb)) h
      where (h->>'order')::int = any (coalesce(p.shared_hints, array[]::int[]))
    ), '[]'::jsonb),
    p.skill_checks,                      -- skill + DC are shown to players
    null::text,                          -- success_outcome (DM-only)
    null::text,                          -- failure_consequence (DM-only)
    p.image_url,
    p.image_focal_point,
    p.tags,
    null::text,                          -- notes (DM-only)
    p.created_at,
    p.updated_at,
    p.campaign_id,
    p.shared_hints,
    private.withhold_secret_blocks(p.read_aloud),
    null::uuid,                          -- location_id (DM-only anchor)
    null::uuid,                          -- dungeon_feature_id (DM-only anchor)
    p.ai_provenance,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    null::text,                           -- library_dungeon_feature_id (#1060): DM-only anchor
    p.audience,                                            -- audience (#1292 6c): nobody, the party or members
    '{}'::uuid[]                                           -- audience_members: the other characters' ids are not the reader's to see
  from puzzle_rooms p
  where p.campaign_id is not null
    and (p_campaign_id is null or p.campaign_id = p_campaign_id)
    and (p_puzzle_id   is null or p.id = p_puzzle_id)
    and (v_play_campaign is null or p.campaign_id = v_play_campaign)
    and private.in_audience(p.audience, p.audience_members, coalesce(v_play_as, private.reader_of(p.campaign_id)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_recipes(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF crafting_recipes
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reader uuid;
begin
  if not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  return query
    select r.id, r.user_id, r.campaign_id, r.name, r.description, r.discipline, r.dc, r.crafting_time, r.created_at,
           r.updated_at, r.requires_proficiency, r.requires_tools, r.crafting_time_unit, r.ai_provenance, r.image_url,
           r.image_focal_point, r.discoverable,
           r.audience,                                    -- audience (#1292 6c)
           '{}'::uuid[]                                   -- audience_members: not the reader's to see
      from public.crafting_recipes r
     where r.campaign_id = p_campaign_id
       and private.in_audience(r.audience, r.audience_members, v_reader)
     order by r.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_handouts(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, title text, doc_type text, campaign_id uuid, kind text, theme text, updated_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_reader uuid;
begin
  if not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- The caller's seat, or the character the campaign's DM plays (a non-DM that names one is refused by reader_of).
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  if v_reader is null then
    -- A DM who plays no one reads as nobody; a member with no seat is refused, as before.
    if not coalesce(private.is_campaign_dm(p_campaign_id), false) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    return;
  end if;

  return query
    select d.id, d.title, d.doc_type, d.campaign_id, d.kind, d.theme, d.updated_at, d.created_at
      from public.scriptorium_documents d
     where d.campaign_id = p_campaign_id
       and private.in_audience(d.audience, d.audience_members, v_reader)
     order by d.updated_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_handout(p_document_id uuid, p_chapter_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_doc public.scriptorium_documents;
  v_chapter public.scriptorium_chapters;
  v_content jsonb;
begin
  select * into v_doc from public.scriptorium_documents d where d.id = p_document_id;
  if not found or v_doc.campaign_id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- A player read: the caller reads as their seat. The DM's own screens (the Scriptorium) read the documents table.
  if not private.in_audience(v_doc.audience, v_doc.audience_members, private.reader_of(v_doc.campaign_id, p_play_as_member_id)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select * into v_chapter
    from public.scriptorium_chapters c
   where c.document_id = v_doc.id and (p_chapter_id is null or c.id = p_chapter_id)
   order by c.position, c.created_at
   limit 1;

  if v_chapter.id is not null then
    v_content := private.strip_secret_nodes(v_chapter.content);
  end if;

  return jsonb_build_object(
    'id', v_doc.id,
    'title', v_doc.title,
    'kind', v_doc.kind,
    'doc_type', v_doc.doc_type,
    'campaign_id', v_doc.campaign_id,
    'theme', v_doc.theme,
    'paper_tone', v_doc.paper_tone,
    'page_dressing', v_doc.page_dressing,
    'updated_at', v_doc.updated_at,
    'chapters', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'position', c.position, 'title', c.title)
                                           order by c.position, c.created_at), '[]'::jsonb)
                   from public.scriptorium_chapters c where c.document_id = v_doc.id),
    'chapter', case when v_chapter.id is null then null else jsonb_build_object(
                 'id', v_chapter.id,
                 'title', v_chapter.title,
                 'content', v_content,
                 'art', (select coalesce(jsonb_agg(jsonb_build_object(
                                   'blockId', f.item -> 'anchor' ->> 'blockId',
                                   'src', f.item -> 'props' ->> 'src') order by f.ord), '[]'::jsonb)
                           -- Not an array (a malformed column): no art, never a failed read of the text.
                           from jsonb_array_elements(case when jsonb_typeof(v_doc.page_furniture) = 'array'
                                                          then v_doc.page_furniture else '[]'::jsonb end)
                                  with ordinality as f(item, ord)
                          where f.item ->> 'kind' = 'art'
                            and f.item -> 'anchor' ->> 'type' = 'block'
                            -- A missing id would match every block whose own id is null.
                            and coalesce(f.item -> 'anchor' ->> 'blockId', '') <> ''
                            and coalesce(f.item -> 'props' ->> 'src', '') <> ''
                            -- An edit whose bake is pending (a recipe, no bakedFor) still shows the
                            -- original or an older bake in `src`: withheld until the bake lands.
                            and not ((f.item -> 'props') ? 'illuminate'
                                     and coalesce(f.item -> 'props' ->> 'bakedFor', '') = '')
                            and jsonb_path_exists(
                                  v_content,
                                  '$.** ? (@.blockId == $id)',
                                  jsonb_build_object('id', f.item -> 'anchor' ->> 'blockId')))) end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_npc_memories(p_npc_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, npc_id uuid, kind text, body text, session_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_campaign uuid;
  v_reader uuid;
begin
  -- The NPC's campaign decides who may ask. One message for a missing NPC and a foreign one, so a caller learns
  -- nothing about campaigns they are not in.
  select n.campaign_id into v_campaign from public.npcs n where n.id = p_npc_id;
  if auth.uid() is null
     or v_campaign is null
     or not (coalesce(private.is_campaign_dm(v_campaign), false) or coalesce(private.is_campaign_member(v_campaign), false)) then
    raise exception 'Not authorized';
  end if;
  -- The caller's seat, or the character the campaign's DM plays (a non-DM that names one is refused by reader_of).
  v_reader := private.reader_of(v_campaign, p_play_as_member_id);
  if v_reader is null then
    -- A DM who plays no one reads as nobody; a member with no seat is refused, as before.
    if not coalesce(private.is_campaign_dm(v_campaign), false) then
      raise exception 'Not authorized';
    end if;
    return;
  end if;

  return query
    select m.id, m.npc_id, m.kind, m.body, m.session_id, m.created_at
      from public.npc_memories m
     where m.npc_id = p_npc_id
       and m.campaign_id = v_campaign
       and private.in_audience(m.audience, m.audience_members, v_reader)
     order by m.created_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_unread(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, entity_id uuid, revealed_at timestamp with time zone, read_at timestamp with time zone, title text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_uid uuid := (select auth.uid());
  v_member uuid;
  v_seated timestamptz;
  v_owner boolean;
begin
  if v_uid is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.campaign_members cm where cm.campaign_id = p_campaign_id and cm.user_id = v_uid) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- The reader: the seat, or the character a DM plays (reader_of refuses a non-DM that names one, and a character of
  -- another campaign). What is news to it depends on when the caretaker's player took the seat and whether they own
  -- the character, which only this read needs, so it stays here.
  v_member := private.reader_of(p_campaign_id, p_play_as_member_id);
  if p_play_as_member_id is not null then
    v_owner := true;
  else
    select cm.seated_at, coalesce(pm.owner_user_id = v_uid, false)
      into v_seated, v_owner
      from public.campaign_members cm
      join public.party_members pm on pm.id = cm.party_member_id
     where cm.campaign_id = p_campaign_id and cm.user_id = v_uid
     limit 1;
  end if;
  if v_member is null then
    return;
  end if;

  return query
  with mine as (
    select r.npc_id, r.location_id, r.document_id, r.note_id, r.puzzle_id, r.quest_beat_id,
           r.notice_board_id, r.notice_board_pin_id, r.discovered_monster_id, r.canon_entry_id, r.canon_passage_id,
           r.revealed_at
      from public.reveals r
     where r.campaign_id = p_campaign_id
       and r.party_member_id = v_member
       and not r.approximate
       and (v_owner or r.revealed_at > coalesce(v_seated, '-infinity'::timestamptz))
  ),
  -- A passage the DM told to me, told, and still in my audience.
  my_passages as (
    select p.id, p.entry_id, m.revealed_at
      from mine m
      join public.canon_lore_passages p on p.id = m.canon_passage_id
     where p.campaign_id = p_campaign_id
       and p.told_at is not null
       and private.in_audience(false, p.player_visible_to, v_member)
       and private.passage_by_dm(p.author_id, p.campaign_id)
  ),
  candidates as (
    select 'npc'::text as kind, n.id as entity_id, m.revealed_at, null::text as title
      from mine m join public.npcs n on n.id = m.npc_id
     where n.campaign_id = p_campaign_id
       and private.npc_shown_to(n.id, v_member)
    union all
    select 'location', l.id, m.revealed_at, null::text
      from mine m join public.locations l on l.id = m.location_id
     where l.campaign_id = p_campaign_id and private.in_audience(l.audience, l.audience_members, v_member)
    union all
    select 'handout', d.id, m.revealed_at, d.title
      from mine m join public.scriptorium_documents d on d.id = m.document_id
     where d.campaign_id = p_campaign_id and private.in_audience(d.audience, d.audience_members, v_member)
    union all
    -- A DM note or a Chronicle entry (a note filed under a session); the client tells them apart.
    select 'note', n.id, m.revealed_at, n.title
      from mine m join public.notes n on n.id = m.note_id
     where n.campaign_id = p_campaign_id and private.in_audience(n.audience, n.audience_members, v_member)
    union all
    select 'puzzle', p.id, m.revealed_at, p.name
      from mine m join public.puzzle_rooms p on p.id = m.puzzle_id
     where p.campaign_id = p_campaign_id and private.in_audience(p.audience, p.audience_members, v_member)
    union all
    -- A quest is news when a beat of it was newly shown, and only while the Quest Log lists it.
    select 'quest', q.id, max(m.revealed_at), q.title
      from mine m
      join public.quest_beats b on b.id = m.quest_beat_id
      join public.quests q on q.id = b.quest_id
     where q.campaign_id = p_campaign_id
       and q.status::text in ('active', 'completed', 'failed')
       and private.beat_seen_by(b.visibility, b.audience, b.audience_members, v_member)
     group by q.id, q.title
    union all
    -- A board is news when it went up for the character, or when a notice went up on it since.
    select 'notice_board', nb.id, max(m.revealed_at), nb.name
      from mine m
      left join public.notice_board_pins pin on pin.id = m.notice_board_pin_id
      join public.notice_boards nb on nb.id = coalesce(m.notice_board_id, pin.board_id)
     where nb.campaign_id = p_campaign_id
       and nb.is_revealed
       and (m.notice_board_pin_id is null or pin.status <> 'draft')
     group by nb.id, nb.name
    union all
    -- A monster the party discovered, revealed to this character. Unnamed: the Bestiary names it.
    select 'discovery', dm.id, m.revealed_at, null::text
      from mine m join public.discovered_monsters dm on dm.id = m.discovered_monster_id
     where dm.campaign_id = p_campaign_id
       and private.in_audience(dm.audience, dm.audience_members, v_member)
    union all
    -- A truth or a secret that was told, and that I see.
    select 'canon_told', e.id, m.revealed_at, e.title
      from mine m join public.canon_entries e on e.id = m.canon_entry_id
     where e.campaign_id = p_campaign_id
       and e.part in ('truth', 'secret')
       and e.revealed_at is not null
       and private.canon_entry_seen(e.id, v_member)
       and not (e.part = 'secret' and exists (
                  select 1 from public.canon_entries t
                   where t.id = e.became_entry_id and t.revealed_at is not null
                     and private.canon_entry_seen(t.id, v_member)))
    union all
    -- A lore entry newly shared with me, or a passage of it newly told to me: one dot per entry.
    select 'canon_lore', e.id, max(x.revealed_at), e.title
      from (select m.canon_entry_id as entry_id, m.revealed_at from mine m where m.canon_entry_id is not null
            union all
            select mp.entry_id, mp.revealed_at from my_passages mp) x
      join public.canon_entries e on e.id = x.entry_id
     where e.campaign_id = p_campaign_id
       and e.part = 'lore'
       and private.canon_entry_seen(e.id, v_member)
     group by e.id, e.title
    union all
    -- A passage the DM told on my own character's backstory. Unnamed: the Canon names it.
    select 'canon_backstory', e.id, max(mp.revealed_at), null::text
      from my_passages mp
      join public.canon_entries e on e.id = mp.entry_id
     where e.campaign_id = p_campaign_id
       and e.part = 'backstory'
       and e.party_member_id = v_member
     group by e.id
  )
  select c.kind, c.entity_id, c.revealed_at, pri.read_at, c.title
    from candidates c
    left join public.player_read_items pri
      on pri.user_id = v_uid and pri.entity_type = c.kind and pri.entity_id = c.entity_id
   where pri.read_at is null or pri.read_at < c.revealed_at;
end;
$function$;

CREATE OR REPLACE FUNCTION private.open_book_snapshot(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_book public.open_books;
  v_campaign public.campaigns;
  v_party uuid[];
  v_places jsonb := '[]'::jsonb;
  v_folk jsonb := '[]'::jsonb;
  v_factions jsonb := '[]'::jsonb;
  v_pantheons jsonb := '[]'::jsonb;
  v_deities jsonb := '[]'::jsonb;
  v_lore jsonb := '[]'::jsonb;
  v_truths jsonb := '[]'::jsonb;
  v_sessions jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
  v_names jsonb := '{}'::jsonb;
  v_cited uuid[];
  v_entry_ids uuid[];
  v_ties jsonb := '[]'::jsonb;
  v_concealed uuid[];
begin
  select * into v_book from public.open_books where campaign_id = p_campaign_id;
  if not found then
    return null;
  end if;
  select * into v_campaign from public.campaigns where id = p_campaign_id;
  -- The whole party is the party at the table (#1259): a fallen character is not someone the book waits for.
  v_party := private.active_party(p_campaign_id);

  if 'atlas' = any (v_book.chapters) then
    -- As get_player_visible_locations: description and map only when shared, DM notes and audio never, and
    -- only the pins players may see.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', l.id,
             'parent_id', l.parent_id,
             'name', l.name,
             'location_type', l.location_type,
             'player_summary', l.player_summary,
             'description', case when l.is_description_shared then private.withhold_secret_blocks(l.description) end,
             'image_url', l.image_url,
             'tags', to_jsonb(l.tags),
             'is_level', l.is_level,
             'is_battle_map', l.is_battle_map,
             'npcs_shared', l.is_npcs_shared,
             'map', case when l.is_map_shared then jsonb_build_object(
                      'url', l.map_url,
                      'layer_url', l.map_layer_url,
                      'layer_calibration', l.map_layer_calibration,
                      'plan_size', l.plan_size,
                      'scale', l.map_scale) end,
             'pins', coalesce((
                      select jsonb_agg(pin)
                        from jsonb_array_elements(coalesce(l.map_pins, '[]'::jsonb)) pin
                       where coalesce((pin->>'visible_to_players')::boolean, false)), '[]'::jsonb)
           ) order by l.sort_order nulls last, l.name), '[]'::jsonb)
      into v_places
      from public.locations l
     where l.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'location', l.id,
             l.audience = 'party', v_book.include_shared);
  end if;

  if 'folk' = any (v_book.chapters) then
    -- As get_player_visible_npcs: only the fields the DM shares, the cover while a disguise holds, the cover the
    -- party knew once it falls, and no prose (players are never shown an NPC's appearance, personality or
    -- backstory). A person whose name is not shared has no page to be on.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id,
             'name', case when s.concealed and s.disguise_name is not null then s.disguise_name else s.name end,
             'race', case when 'race' = any (s.player_visible_fields) then s.race end,
             'occupation', case when 'occupation' = any (s.player_visible_fields) then s.occupation end,
             'status', s.status,
             'relationship', s.relationship,
             'portrait_url', case
                when not ('portrait' = any (s.player_visible_fields)) then null
                when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_url
                else s.portrait_url end,
             'portrait_focal_point', case
                when not ('portrait' = any (s.player_visible_fields)) then null
                when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_focal_point
                else s.portrait_focal_point end,
             'cutout_url', case when 'portrait' = any (s.player_visible_fields) and not s.concealed then s.cutout_url end,
             'location_id', case when 'location' = any (s.player_visible_fields) then s.location_id end,
             'former_name', case when s.unmasked then s.disguise_name end,
             'former_portrait_url', case when s.unmasked and 'portrait' = any (s.player_visible_fields) then s.disguise_portrait_url end
           ) order by s.name), '[]'::jsonb)
      into v_folk
      from (
        select n.*,
          ((n.disguise_name is not null or n.disguise_portrait_url is not null) and not n.is_revealed) as concealed,
          (n.is_revealed and n.unmasked_at is not null
            and (n.disguise_name is not null or n.disguise_portrait_url is not null)) as unmasked
          from public.npcs n
         where n.campaign_id = p_campaign_id
           and 'name' = any (n.player_visible_fields)
      ) s
     where private.open_book_takes(p_campaign_id, 'npc', s.id,
             s.audience = 'party'
             -- or shared with the party through the place they live, as the projection's arm (b)
             or exists (
               select 1 from public.locations l
                where l.id = s.location_id
                  and l.is_npcs_shared
                  and l.audience = 'party'),
             v_book.include_shared);
  end if;

  if 'factions' = any (v_book.chapters) then
    -- As get_player_visible_factions: descent is the party's to know, the succession custom is not.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', f.id,
             'name', f.name,
             'faction_type', f.faction_type,
             'description', private.withhold_secret_blocks(f.description),
             'emblem_url', f.emblem_url,
             'alignment', f.alignment,
             'tags', to_jsonb(f.tags),
             'party_standing', f.party_standing,
             'descent', f.descent
           ) order by f.name), '[]'::jsonb)
      into v_factions
      from public.factions f
     where f.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'faction', f.id,
             f.audience = 'party', v_book.include_shared);
  end if;

  if 'pantheon' = any (v_book.chapters) then
    -- Players read pantheons and deities as raw rows (DM notes on them live in entity_notes, which the book never
    -- reads); the book also strips the secret blocks the raw read would show.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id,
             'name', p.name,
             'description', private.withhold_secret_blocks(p.description),
             'emblem_url', p.emblem_url,
             'tags', to_jsonb(p.tags)
           ) order by p.name), '[]'::jsonb)
      into v_pantheons
      from public.pantheons p
     where p.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'pantheon', p.id,
             p.audience = 'party', v_book.include_shared);

    select coalesce(jsonb_agg(jsonb_build_object(
             'id', d.id,
             'pantheon_id', d.pantheon_id,
             'name', d.name,
             'titles', d.titles,
             'alternate_names', to_jsonb(d.alternate_names),
             'alignment', d.alignment,
             'symbol', d.symbol,
             'symbol_image_url', d.symbol_image_url,
             'portrait_url', d.portrait_url,
             'portrait_focal_point', d.portrait_focal_point,
             'domains', to_jsonb(d.domains),
             'portfolio', d.portfolio,
             'description', private.withhold_secret_blocks(d.description),
             'tags', to_jsonb(d.tags)
           ) order by d.name), '[]'::jsonb)
      into v_deities
      from public.deities d
     where d.campaign_id = p_campaign_id
       and private.open_book_takes(p_campaign_id, 'deity', d.id,
             d.audience = 'party', v_book.include_shared);
  end if;

  if 'lore' = any (v_book.chapters) then
    -- The canon (#1226): lore the whole party can read, told as far as the whole party has been told it (the first
    -- passage with the entry, a later one once every member has heard it), and the truths known to all. Never a
    -- secret, a force, an open question or a truth known only to some.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id,
             'title', e.title,
             'lore_kind', e.lore_kind,
             'world_date', case when e.world_year is not null then jsonb_build_object(
                             'year', e.world_year, 'month', e.world_month, 'day', e.world_day) end,
             'image_url', e.image_url,
             'body', private.withhold_secret_blocks(e.body),
             'passages', (
               select coalesce(jsonb_agg(jsonb_build_object(
                        'id', p.id,
                        'title', p.title,
                        'body', private.withhold_secret_blocks(p.body)
                      ) order by p.sort_order, p.created_at), '[]'::jsonb)
                 from public.canon_lore_passages p
                where p.entry_id = e.id
                  and (p.id = (select f.id from public.canon_lore_passages f where f.entry_id = e.id
                                order by f.sort_order, f.created_at limit 1)
                       or private.open_book_whole_party(p.player_visible_to, v_party))),
             'created_at', e.created_at
           ) order by e.world_year nulls last, e.world_month nulls last, e.world_day nulls last, e.sort_order, e.title),
           '[]'::jsonb)
      into v_lore
      from public.canon_entries e
     where e.campaign_id = p_campaign_id
       and e.part = 'lore'
       and private.open_book_takes(p_campaign_id, 'canon', e.id,
             private.open_book_whole_party(e.player_visible_to, v_party), v_book.include_shared);

    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title) order by e.sort_order, e.created_at),
           '[]'::jsonb)
      into v_truths
      from public.canon_entries e
     where e.campaign_id = p_campaign_id
       and e.part = 'truth' and e.knowledge = 'all'
       and private.open_book_takes(p_campaign_id, 'canon', e.id, true, v_book.include_shared);
  end if;

  if 'chronicle' = any (v_book.chapters) then
    -- The Chronicle: a note linked to a session is that session's chronicle entry (#1226 story 6), with the session.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', n.id,
             'title', n.title,
             'content', private.withhold_secret_blocks(n.content),
             'tags', to_jsonb(n.tags),
             'session', case when cs.id is not null then jsonb_build_object(
                          'number', cs.number, 'title', cs.title, 'played_on', cs.played_on) end,
             'date', case when n.session_start_year is not null then jsonb_build_object(
                       'year', n.session_start_year, 'month', n.session_start_month, 'day', n.session_start_day,
                       'end_year', n.session_end_year, 'end_month', n.session_end_month, 'end_day', n.session_end_day) end,
             'real_date', n.session_real_date,
             'created_at', n.created_at
           ) order by cs.number nulls last, n.session_real_date nulls last, n.created_at), '[]'::jsonb)
      into v_sessions
      from public.notes n
      left join public.campaign_sessions cs on cs.id = n.session_id
     where n.campaign_id = p_campaign_id
       and n.session_id is not null
       and private.open_book_takes(p_campaign_id, 'note', n.id,
             n.audience = 'party', v_book.include_shared);

    -- The calendar players already read (calendar_events_select): shown events and every session. Never the
    -- DM's links to quests, encounters or places.
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id,
             'title', e.title,
             'description', private.withhold_secret_blocks(e.description),
             'event_type', e.event_type,
             'year', e.year, 'month', e.month, 'day', e.day,
             'festival_day', e.festival_day,
             'is_multi_day', e.is_multi_day,
             'end_year', e.end_year, 'end_month', e.end_month, 'end_day', e.end_day,
             'color', e.color
           ) order by e.year nulls last, e.month nulls last, e.day nulls last), '[]'::jsonb)
      into v_events
      from public.calendar_events e
     where e.campaign_id = p_campaign_id
       and (e.player_visible or e.event_type = 'session');
  end if;

  -- Rich text mentions people and places by id only (entityMention stores no label), so the book carries a
  -- name for every id its own pages cite, when the whole table can already read that name: the party's
  -- characters, people under their cover, places and factions. Only cited ids: an entry the DM took out keeps
  -- its name out of the book unless released text names it. A mention of anything else stays unnamed.
  -- Cited means an entityMention in the released text, nothing else: a place's parent_id, a pin or a file name
  -- also hold ids, and reading those would name a place the DM took out (#1085 audit).
  select coalesce(array_agg(distinct c.id), '{}'::uuid[])
    into v_cited
    from (
      select jsonb_path_query(v_places, '$[*].description') #>> '{}' as doc
      union all select jsonb_path_query(v_factions, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_pantheons, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_deities, '$[*].description') #>> '{}'
      union all select jsonb_path_query(v_lore, '$[*].body') #>> '{}'
      union all select jsonb_path_query(v_lore, '$[*].passages[*].body') #>> '{}'
      union all select jsonb_path_query(v_sessions, '$[*].content') #>> '{}'
      union all select jsonb_path_query(v_events, '$[*].description') #>> '{}'
    ) t
    cross join lateral unnest(private.open_book_mentions(t.doc)) as c(id);

  select coalesce(jsonb_object_agg(x.id::text, x.name), '{}'::jsonb)
    into v_names
    from (
      select pm.id, pm.name from public.party_members pm where pm.campaign_id = p_campaign_id
      union all
      select n.id,
             case when (n.disguise_name is not null or n.disguise_portrait_url is not null) and not n.is_revealed
                       and n.disguise_name is not null
                  then n.disguise_name else n.name end
        from public.npcs n
       where n.campaign_id = p_campaign_id
         and 'name' = any (n.player_visible_fields)
         and (n.audience = 'party'
              or exists (
                select 1 from public.locations l
                 where l.id = n.location_id
                   and l.is_npcs_shared
                   and l.audience = 'party'))
      union all
      select l.id, l.name from public.locations l
       where l.campaign_id = p_campaign_id and l.audience = 'party'
      union all
      select f.id, f.name from public.factions f
       where f.campaign_id = p_campaign_id and f.audience = 'party'
    ) x
   where x.name is not null
     and x.id = any (v_cited);

  -- World Web (#1084): the ties between two entries that are both in the book, as cross-references. The book
  -- never runs ahead of the table: a link only once the whole party knows it, a record by the rule the player
  -- projection already applies (a membership once the whole party knows it, never a disguised NPC's; a home only where
  -- the NPC's location is shared).
  -- A tie to anything not in this release is left out, so a reader can follow every one to its page.
  select coalesce(array_agg(distinct x.id), '{}'::uuid[]) into v_entry_ids
    from (
      select (e->>'id')::uuid as id from jsonb_array_elements(v_places) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_folk) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_factions) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_deities) e
      union all select (e->>'id')::uuid from jsonb_array_elements(v_lore) e
    ) x;

  -- A disguised NPC is in the book under the cover; the true one's allegiances and family stay out until it falls.
  select coalesce(array_agg(n.id), '{}'::uuid[]) into v_concealed
    from public.npcs n
   where n.campaign_id = p_campaign_id and not n.is_revealed
     and (n.disguise_name is not null or n.disguise_portrait_url is not null);

  select coalesce(jsonb_agg(jsonb_build_object(
           'source', t.source, 'type', t.type,
           'from_kind', t.from_kind, 'from_id', t.from_id, 'to_kind', t.to_kind, 'to_id', t.to_id,
           'told', t.told)
           order by t.source, t.type, t.from_id, t.to_id), '[]'::jsonb)
    into v_ties
    from (
      select 'link' as source, l.type, l.from_kind, l.from_id, l.to_kind, l.to_id, nullif(l.told, '') as told
        from public.world_links l
       where l.campaign_id = p_campaign_id and l.audience = 'party'
      union all
      select 'membership', 'member_of', 'npc', m.npc_id, 'faction', m.faction_id, null
        from public.faction_npcs m join public.factions f on f.id = m.faction_id
       where f.campaign_id = p_campaign_id
         and m.audience = 'party'
         and m.npc_id <> all (v_concealed)
      union all
      select 'npc_home', 'lives_in', 'npc', n.id, 'location', n.location_id, null
        from public.npcs n
       where n.campaign_id = p_campaign_id and n.location_id is not null and 'location' = any (n.player_visible_fields)
      union all
      select 'seat', 'seat', 'faction', f.id, 'location', f.seat_location_id, null
        from public.factions f where f.campaign_id = p_campaign_id and f.seat_location_id is not null
      union all
      select 'kin', k.kind || '_of', 'npc', k.from_npc_id, 'npc', k.to_npc_id, null
        from public.kin_links k
       where k.campaign_id = p_campaign_id and k.from_npc_id is not null and k.to_npc_id is not null
         and k.from_npc_id <> all (v_concealed) and k.to_npc_id <> all (v_concealed)
    ) t
   where t.from_id = any (v_entry_ids) and t.to_id = any (v_entry_ids);

  return jsonb_build_object(
    'v', 2,
    'book', jsonb_build_object(
      'title', v_book.title,
      'subtitle', v_book.subtitle,
      'cover_art', v_book.cover_art,
      'cover_image_url', v_book.cover_image_url,
      'leather', v_book.leather,
      'chapters', to_jsonb(v_book.chapters),
      'campaign_name', v_campaign.name),
    'calendar', jsonb_build_object(
      'calendar_id', v_campaign.calendar_id,
      'custom_calendar', v_campaign.custom_calendar,
      'current', jsonb_build_object('year', v_campaign.current_year, 'month', v_campaign.current_month, 'day', v_campaign.current_day)),
    'places', v_places,
    'folk', v_folk,
    'factions', v_factions,
    'pantheons', v_pantheons,
    'deities', v_deities,
    'lore', v_lore,
    'truths', v_truths,
    'sessions', v_sessions,
    'events', v_events,
    'names', v_names,
    'ties', v_ties,
    'stats', jsonb_build_object(
      'places', jsonb_array_length(v_places),
      'folk', jsonb_array_length(v_folk),
      'factions', jsonb_array_length(v_factions),
      'pantheons', jsonb_array_length(v_pantheons),
      'deities', jsonb_array_length(v_deities),
      'lore', jsonb_array_length(v_lore),
      'truths', jsonb_array_length(v_truths),
      'sessions', jsonb_array_length(v_sessions),
      'events', jsonb_array_length(v_events))
  );
end;
$function$;

-- share_handout runs as the DM, so it may call private.active_party only with this grant. The helper is SECURITY
-- INVOKER: a caller reads party_members and character_memorials through their own RLS, exactly as an inline copy of
-- the query would, and PostgREST does not publish `private`. The 25 Nov revoke (20261125222311) protected nothing;
-- one rule for "the party at the table" beats a second copy that can drift from it.
grant execute on function private.active_party(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.share_handout(p_document_id uuid, p_party_member_ids uuid[], p_dry_run boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_doc record;
  v_members uuid[];
  v_reveals jsonb;
  v_before uuid[];
  v_party uuid[];
  v_after public.audience;
begin
  select d.id, d.user_id, d.campaign_id, d.audience, d.audience_members
    into v_doc
    from public.scriptorium_documents d
   where d.id = p_document_id;

  -- Any DM of the document's campaign, its author or not (#590): a co-DM
  -- running the session hands over the owner's handouts.
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if v_doc.campaign_id is null then
    raise exception 'Only a campaign''s document can be shared with its players' using errcode = '22023';
  end if;
  if not coalesce(private.is_campaign_dm(v_doc.campaign_id), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct pm.id), '{}') into v_members
    from public.party_members pm
   where pm.campaign_id = v_doc.campaign_id
     and pm.id = any (coalesce(p_party_member_ids, '{}'));

  if cardinality(v_members) <> (select count(distinct x) from unnest(coalesce(p_party_member_ids, '{}')) x) then
    raise exception 'Every recipient must be a party member of this campaign' using errcode = '22023';
  end if;

  v_reveals := private.apply_handout_reveals(v_doc.campaign_id, private.book_body(v_doc.id)::text, v_members, p_dry_run);

  -- Who holds it now, as characters: the party is every character of the campaign, named members are themselves.
  v_before := array(select pm.id from public.party_members pm
                     where pm.campaign_id = v_doc.campaign_id
                       and private.in_audience(v_doc.audience, v_doc.audience_members, pm.id));
  -- Ticking the whole party at the table is the party itself (a character who joins later is shown it too, #1259).
  v_party := private.active_party(v_doc.campaign_id);
  v_after := case
    when cardinality(v_members) = 0 then 'nobody'::public.audience
    when cardinality(v_party) > 0 and v_party <@ v_members then 'party'::public.audience
    else 'members'::public.audience
  end;

  -- Only when the audience actually changes: the write bumps updated_at, which
  -- relights every holder's "new" dot, and re-sharing to the same table (the
  -- pending-reveal banner's Reveal) changes nothing they can read.
  if not p_dry_run
     and not (v_doc.audience = v_after
              and (v_after <> 'members'
                   or (v_doc.audience_members @> v_members and v_doc.audience_members <@ v_members))) then
    update public.scriptorium_documents
       set audience = v_after,
           audience_members = case when v_after = 'members' then v_members else '{}'::uuid[] end
     where id = v_doc.id;
  end if;

  return v_reveals || jsonb_build_object(
    'added', to_jsonb(array(select x from unnest(v_members) x except select y from unnest(v_before) y)),
    -- Only who loses read: a party audience shows every character of the campaign, so re-sharing a party handout to
    -- the active party removes no one, however many fallen characters were in v_before.
    'removed', case when v_after = 'party' then '[]'::jsonb
                    else to_jsonb(array(select y from unnest(v_before) y except select x from unnest(v_members) x)) end);
end;
$function$;

CREATE OR REPLACE FUNCTION private.perform_quest_consequence(p_event_id uuid, p_year integer, p_month integer, p_day integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_ev  public.quest_consequence_events%rowtype;
  v_q   public.quests%rowtype;
  v_id  uuid;
  v_prev_rel public.npc_relationship;
  v_ladder text[] := array['hostile', 'unfriendly', 'indifferent', 'friendly', 'helpful'];
  v_idx int;
  v_step int;
  v_to text;
  v_prev_quest_status public.quest_status_enum;
  v_text text;
  v_prev_status text;
  v_doc record;
  v_added uuid[];
  v_prev_location uuid;
  v_npc public.npcs%rowtype;
  v_prev_standing public.npc_relationship;
  v_clock public.quest_clocks%rowtype;
  v_tid uuid;
begin
  select * into v_ev from public.quest_consequence_events where id = p_event_id;
  if not found or v_ev.performed_at is not null or v_ev.undone_at is not null then
    return;
  end if;
  select * into v_q from public.quests where id = v_ev.quest_id;

  if v_ev.action in ('raise', 'complete', 'fail') then
    -- Only reached for a HELD ledger verb being fired from the log: a normal
    -- one already moved the objective inline in apply_quest_consequences.
    -- Recording previous_status here, at the
    -- moment it actually happens, is what lets `previous` undo it correctly
    -- later — a held event's own columns are null until this runs.
    select status into v_prev_status
      from public.quest_objectives where id = v_ev.target_objective_id;

    update public.quest_objectives
       set status = case v_ev.action
             when 'raise' then case when status = 'dormant' then 'pending' else status end
             when 'complete' then case when status in ('dormant', 'pending') then 'complete' else status end
             when 'fail' then case when status in ('dormant', 'pending') then 'failed' else status end
           end
     where id = v_ev.target_objective_id;

    update public.quest_consequence_events
       set previous_status = v_prev_status
     where id = p_event_id;

  elsif v_ev.action = 'create_calendar_event' then
    insert into public.calendar_events (
      user_id, campaign_id, title, description, event_type,
      year, month, day, linked_quest_id, player_visible
    ) values (
      v_q.user_id, v_ev.campaign_id,
      coalesce(nullif(btrim(v_ev.action_payload ->> 'title'), ''), v_q.title),
      v_ev.action_payload ->> 'description',
      -- #1011: event_type is NOT NULL; a rule written without one (an AI
      -- spine, an import) files under quest rather than failing at fire time.
      coalesce(nullif(btrim(v_ev.action_payload ->> 'event_type'), ''), 'quest'),
      p_year, p_month, p_day, v_ev.quest_id,
      false
    ) returning id into v_id;
    update public.quest_consequence_events set calendar_event_id = v_id where id = p_event_id;

  elsif v_ev.action = 'send_broadcast' then
    insert into public.campaign_messages (campaign_id, user_id, sender_name, message, type)
    values (v_ev.campaign_id, v_q.user_id, 'Grimoire',
            coalesce(nullif(btrim(v_ev.action_payload ->> 'message'), ''),
                     'Something has changed in ' || v_q.title || '.'),
            'system')
    returning id into v_id;
    update public.quest_consequence_events set message_id = v_id where id = p_event_id;

  elsif v_ev.action = 'shift_npc_relationship' then
    select n.relationship into v_prev_rel
      from public.npcs n
     where n.id = v_ev.target_npc_id and n.campaign_id = v_ev.campaign_id;

    v_to := v_ev.action_payload ->> 'to';
    if v_to is not null then
      -- The absolute form: "becomes helpful". Unlike a step it applies from
      -- `unknown` too — the DM is stating the stance outright, not moving it
      -- from one they never set — and it records the previous value
      -- (`unknown` included) so `previous` puts it back exactly.
      if v_to <> all (v_ladder) then
        raise exception 'shift_npc_relationship: unknown stance %', v_to using errcode = '22023';
      end if;
      if v_prev_rel is not null and v_prev_rel::text <> v_to then
        update public.npcs
           set relationship = v_to::public.npc_relationship
         where id = v_ev.target_npc_id;
        update public.quest_consequence_events
           set previous_relationship = v_prev_rel
         where id = p_event_id;
      end if;
    else
      v_step := coalesce((v_ev.action_payload ->> 'step')::int, 0);
      if v_prev_rel is not null and v_prev_rel <> 'unknown' and v_step <> 0 then
        v_idx := array_position(v_ladder, v_prev_rel::text);
        v_idx := least(greatest(v_idx + v_step, 1), array_length(v_ladder, 1));
        update public.npcs
           set relationship = v_ladder[v_idx]::public.npc_relationship
         where id = v_ev.target_npc_id;
        update public.quest_consequence_events
           set previous_relationship = v_prev_rel
         where id = p_event_id;
      end if;
    end if;

  elsif v_ev.action = 'unlock_quest' then
    select q.status into v_prev_quest_status
      from public.quests q
     where q.id = v_ev.target_quest_id and q.campaign_id = v_ev.campaign_id;

    if v_prev_quest_status = 'undiscovered' then
      update public.quests set status = 'active' where id = v_ev.target_quest_id;
      -- The bridge's target quest is entered sideways: its own entry beat is
      -- the rumour the party has now caused, so surface it the same way a
      -- quest arrived at by cursor would (see the enum-rebuild comment above).
      update public.quest_beats b
         set visibility = 'rumored'
        from public.quests q
       where q.id = v_ev.target_quest_id and q.entry_beat_id = b.id and b.visibility = 'hidden';
      update public.quest_consequence_events
         set previous_quest_status = v_prev_quest_status
       where id = p_event_id;
    end if;

  elsif v_ev.action = 'grant_knowledge' then
    v_text := v_ev.action_payload ->> 'text';
    if nullif(btrim(v_text), '') is null then
      raise exception 'grant_knowledge requires action_payload.text' using errcode = '22023';
    end if;
    insert into public.player_journal_entries (
      user_id, campaign_id, title, content, category, is_private,
      ref_type, ref_id, ref_label
    ) values (
      v_q.user_id, v_ev.campaign_id, left(btrim(v_text), 120), v_text, 'discovery', false,
      'quest', v_ev.quest_id, v_q.title
    ) returning id into v_id;
    update public.quest_consequence_events set journal_entry_id = v_id where id = p_event_id;

  elsif v_ev.action = 'owe_favor' then
    v_text := v_ev.action_payload ->> 'text';
    if nullif(btrim(v_text), '') is null then
      raise exception 'owe_favor requires action_payload.text' using errcode = '22023';
    end if;
    insert into public.npc_favors (campaign_id, npc_id, quest_id, text, source_event_id, created_by)
    values (v_ev.campaign_id, v_ev.target_npc_id, v_ev.quest_id, v_text, p_event_id, auth.uid())
    returning id into v_id;
    update public.quest_consequence_events set favor_id = v_id where id = p_event_id;

  elsif v_ev.action = 'award_milestone' then
    v_text := v_ev.action_payload ->> 'text';
    if nullif(btrim(v_text), '') is null then
      raise exception 'award_milestone requires action_payload.text' using errcode = '22023';
    end if;
    insert into public.party_milestones (campaign_id, quest_id, text, source_event_id, created_by)
    values (v_ev.campaign_id, v_ev.quest_id, v_text, p_event_id, auth.uid())
    returning id into v_id;
    update public.quest_consequence_events set milestone_id = v_id where id = p_event_id;

    insert into public.campaign_messages (campaign_id, user_id, sender_name, message, type)
    values (v_ev.campaign_id, v_q.user_id, 'Grimoire', '🏅 ' || v_text, 'system')
    returning id into v_id;
    update public.quest_consequence_events set message_id = v_id where id = p_event_id;

  elsif v_ev.action = 'give_handout' then
    -- The handout reaches the whole party, through the same reveal path as a
    -- DM's own share_handout (20261004105821), so a handout a quest gives
    -- reveals exactly what one handed over by hand does. Scoped to the
    -- event's campaign: this runs as definer, and a rule naming another
    -- campaign's document must change nothing. A handout moved out of the
    -- campaign since the rule was written is simply not given.
    select d.id, d.audience, d.audience_members into v_doc
      from public.scriptorium_documents d
     where d.id = v_ev.target_document_id and d.campaign_id = v_ev.campaign_id
       and d.user_id = v_q.user_id;
    if found then
      v_added := array(
        select pm.id from public.party_members pm
         where pm.campaign_id = v_ev.campaign_id
           and not private.in_audience(v_doc.audience, v_doc.audience_members, pm.id));
      -- The whole party holds it after this (those who had it, plus those added).
      perform private.apply_handout_reveals(
        v_ev.campaign_id, private.book_body(v_doc.id)::text,
        array(select pm.id from public.party_members pm where pm.campaign_id = v_ev.campaign_id), false);
      -- Nobody new: no write, or updated_at would relight every holder's dot.
      if cardinality(v_added) > 0 then
        update public.scriptorium_documents
           set audience = private.audience_after_adding(v_doc.audience, v_doc.audience_members, v_added),
               audience_members = private.audience_members_after_adding(v_doc.audience, v_doc.audience_members, v_added)
         where id = v_doc.id;
      end if;
      -- The undo handle: only the recipients this event added, so undoing it
      -- never takes the handout from someone the DM gave it to by hand.
      update public.quest_consequence_events set handout_member_ids = v_added where id = p_event_id;
    end if;

  elsif v_ev.action = 'tick_clock' then
    -- Only reached for a HELD tick fired from the log; an unheld one moved
    -- the clock inline in apply_quest_consequences. Filling it here fires
    -- its rules under an assert transition of their own, as a tick from the
    -- run cockpit does.
    select * into v_clock from public.quest_clocks
     where id = v_ev.target_clock_id and campaign_id = v_ev.campaign_id for update;
    if found then
      update public.quest_consequence_events set previous_clock_filled = v_clock.filled where id = p_event_id;
      perform private.tick_quest_clock_by(v_clock.id, coalesce((v_ev.action_payload ->> 'step')::int, 1), null);
    end if;

  elsif v_ev.action = 'move_npc' then
    -- #1011. Scoped to the event's campaign on both ends: a definer must not
    -- move another campaign's NPC, or into another campaign's place.
    select n.location_id into v_prev_location
      from public.npcs n
     where n.id = v_ev.target_npc_id and n.campaign_id = v_ev.campaign_id;
    if found and exists (
      select 1 from public.locations l
       where l.id = v_ev.target_location_id and l.campaign_id = v_ev.campaign_id
    ) then
      update public.npcs set location_id = v_ev.target_location_id where id = v_ev.target_npc_id;
      update public.quest_consequence_events
         set previous_location_id = v_prev_location, npc_moved = true
       where id = p_event_id;
    end if;

  elsif v_ev.action = 'add_companion' then
    -- #1011. The same row CompanionForm seeds from an NPC: name, portrait,
    -- and the leading numbers of its stat block's HP, AC and speed. It joins
    -- the party unassigned; the DM gives it an owner on the Party page.
    select * into v_npc from public.npcs n
     where n.id = v_ev.target_npc_id and n.campaign_id = v_ev.campaign_id;
    if found then
      insert into public.companions (
        user_id, campaign_id, name, companion_type, source_type, source_npc_id,
        max_hp, current_hp, ac, speed, portrait_url, portrait_focal_point
      ) values (
        v_q.user_id, v_ev.campaign_id, v_npc.name, 'ally', 'npc', v_npc.id,
        coalesce(substring(v_npc.stat_block ->> 'hit_points' from '(\d+)')::int, 1),
        coalesce(substring(v_npc.stat_block ->> 'hit_points' from '(\d+)')::int, 1),
        coalesce(substring(v_npc.stat_block ->> 'armor_class' from '(\d+)')::int, 10),
        coalesce(substring(v_npc.stat_block ->> 'speed' from '(\d+)')::int, 30),
        v_npc.portrait_url, v_npc.portrait_focal_point
      ) returning id into v_id;
      update public.quest_consequence_events set companion_id = v_id where id = p_event_id;
    end if;

  elsif v_ev.action = 'shift_faction_standing' then
    -- #1011: the party's standing with a faction, on the NPC ladder and with
    -- the same two payload forms as shift_npc_relationship.
    select f.party_standing into v_prev_standing
      from public.factions f
     where f.id = v_ev.target_faction_id and f.campaign_id = v_ev.campaign_id;

    v_to := v_ev.action_payload ->> 'to';
    if v_to is not null then
      if v_to <> all (v_ladder) then
        raise exception 'shift_faction_standing: unknown stance %', v_to using errcode = '22023';
      end if;
      if v_prev_standing is not null and v_prev_standing::text <> v_to then
        update public.factions set party_standing = v_to::public.npc_relationship where id = v_ev.target_faction_id;
        update public.quest_consequence_events set previous_standing = v_prev_standing where id = p_event_id;
      end if;
    else
      v_step := coalesce((v_ev.action_payload ->> 'step')::int, 0);
      if v_prev_standing is not null and v_prev_standing <> 'unknown' and v_step <> 0 then
        v_idx := array_position(v_ladder, v_prev_standing::text);
        v_idx := least(greatest(v_idx + v_step, 1), array_length(v_ladder, 1));
        update public.factions set party_standing = v_ladder[v_idx]::public.npc_relationship where id = v_ev.target_faction_id;
        update public.quest_consequence_events set previous_standing = v_prev_standing where id = p_event_id;
      end if;
    end if;
  end if;

  update public.quest_consequence_events
     set performed_at = now(), held_at = null,
         performed_on_year = p_year, performed_on_month = p_month, performed_on_day = p_day
   where id = p_event_id;
end $function$;

CREATE OR REPLACE FUNCTION private.undo_quest_transition_consequences(p_transition_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
begin
  -- #1194: what a move made the players know goes back with it, but only
  -- where the beat still shows what the move set, so a DM's later change by
  -- hand stands. (Whether players see the quest follows from its beats, so
  -- there is no share to take back.)
  update public.quest_beats b
     set visibility = c.value ->> 'from'
    from public.quest_beat_transitions t
         cross join lateral jsonb_array_elements(t.visibility_changes) c
   where t.id = p_transition_id
     and b.id = (c.value ->> 'beat_id')::uuid
     and b.visibility = c.value ->> 'to';

  -- Spent: a second step back must not find this arrival again.
  update public.quest_beat_transitions
     set visibility_changes = '[]'::jsonb
   where id = p_transition_id;

  update public.quest_objectives o
  set status = first_event.previous_status
  from (
    select distinct on (ev.target_objective_id)
      ev.target_objective_id, ev.previous_status
    from public.quest_consequence_events ev
    where ev.transition_id = p_transition_id
      and ev.target_objective_id is not null
      and ev.undone_at is null
      -- A still-held event never touched the objective, so its
      -- previous_status is null — restoring it would blank the objective
      -- rather than leave it alone.
      and not (ev.held_at is not null and ev.performed_at is null)
    order by ev.target_objective_id, ev.seq
  ) first_event
  where o.id = first_event.target_objective_id;

  update public.npcs n
  set relationship = first_npc.previous_relationship
  from (
    select distinct on (ev.target_npc_id)
      ev.target_npc_id, ev.previous_relationship
    from public.quest_consequence_events ev
    where ev.transition_id = p_transition_id
      and ev.target_npc_id is not null
      and ev.previous_relationship is not null
      and ev.undone_at is null
    order by ev.target_npc_id, ev.seq
  ) first_npc
  where n.id = first_npc.target_npc_id;

  -- Undo takes an unlocked quest back to undiscovered only while it is
  -- still active: a quest the DM has since completed or failed is not
  -- yanked back by an undo elsewhere. The entry beat unlock_quest rumored
  -- stays rumored: that rumour came from the rule, not from the move's
  -- arrival, so it is not in visibility_changes.
  update public.quests q
  set status = first_quest.previous_quest_status
  from (
    select distinct on (ev.target_quest_id)
      ev.target_quest_id, ev.previous_quest_status
    from public.quest_consequence_events ev
    where ev.transition_id = p_transition_id
      and ev.target_quest_id is not null
      and ev.previous_quest_status is not null
      and ev.undone_at is null
    order by ev.target_quest_id, ev.seq
  ) first_quest
  where q.id = first_quest.target_quest_id
    and q.status = 'active';

  -- #1011's state: a clock back to where the first event found it, an NPC
  -- back to their old place, a companion the rule added removed, a
  -- faction's standing restored.
  update public.quest_clocks k
  set filled = first_clock.previous_clock_filled
  from (
    select distinct on (ev.target_clock_id)
      ev.target_clock_id, ev.previous_clock_filled
    from public.quest_consequence_events ev
    where ev.transition_id = p_transition_id
      and ev.target_clock_id is not null
      and ev.previous_clock_filled is not null
      and ev.undone_at is null
    order by ev.target_clock_id, ev.seq
  ) first_clock
  where k.id = first_clock.target_clock_id;

  update public.npcs n
  set location_id = first_move.previous_location_id
  from (
    select distinct on (ev.target_npc_id)
      ev.target_npc_id, ev.previous_location_id
    from public.quest_consequence_events ev
    where ev.transition_id = p_transition_id
      and ev.action = 'move_npc'
      and ev.npc_moved
      and ev.undone_at is null
    order by ev.target_npc_id, ev.seq
  ) first_move
  where n.id = first_move.target_npc_id;

  delete from public.companions
   where id in (select ev.companion_id from public.quest_consequence_events ev
                 where ev.transition_id = p_transition_id and ev.companion_id is not null);

  update public.factions f
  set party_standing = first_standing.previous_standing
  from (
    select distinct on (ev.target_faction_id)
      ev.target_faction_id, ev.previous_standing
    from public.quest_consequence_events ev
    where ev.transition_id = p_transition_id
      and ev.target_faction_id is not null
      and ev.previous_standing is not null
      and ev.undone_at is null
    order by ev.target_faction_id, ev.seq
  ) first_standing
  where f.id = first_standing.target_faction_id;

  delete from public.calendar_events
   where id in (select ev.calendar_event_id from public.quest_consequence_events ev
                 where ev.transition_id = p_transition_id and ev.calendar_event_id is not null);
  delete from public.campaign_messages
   where id in (select ev.message_id from public.quest_consequence_events ev
                 where ev.transition_id = p_transition_id and ev.message_id is not null);
  delete from public.player_journal_entries
   where id in (select ev.journal_entry_id from public.quest_consequence_events ev
                 where ev.transition_id = p_transition_id and ev.journal_entry_id is not null);
  delete from public.npc_favors
   where id in (select ev.favor_id from public.quest_consequence_events ev
                 where ev.transition_id = p_transition_id and ev.favor_id is not null);
  delete from public.party_milestones
   where id in (select ev.milestone_id from public.quest_consequence_events ev
                 where ev.transition_id = p_transition_id and ev.milestone_id is not null);
  -- give_handout: withdraw it from the recipients that event added. What
  -- it revealed stays revealed, as with unlock_quest's rumour above: the
  -- party has read the handout, and reading is not undone.
  -- Grouped per document first: two events giving one handout in a single
  -- transition (a beat rule and an edge rule) would otherwise each match,
  -- and UPDATE ... FROM applies only one of them.
  -- A document held by the party itself becomes the characters still holding it once those are taken out.
  update public.scriptorium_documents d
     set audience = case when cardinality(rest.ids) = 0 then 'nobody'::public.audience else 'members'::public.audience end,
         audience_members = rest.ids
    from (
      select ev.target_document_id, array_agg(m) as member_ids
        from public.quest_consequence_events ev
        cross join lateral unnest(ev.handout_member_ids) m
       where ev.transition_id = p_transition_id
         and ev.target_document_id is not null
         and ev.undone_at is null
       group by ev.target_document_id
    ) given
   cross join lateral (
      select array(
        select pm.id from public.party_members pm, public.scriptorium_documents x
         where x.id = given.target_document_id and pm.campaign_id = x.campaign_id
           and private.in_audience(x.audience, x.audience_members, pm.id)
        except
        select y from unnest(given.member_ids) y) as ids) rest
   where given.target_document_id = d.id and d.audience <> 'nobody';

  update public.quest_consequence_events
     set undone_at = now()
   where transition_id = p_transition_id and undone_at is null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.take_notice_board_pin(p_pin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_pin public.notice_board_pins;
  v_board public.notice_boards;
  v_member uuid;
  v_taker text;
  v_party uuid[];
  v_doc public.scriptorium_documents;
  v_added uuid[];
  v_what text;
  v_campaign uuid;
begin
  -- Authorize first, on the campaign alone, and only then lock: a caller outside the campaign learns nothing (a pin
  -- that does not exist is refused the same way) and holds no lock.
  select p.campaign_id into v_campaign from public.notice_board_pins p where p.id = p_pin_id;
  v_member := private.my_party_member_id(v_campaign);
  if (select auth.uid()) is null or v_campaign is null or v_member is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- Locked before anything else is read from it: two players tapping at once queue here, and the second finds it taken.
  select * into v_pin from public.notice_board_pins where id = p_pin_id for update;
  if not found or v_pin.status = 'draft' then
    raise exception 'Notice not found' using errcode = 'P0002';
  end if;
  select * into v_board from public.notice_boards where id = v_pin.board_id;
  if not v_board.is_revealed or v_board.presented_at is null then
    raise exception 'The board is not in front of the party' using errcode = '42501';
  end if;
  if v_pin.quest_id is null and v_pin.handout_id is null then
    raise exception 'This notice offers nothing to take' using errcode = '22023';
  end if;
  if v_pin.status = 'taken' then
    return jsonb_build_object(
      'outcome', 'already_taken',
      'taken_by_name', (select pm.name from public.party_members pm where pm.id = v_pin.taken_by),
      'quest_id', v_pin.quest_id,
      'handout_id', v_pin.handout_id);
  end if;

  select pm.name into v_taker from public.party_members pm where pm.id = v_member;
  update public.notice_board_pins
     set status = 'taken',
         taken_by = v_member,
         taken_at = now(),
         taken_session_number = (select s.number from public.campaign_sessions s
                                  where s.campaign_id = v_pin.campaign_id
                                    and s.started_at is not null and s.ended_at is null)
   where id = v_pin.id;

  v_party := array(select pm.id from public.party_members pm where pm.campaign_id = v_pin.campaign_id);
  if v_pin.quest_id is not null then
    perform private.reveal_quest(v_pin.campaign_id, v_pin.quest_id, null);
  end if;
  if v_pin.handout_id is not null then
    -- give_handout's share: add who lacks it, and apply the handout's own entity reveals.
    select * into v_doc from public.scriptorium_documents d
     where d.id = v_pin.handout_id and d.campaign_id = v_pin.campaign_id;
    if found then
      v_added := array(select x from unnest(v_party) x where not private.in_audience(v_doc.audience, v_doc.audience_members, x));
      perform private.apply_handout_reveals(v_pin.campaign_id, private.book_body(v_doc.id)::text, v_party, false);
      if cardinality(v_added) > 0 then
        update public.scriptorium_documents
           set audience = private.audience_after_adding(v_doc.audience, v_doc.audience_members, v_added),
               audience_members = private.audience_members_after_adding(v_doc.audience, v_doc.audience_members, v_added)
         where id = v_doc.id;
      end if;
    end if;
  end if;

  -- Worded as the player's own toast words it (noticePhrase in src/lib/noticeBoard/faces.ts).
  v_what := case when nullif(btrim(v_pin.headline), '') is null then
                   case v_pin.style when 'poster' then 'a wanted poster' when 'letter' then 'a sealed letter'
                                    when 'image' then 'a picture' else 'a notice' end
                 when v_pin.style = 'poster' then 'the wanted poster for ' || btrim(v_pin.headline)
                 else '“' || btrim(v_pin.headline) || '”' end;
  insert into public.campaign_messages (campaign_id, user_id, sender_name, message, type)
  values (v_pin.campaign_id, v_board.user_id, 'Grimoire',
          '📌 ' || coalesce(v_taker, 'Someone') || ' took ' || v_what || ' from ' || v_board.name || '.', 'system');

  return jsonb_build_object('outcome', 'taken', 'taken_by_name', v_taker,
                            'quest_id', v_pin.quest_id, 'handout_id', v_pin.handout_id);
end;
$function$;

CREATE OR REPLACE FUNCTION private.reconcile_party_shares(p_campaign_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_party uuid[];
  v_prev text := current_setting('grimoire.party_join', true);
  t text;
  v_in_campaign text;
begin
  -- A campaign being deleted takes its rows with it; touching them mid-cascade is not ours to do.
  if p_campaign_id is null or not exists (select 1 from public.campaigns c where c.id = p_campaign_id) then
    return;
  end if;
  v_party := private.active_party(p_campaign_id);
  if cardinality(v_party) = 0 then
    return;
  end if;

  perform set_config('grimoire.party_join', 'on', true);
  foreach t in array array[
    'canon_entries', 'canon_lore_passages'
  ] loop
    v_in_campaign := 'x.campaign_id = $1';
    -- Shared with the whole party: the whole party now includes the newcomer.
    execute format(
      'update public.%I x
          set player_visible_to = array(select distinct m from unnest(x.player_visible_to || $2) m order by m)
        where %s and x.shared_with_party and not ($2 <@ x.player_visible_to)', t, v_in_campaign)
      using p_campaign_id, v_party;
    -- Shared with everyone still at the table: that is the whole party now. The stamp sets the flag from the array.
    execute format(
      'update public.%I x
          set shared_with_party = true
        where %s and not x.shared_with_party and $2 <@ x.player_visible_to', t, v_in_campaign)
      using p_campaign_id, v_party;
  end loop;
  -- A truth told to all is known to the newcomer too: inherited, so approximate (the people who had it keep theirs).
  perform private.log_reveals(p_campaign_id, v_party, p_canon_entry_id => e.id)
     from public.canon_entries e
    where e.campaign_id = p_campaign_id and e.part = 'truth' and e.knowledge = 'all' and e.revealed_at is not null;
  perform set_config('grimoire.party_join', coalesce(v_prev, ''), true);
end;
$function$;

