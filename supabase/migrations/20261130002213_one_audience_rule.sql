-- #1292 PR 2b: one function answers "is this member in this row's audience", and one function resolves the reader.
-- A pure refactor of who-sees-what: every test of `= any (player_visible_to)` / `= any (visible_to)` in a policy or
-- function now calls `private.in_audience`, and the readers that resolved the caller's seat on their own call
-- `private.reader_of`. Storage does not change (`player_visible_to uuid[]`, `shared_with_party`, NULL-means-everyone
-- `visible_to` all stay) and no signature changes. The proof is `supabase/tests/audience_matrix.test.sql` (PR 2a),
-- which passes unedited; `supabase/tests/audience_single_rule.test.sql` fails if a membership test is written again.
--
-- No table or column is created, so the One Fact questions have one answer: the audience is the array that already
-- holds it; this change adds readers of it, never a copy.
--
-- Disagreements between readers are PRESERVED here, each for #1292 PR 2c to resolve:
--   * reader_of's third argument keeps the "player role only" seat of deities/pantheons/factions/NPC memories;
--   * npc_is_visible_to_caller still skips the place path (npc_shown_to has it) and keeps its author branch;
--   * get_player_visible_locations still admits a shared map on the map flag alone;
--   * the DM branches ("anything shared with anyone": array_length ... is not null) stay as they are;
--   * the readers that resolve the reader in their own way (get_my_unread, the `me` CTE of the canon and lore
--     readers, world_ties_reader, the handout/memory member ids a caller may name) keep that resolution.

-- The rule. `p_everyone` is the NULL-means-everyone case (`visible_to is null`) where a table has one; elsewhere false.
create or replace function private.in_audience(p_everyone boolean, p_members uuid[], p_member uuid)
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce(p_everyone or (p_member is not null and p_member = any (p_members)), false)
$$;

-- The reader: the character a player read reads as. A DM who names a preview member reads as that member (the AI
-- table's sitting); anyone else reads as their own seat, or as nobody. `p_players_only` is the "player role only"
-- check four readers carry today (a DM seated at a character reads nothing through them); 2c removes it. It wins over
-- a preview: a read meant to give a DM nothing must not give them a previewed member's eyes either.
-- Not an authorization: it only names whose eyes a read is for, and the readers still gate on membership themselves.
create or replace function private.reader_of(
  p_campaign_id uuid,
  p_preview_member_id uuid default null,
  p_players_only boolean default false
)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_players_only
      then (select cm.party_member_id from public.campaign_members cm
             where cm.campaign_id = p_campaign_id
               and cm.user_id = (select auth.uid())
               and cm.role = 'player'
             limit 1)
    when p_preview_member_id is not null and coalesce(private.is_campaign_dm(p_campaign_id), false)
      then p_preview_member_id
    else private.my_party_member_id(p_campaign_id)
  end
$$;

-- An NPC a member is shown: named in its audience, or standing in a place that shares its NPCs with the member.
create or replace function private.npc_shown_to(p_npc_id uuid, p_member uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(exists (
    select 1 from public.npcs n
     where n.id = p_npc_id
       and (private.in_audience(false, n.player_visible_to, p_member)
            or exists (select 1 from public.locations l
                        where l.id = n.location_id and l.is_npcs_shared
                          and private.in_audience(false, l.player_visible_to, p_member)))
  ), false)
$$;

-- A faction a member is shown: named in its audience, or a member of it.
create or replace function private.faction_shown_to(p_faction_id uuid, p_member uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(exists (
    select 1 from public.factions f
     where f.id = p_faction_id
       and (private.in_audience(false, f.player_visible_to, p_member)
            or exists (select 1 from public.faction_party_members fpm
                        where fpm.faction_id = f.id and fpm.party_member_id = p_member))
  ), false)
$$;

-- Only definers call these two, as the function owner; no client reaches them.
revoke execute on function private.npc_shown_to(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.faction_shown_to(uuid, uuid) from public, anon, authenticated;

-- Policies: the four that tested the array themselves.
alter policy "crafting_recipes_select" on public.crafting_recipes using (
  ((select auth.uid()) = user_id)
  or ((campaign_id is not null) and private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.reader_of(campaign_id)))
  or ((campaign_id is not null) and private.is_campaign_dm(campaign_id))
  or ((campaign_id is null) and (user_id = any ((select private.dm_library_authors())::uuid[])))
);

alter policy "deities_select" on public.deities using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.reader_of(campaign_id, null, true)))
);

alter policy "pantheons_select" on public.pantheons using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(false, player_visible_to, private.reader_of(campaign_id, null, true)))
);

alter policy "discovered_monsters_select" on public.discovered_monsters using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(visible_to is null, visible_to, private.reader_of(campaign_id)))
);

CREATE OR REPLACE FUNCTION private.beat_seen_by(p_visibility text, p_visible_to uuid[], p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- Total: no member (a seat-less account) sees nothing.
  select p_visibility <> 'hidden' and p_member is not null
     and private.in_audience(p_visible_to is null, p_visible_to, p_member);
$function$;

CREATE OR REPLACE FUNCTION private.canon_entry_seen(p_entry_id uuid, p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce((
    select case e.part
      when 'truth' then
        e.knowledge = 'all'
        or (e.knowledge = 'some' and exists (
              select 1 from public.world_links l
               where l.from_canon_entry_id = e.id and l.type = 'known_to'
                 and (l.to_party_member_id = p_member
                      or exists (select 1 from public.faction_party_members m
                                  where m.faction_id = l.to_faction_id and m.party_member_id = p_member))))
      when 'premise' then e.premise_kind not in ('voice', 'look') and private.in_audience(false, e.player_visible_to, p_member)
      when 'lore' then private.in_audience(false, e.player_visible_to, p_member)
      when 'secret' then e.revealed_at is not null and private.in_audience(false, e.player_visible_to, p_member)
      -- A backstory is its own character's, and whoever else the DM or its player told.
      -- or a member told any of its passages (a player shares their own passages with the party; each passage still
      -- reaches only whom it was told to, get_player_lore_passages).
      when 'backstory' then p_member = e.party_member_id or private.in_audience(false, e.player_visible_to, p_member)
        or exists (select 1 from public.canon_lore_passages bp
                    where bp.entry_id = e.id and private.in_audience(false, bp.player_visible_to, p_member))
      else false
    end
      from public.canon_entries e
     where e.id = p_entry_id and p_member is not null), false)
$function$;

CREATE OR REPLACE FUNCTION private.can_see_shared_store(loc_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from locations l
    where l.id = loc_id
      and private.in_audience(false, l.player_visible_to, private.reader_of(l.campaign_id))
      and l.is_inventory_shared = true
  );
$function$;

CREATE OR REPLACE FUNCTION private.faction_is_visible_to_caller(p_faction_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  select coalesce((
    select exists (
      select 1
        from factions f
       where f.id = p_faction_id
         -- the role check stays (a DM seated at a character reads nothing here); #1292 2c decides
         and private.faction_shown_to(f.id, private.reader_of(f.campaign_id, null, true))
    )
  ), false);
$function$;

CREATE OR REPLACE FUNCTION private.npc_is_visible_to_caller(p_npc_id uuid, p_campaign_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  -- Total by construction (CLAUDE.md item 3): `exists` is never null, and the
  -- coalesce keeps it that way if this is ever rewritten as a comparison.
  select coalesce((
    select exists (
      select 1
        from npcs n
        join campaign_members cm
          on cm.campaign_id = n.campaign_id
         and cm.user_id = (select auth.uid())
       where n.id = p_npc_id
         and n.campaign_id = p_campaign_id
         and (n.user_id = (select auth.uid())
              or private.in_audience(false, n.player_visible_to, cm.party_member_id))
    )
  ), false);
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
      and private.in_audience(false, p.player_visible_to, private.reader_of(p.campaign_id))
  );
$function$;

CREATE OR REPLACE FUNCTION private.item_in_visible_shared_store(item_uuid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from store_items si
    join locations l on l.id = si.location_id
    where si.item_id = item_uuid
      and si.visible = true
      and l.is_inventory_shared = true
      and private.in_audience(false, l.player_visible_to, private.reader_of(l.campaign_id))
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_objective_player_visible(p_objective_id uuid, p_quest_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
      from public.quests q
     where q.id = p_quest_id
       and private.reader_of(q.campaign_id) is not null
       and case
         when exists (
           select 1 from public.quest_consequences c
            where c.target_objective_id = p_objective_id and c.action = 'raise' and c.on_beat_id is not null
         ) then exists (
           select 1 from public.quest_consequences c
             join public.quest_beats b on b.id = c.on_beat_id
            where c.target_objective_id = p_objective_id and c.action = 'raise'
              and private.beat_seen_by(b.visibility, b.visible_to, private.reader_of(q.campaign_id))
         )
         else private.quest_shown_to(q.id, private.reader_of(q.campaign_id))
       end
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_quest_player_visible(p_quest_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- The caller holds a seat in the quest's campaign and can see one of its beats.
  select exists (
    select 1
      from public.quests q
     where q.id = p_quest_id
       and private.quest_shown_to(q.id, private.reader_of(q.campaign_id))
  );
$function$;

CREATE OR REPLACE FUNCTION private.item_shown_to_campaign(p_item uuid, p_campaign uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  select coalesce(p_item is not null and p_campaign is not null and (select auth.uid()) is not null and (
    private.is_campaign_member(p_campaign)
  ) and (
    exists (select 1 from public.items i where i.id = p_item and i.user_id = (select auth.uid()))
    or exists (
      select 1 from public.party_inventory pi
      where pi.campaign_id = p_campaign and pi.item_id = p_item
    )
    or exists (
      select 1
      from public.store_items si
      join public.locations l on l.id = si.location_id
      where si.item_id = p_item
        and si.visible
        and l.is_inventory_shared
        and l.campaign_id = p_campaign
        and private.in_audience(false, l.player_visible_to, private.reader_of(l.campaign_id))
    )
    or exists (
      select 1 from public.crafting_recipes r
      where r.campaign_id = p_campaign
        and (
          exists (select 1 from public.crafting_recipe_outputs o where o.recipe_id = r.id and o.item_id = p_item)
          or exists (select 1 from public.crafting_recipe_ingredients g where g.recipe_id = r.id and g.item_id = p_item)
        )
    )
    or exists (
      select 1 from public.campaign_messages m
      where m.campaign_id = p_campaign
        and m.type in ('item_drop', 'vendor_offer', 'player_offer', 'loot_chest')
        and (m.recipient_user_id is null
             or m.recipient_user_id = (select auth.uid())
             or m.user_id = (select auth.uid()))
        and p_item in (select private.message_item_ids(m.metadata))
    )
    -- A gift question offering it (#1212): only the DM writes questions, and the
    -- item must be the asking DM's own, so this shows only what the DM chose to.
    or exists (
      select 1
      from public.table_questions q
      join public.items i on i.id = p_item and i.user_id = q.user_id
      where q.campaign_id = p_campaign
        and q.gift
        and exists (
          select 1 from jsonb_array_elements(q.options) o
          where o -> 'ref' ->> 'kind' = 'item' and o -> 'ref' ->> 'id' = p_item::text
        )
    )
  ), false);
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
  new.player_visible_to := array(
    select pm.id from public.party_members pm
     where pm.campaign_id = new.campaign_id and private.in_audience(false, new.player_visible_to, pm.id)
     order by pm.id);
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

CREATE OR REPLACE FUNCTION private.record_discovery_reveals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.in_audience(new.visible_to is null, new.visible_to, pm.id)),
    p_discovered_monster_id => new.id);
  return null;
end;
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
      and not private.in_audience(false, r.player_visible_to, p_party_member_id)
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
       set player_visible_to = array_append(player_visible_to, p_party_member_id)
     where id = (v_result ->> 'recipe_id')::uuid
       and campaign_id = v_campaign
       and not private.in_audience(false, player_visible_to, p_party_member_id);
  end if;

  return v_result;
end;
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
          and private.in_audience(false, r.player_visible_to, private.reader_of(r.campaign_id))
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

CREATE OR REPLACE FUNCTION public.get_player_book_nook(p_location_id uuid)
 RETURNS SETOF book_nooks
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select n.*
    from public.locations l
    join public.book_nooks n on n.id = l.book_nook_id and n.campaign_id = l.campaign_id
   where l.id = p_location_id
     and private.in_audience(false, l.player_visible_to, private.reader_of(l.campaign_id));
$function$;

CREATE OR REPLACE FUNCTION public.get_player_handout(p_document_id uuid, p_chapter_id uuid DEFAULT NULL::uuid)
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
  if not (
    private.in_audience(false, v_doc.player_visible_to, private.reader_of(v_doc.campaign_id))
    or coalesce(private.is_campaign_dm(v_doc.campaign_id), false)
  ) then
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

CREATE OR REPLACE FUNCTION public.get_player_handouts(p_campaign_id uuid, p_party_member_id uuid)
 RETURNS TABLE(id uuid, title text, doc_type text, campaign_id uuid, kind text, theme text, updated_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- The caller is that party member's player, or a DM of the campaign previewing them.
  if not (
    coalesce(private.is_campaign_dm(p_campaign_id), false)
    or coalesce(private.reader_of(p_campaign_id) = p_party_member_id, false)
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
    select d.id, d.title, d.doc_type, d.campaign_id, d.kind, d.theme, d.updated_at, d.created_at
      from public.scriptorium_documents d
     where d.campaign_id = p_campaign_id
       and private.in_audience(false, d.player_visible_to, p_party_member_id)
     order by d.updated_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_npc_memories(p_npc_id uuid, p_party_member_id uuid)
 RETURNS TABLE(id uuid, npc_id uuid, kind text, body text, session_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_campaign uuid;
begin
  -- The NPC's campaign decides who may ask. One message for a missing NPC and
  -- a foreign one, so a caller learns nothing about campaigns they are not in.
  -- A DM of the campaign may read any member's lines (the DM preview of the
  -- player portal); a player only their own character's.
  select n.campaign_id into v_campaign from public.npcs n where n.id = p_npc_id;
  if auth.uid() is null
     or v_campaign is null
     or not (
       coalesce(private.is_campaign_dm(v_campaign), false)
       -- the player-role check stays (reader_of's third argument); #1292 2c decides
       or coalesce(private.reader_of(v_campaign, null, true) = p_party_member_id, false)
     ) then
    raise exception 'Not authorized';
  end if;

  return query
    select m.id, m.npc_id, m.kind, m.body, m.session_id, m.created_at
      from public.npc_memories m
     where m.npc_id = p_npc_id
       and m.campaign_id = v_campaign
       and private.in_audience(false, m.player_visible_to, p_party_member_id)
     order by m.created_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_notice_boards(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if (select auth.uid()) is null or not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id,
             'name', b.name,
             'surface', b.surface,
             'presented_at', b.presented_at,
             'scatter', b.scatter,
             -- only the places the caller's character may see: an undiscovered place stays undiscovered
             'location_ids', coalesce((select jsonb_agg(lp.location_id)
                                         from public.location_placements lp
                                         join public.locations l on l.id = lp.location_id
                                        where lp.notice_board_id = b.id
                                          and private.in_audience(false, l.player_visible_to, private.reader_of(p_campaign_id))), '[]'::jsonb),
             'pins', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', p.id,
                        'style', p.style,
                        'headline', p.headline,
                        'body', p.body,
                        'reward', p.reward,
                        'image_url', p.image_url,
                        'seal', p.seal,
                        'size', p.size,
                        'x', p.x,
                        'y', p.y,
                        'sort_order', p.sort_order,
                        'status', p.status,
                        'updated_at', p.updated_at,
                        -- that it offers something, never what, until it is taken
                        'offers', p.quest_id is not null or p.handout_id is not null,
                        'taken_by_name', pm.name,
                        'taken_at', p.taken_at,
                        'taken_session_number', p.taken_session_number,
                        'quest_id', case when p.status = 'taken' then p.quest_id end,
                        'handout_id', case when p.status = 'taken' then p.handout_id end
                      -- up notices in the DM's order, then the taken stubs: the order the DM's list arranges, and
                      -- inReadingOrder (src/lib/noticeBoard/readingOrder.ts) on the client
                      ) order by p.status = 'taken', p.sort_order, p.created_at)
                 from public.notice_board_pins p
                 left join public.party_members pm on pm.id = p.taken_by
                where p.board_id = b.id and p.status <> 'draft'), '[]'::jsonb)
           ) order by b.name)
      from public.notice_boards b
     where b.campaign_id = p_campaign_id and b.is_revealed), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_lore_passages(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, entry_id uuid, sort_order integer, title text, body text, told_at timestamp with time zone, by_dm boolean, written_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me (member) as (
    select cm.party_member_id from public.campaign_members cm
     where cm.campaign_id = p_campaign_id and cm.user_id = (select auth.uid()) and cm.party_member_id is not null
       and p_preview_member_id is null
    union
    select p_preview_member_id
     where p_preview_member_id is not null and private.is_campaign_dm(p_campaign_id)
       and exists (select 1 from public.party_members pm
                    where pm.id = p_preview_member_id and pm.campaign_id = p_campaign_id)
  ),
  firsts as (
    select distinct on (p.entry_id) p.id from public.canon_lore_passages p
      join public.canon_entries e on e.id = p.entry_id and e.part = 'lore'
     where p.campaign_id = p_campaign_id
     order by p.entry_id, p.sort_order, p.created_at
  )
  select p.id, p.entry_id, p.sort_order, p.title, private.withhold_secret_blocks(p.body), p.told_at,
         private.passage_by_dm(p.author_id, p.campaign_id),
         p.created_at
    from public.canon_lore_passages p
    join me on true
   where p.campaign_id = p_campaign_id
     and private.canon_entry_seen(p.entry_id, me.member)
     and (p.id in (select f.id from firsts f) or private.in_audience(false, p.player_visible_to, me.member))
   order by p.entry_id, p.sort_order, p.created_at
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_locations(p_campaign_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF locations
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    l.id,
    l.user_id,
    l.campaign_id,
    l.parent_id,
    l.name,
    l.location_type,
    case when l.is_description_shared then private.withhold_secret_blocks(l.description) else null::text end,
    null::text,                                                               -- notes (DM-only)
    l.tags,
    l.image_url,
    l.created_at,
    l.updated_at,
    case when l.is_map_shared then l.map_url else null::text end,
    coalesce((
      select jsonb_agg(pin)
      from jsonb_array_elements(coalesce(l.map_pins, '[]'::jsonb)) pin
      where coalesce((pin->>'visible_to_players')::boolean, false)
    ), '[]'::jsonb),
    l.is_map_shared,
    l.player_summary,
    l.is_description_shared,
    l.is_npcs_shared,
    l.player_visible_to,
    l.is_inventory_shared,
    l.npc_owner_id,
    l.related_location_ids,
    l.source_map_id,
    l.grid_calibration,
    l.is_battle_map,
    l.era_start,
    l.era_end,
    null::text,                                                               -- audio_theme (DM-only)
    l.ai_provenance,
    l.setting_source,
    l.sort_order,
    null::integer,                                                            -- map_published_rev (DM tooling)
    case when l.is_map_shared then l.map_layer_url else null::text end,
    case when l.is_map_shared then l.map_layer_calibration else null::jsonb end,
    case when l.is_map_shared then l.plan_size else null::jsonb end,
    null::text,                                                               -- demo_source (#912): a quota marker, nothing for players
    l.is_level,                                                               -- which nested sites are floors: structure, like parent_id
    case when l.is_map_shared then l.map_scale else null::jsonb end,          -- map_scale (#932): travels with the map
    case when l.is_map_shared then l.map_live else null::jsonb end,           -- map_live (#1073): the live layer's snapshot, likewise
    case when l.is_map_shared then l.map_layer_stand_url else null::text end,      -- map_layer_stand_url (#1073): the Drawing's standing layer
    case when l.is_map_shared then l.map_layer_stand_live_url else null::text end, -- map_layer_stand_live_url (#1073): the same, less what sways
    l.climate,                                                                -- climate (#1086): the weather a player sees comes from it
    l.terrain,                                                                -- terrain (#1086): which weather hazards apply there
    null::jsonb,                                                              -- map_motion (#1125): a moving map plays only on the DM's own device
    l.book_nook_id,                                                            -- book_nook_id (#1142): the picture a visible place shows
    l.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from locations l
  where l.campaign_id is not null
    and (p_campaign_id is null or l.campaign_id = p_campaign_id)
    and (p_location_id is null or l.id = p_location_id)
    and exists (
      select 1 from campaign_members cm
      where cm.user_id = (select auth.uid())
        and cm.campaign_id = l.campaign_id
    )
    and (
      private.in_audience(false, l.player_visible_to, private.reader_of(l.campaign_id))
      or (p_location_id is not null and l.is_map_shared = true)
    )
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_notes(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF notes
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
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
    n.player_visible_to,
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
    n.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from notes n
  where n.campaign_id = p_campaign_id
    and (
      private.in_audience(false, n.player_visible_to, private.reader_of(n.campaign_id))
      or (
        private.is_campaign_dm(n.campaign_id)
        and case
          when p_preview_member_id is not null then private.in_audience(false, n.player_visible_to, p_preview_member_id)
          else array_length(n.player_visible_to, 1) is not null
        end
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_factions(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF factions
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  select
    f.id,
    f.user_id,
    f.name,
    f.faction_type,
    private.withhold_secret_blocks(f.description),
    f.emblem_url,
    f.alignment,
    f.tags,
    f.created_at,
    f.updated_at,
    f.player_visible_to,
    f.campaign_id,
    f.ai_provenance,
    f.setting_source,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    f.party_standing,
    f.descent,                           -- #1083: how the house reckons its own
    ''::text,                            -- succession_note (#1083): the DM's
    case                                 -- seat_location_id: only a seat the player can already see
      -- A DM previewing one member sees that member's seats only (not their own linked character's);
      -- previewing nobody, a seat shared with any member. Anyone else: a place shared with their own character.
      when exists (
        select 1 from locations l
         where l.id = f.seat_location_id
           and case
             when private.is_campaign_dm(l.campaign_id) and p_preview_member_id is not null then
               private.in_audience(false, l.player_visible_to, p_preview_member_id)
             when private.is_campaign_dm(l.campaign_id) then
               array_length(l.player_visible_to, 1) is not null
             else private.in_audience(false, l.player_visible_to, private.reader_of(l.campaign_id))
           end
      ) then f.seat_location_id
      else null::uuid
    end,
    f.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from factions f
  where f.campaign_id = p_campaign_id
    and (
      private.faction_is_visible_to_caller(f.id)
      or (
        private.is_campaign_dm(f.campaign_id)
        and case
          when p_preview_member_id is not null then
            private.faction_shown_to(f.id, p_preview_member_id)
          else
            array_length(f.player_visible_to, 1) is not null
            or exists (select 1 from faction_party_members fpm where fpm.faction_id = f.id)
        end
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_kin(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_dm boolean;
begin
  v_dm := coalesce(private.is_campaign_dm(p_campaign_id), false);
  if (select auth.uid()) is null or not (v_dm or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return (
    with seen_npcs as (
      select v.id
        from public.get_player_visible_npcs(p_campaign_id, null, p_preview_member_id) v
        join public.npcs n on n.id = v.id
       where v.name is not null
         and (n.is_revealed or (n.disguise_name is null and n.disguise_portrait_url is null))
    ),
    seen as (
      select 'npc:' || s.id::text as key, s.id from seen_npcs s
      union all
      select 'pc:' || p.id::text, p.id from public.party_members p where p.campaign_id = p_campaign_id
    ),
    links as (
      select k.*,
             case when k.from_npc_id is not null then 'npc:' || k.from_npc_id::text else 'pc:' || k.from_party_member_id::text end as from_key,
             case when k.to_npc_id is not null then 'npc:' || k.to_npc_id::text else 'pc:' || k.to_party_member_id::text end as to_key
        from public.kin_links k
       where k.campaign_id = p_campaign_id
    ),
    houses as (
      select f.id
        from public.factions f
       where f.campaign_id = p_campaign_id
         and f.faction_type = 'House'
         and (private.faction_is_visible_to_caller(f.id)
              -- The DM previews exactly the houses get_player_visible_factions would show that member.
              or (v_dm and case
                    when p_preview_member_id is not null then
                      private.faction_shown_to(f.id, p_preview_member_id)
                    else
                      array_length(f.player_visible_to, 1) is not null
                      or exists (select 1 from public.faction_party_members fpm where fpm.faction_id = f.id)
                  end))
    )
    select jsonb_build_object(
      'links', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', l.id, 'from', l.from_key, 'to', l.to_key, 'kind', l.kind,
                 'parent_role', l.parent_role, 'adoptive', l.adoptive) order by l.created_at)
          from links l
         where l.from_key in (select key from seen) and l.to_key in (select key from seen)), '[]'::jsonb),
      'houses', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'faction_id', h.id,
                 'members', coalesce((
                   select jsonb_agg(m.key order by m.key)
                     from (select 'npc:' || fn.npc_id::text as key from public.faction_npcs fn
                            where fn.faction_id = h.id and fn.status not in ('Expelled', 'Defected')
                           union
                           select 'pc:' || fp.party_member_id::text from public.faction_party_members fp
                            where fp.faction_id = h.id and fp.status not in ('Expelled', 'Defected')) m
                    where m.key in (select key from seen)), '[]'::jsonb)))
          from houses h), '[]'::jsonb)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_npcs(p_campaign_id uuid DEFAULT NULL::uuid, p_location_ids uuid[] DEFAULT NULL::uuid[], p_preview_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF npcs
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    s.id,
    s.user_id,
    case
      when not ('name' = any (s.player_visible_fields)) then null
      when s.concealed and s.disguise_name is not null then s.disguise_name
      else s.name
    end,
    case when 'race' = any (s.player_visible_fields) then s.race else null end,
    null::text,                                            -- alignment (DM-only)
    null::text,                                            -- age (DM-only)
    case when 'occupation' = any (s.player_visible_fields) then s.occupation else null end,
    null::text,                                            -- appearance (DM-only)
    null::text,                                            -- personality (DM-only)
    null::text,                                            -- backstory (DM-only)
    null::text,                                            -- notes (DM-only)
    s.status,
    s.relationship,
    case
      when not ('portrait' = any (s.player_visible_fields)) then null
      when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_url
      else s.portrait_url
    end,
    null::text[],                                          -- tags (DM-only; no player toggle)
    null::jsonb,                                           -- stat_block (DM-only)
    null::uuid,                                            -- scriptorium_doc_id (DM-only)
    s.created_at,
    s.updated_at,
    s.campaign_id,
    case when 'location' = any (s.player_visible_fields) then s.location_id else null::uuid end,
    s.player_visible_fields,
    case
      when not ('portrait' = any (s.player_visible_fields)) then null
      when s.concealed and s.disguise_portrait_url is not null then s.disguise_portrait_focal_point
      else s.portrait_focal_point
    end,
    null::uuid,                                            -- linked_monster_id (DM-only)
    s.relevance,
    s.player_visible_to,
    -- The cover the party knew, only once it has fallen (unmasked_at set).
    case when s.unmasked and 'name' = any (s.player_visible_fields) then s.disguise_name else null end,
    case when s.unmasked and 'portrait' = any (s.player_visible_fields) then s.disguise_portrait_url else null end,
    case when s.unmasked and 'portrait' = any (s.player_visible_fields) then s.disguise_portrait_focal_point else null end,
    false,                                                 -- is_revealed (cover shown; never leak true state)
    s.ai_provenance,
    null::text,                                            -- demo_source (#912): a quota marker, nothing for players
    case                                                   -- cutout_url (#917): the true form, so never for a concealed NPC
      when not ('portrait' = any (s.player_visible_fields)) then null
      when s.concealed then null
      else s.cutout_url
    end,
    case when s.unmasked then s.unmasked_at else null end, -- unmasked_at: when the card turns
    null::integer,                                         -- born_year (#1086; DM-only, like age)
    null::integer,                                         -- born_month
    null::integer,                                         -- born_day
    null::integer,                                         -- died_year (DM-only, like the birth date)
    null::integer,                                         -- died_month
    null::integer,                                         -- died_day
    s.size,                                                -- size (#1125): the token on the battle map shows it anyway
    null::text,                                            -- voice (#1021; DM-only, like personality)
    null::uuid,                                             -- speech_voice_id (#1272; DM-only: which voice reads them aloud)
    s.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from (
    select n.*,
      ((n.disguise_name is not null or n.disguise_portrait_url is not null)
        and not n.is_revealed) as concealed,
      (n.is_revealed and n.unmasked_at is not null
        and (n.disguise_name is not null or n.disguise_portrait_url is not null)) as unmasked
    from npcs n
    where (p_campaign_id is null or n.campaign_id = p_campaign_id)
      and (p_location_ids is null or n.location_id = any (p_location_ids))
      and (
        -- (a) individually shared with the caller, or (b) shared via the NPC's OWN location
        --     ("Share linked NPCs" on that location, shared with the caller): direct location only.
        private.npc_shown_to(n.id, private.reader_of(n.campaign_id))
        -- (c) DM preview: the campaign DM sees exactly what the previewed member
        --     would see (individually shared, or location-shared to that member);
        --     with no member chosen, anything shared with at least one member.
        or (
          private.is_campaign_dm(n.campaign_id)
          and (
            (p_preview_member_id is not null and private.npc_shown_to(n.id, p_preview_member_id))
            or (p_preview_member_id is null and (
              array_length(n.player_visible_to, 1) is not null
              or exists (
                select 1 from locations l
                where l.id = n.location_id
                  and l.is_npcs_shared
                  and array_length(l.player_visible_to, 1) is not null
              )
            ))
          )
        )
      )
  ) s;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_puzzles(p_campaign_id uuid DEFAULT NULL::uuid, p_puzzle_id uuid DEFAULT NULL::uuid, p_preview_party_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF puzzle_rooms
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_preview_party_member_id is not null and not exists (
    select 1
    from public.party_members pm
    where pm.id = p_preview_party_member_id
      and (p_campaign_id is null or pm.campaign_id = p_campaign_id)
      and coalesce(private.is_campaign_dm(pm.campaign_id), false)
  ) then
    raise exception 'Preview audience is not available to this DM';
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
    p.player_visible_to,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    null::text,                           -- library_dungeon_feature_id (#1060): DM-only anchor
    p.shared_with_party                                   -- shared_with_party (#1259): whether a later joiner sees it too
  from puzzle_rooms p
  where p.campaign_id is not null
    and (p_campaign_id is null or p.campaign_id = p_campaign_id)
    and (p_puzzle_id   is null or p.id = p_puzzle_id)
    and case
      when p_preview_party_member_id is null then private.is_puzzle_player_visible(p.id)
      else private.in_audience(false, p.player_visible_to, p_preview_party_member_id)
        and coalesce(private.is_campaign_dm(p.campaign_id), false)
    end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_quest_beats(p_campaign_id uuid, p_quest_id uuid DEFAULT NULL::uuid, p_preview_party_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, quest_id uuid, campaign_id uuid, visibility text, kind text, presentation_hint text, player_text text, story_order integer, attachments jsonb, visits jsonb, updated_at timestamp with time zone, staged_at_location_id uuid, thread_id uuid, thread_label text, is_current boolean, payoff jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_member uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_preview_party_member_id is not null and not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Only a campaign DM can choose a preview audience';
  end if;
  if p_preview_party_member_id is not null and not exists (
    select 1 from public.party_members pm
    where pm.id = p_preview_party_member_id and pm.campaign_id = p_campaign_id
  ) then
    raise exception 'Preview audience is not in this campaign';
  end if;

  -- The preview was checked above (a DM of this campaign, a character of it), so the reader is the preview or the seat.
  v_member := private.reader_of(p_campaign_id, p_preview_party_member_id);

  return query
  with recursive scoped as (
    select b.id, b.quest_id, b.is_improvised, b.kind
    from public.quest_beats b
    join public.quests q on q.id = b.quest_id and q.campaign_id = b.campaign_id
    where b.campaign_id = p_campaign_id
      and (p_quest_id is null or b.quest_id = p_quest_id)
      and case
        when p_preview_party_member_id is null then private.is_quest_player_visible(b.quest_id)
        else private.quest_shown_to(b.quest_id, p_preview_party_member_id)
      end
  ),
  roots as (
    select s.id
    from scoped s
    where not exists (
        select 1 from public.quest_beat_edges e where e.target_beat_id = s.id
      )
      and not s.is_improvised
      and s.kind is distinct from 'archived'
  ),
  walk as (
    select r.id as beat_id, 0 as depth, array[r.id] as seen
    from roots r
    union all
    select e.target_beat_id, w.depth + 1, w.seen || e.target_beat_id
    from walk w
    join public.quest_beat_edges e on e.source_beat_id = w.beat_id
    where not (e.target_beat_id = any(w.seen))
  ),
  depths as (
    select w.beat_id, max(w.depth) as depth
    from walk w
    group by w.beat_id
  ),

  -- ── Which thread a beat belongs to, on the player's side ─────────────────
  --
  -- Every quest has a "Main" thread from the day it is created (the
  -- create_quest_main_thread trigger), used both as the fallback and as the
  -- column a thread folds into until it has said something the party heard.
  main_threads as (
    select t.quest_id, t.id as main_thread_id
    from public.quest_threads t
    where t.campaign_id = p_campaign_id
      and (p_quest_id is null or t.quest_id = p_quest_id)
      and t.label = 'Main'
  ),
  -- The thread that actually walked into a beat, first. Asserts count — a
  -- beat recorded as already played is a real arrival. `seq`, not
  -- `created_at`: two transitions in one transaction share a timestamp.
  first_visit_thread as (
    select distinct on (tr.to_quest_id, tr.to_beat_id)
      tr.to_quest_id as quest_id, tr.to_beat_id as beat_id, tr.thread_id
    from public.quest_beat_transitions tr
    where tr.campaign_id = p_campaign_id
      and tr.thread_id is not null
      and tr.to_beat_id is not null
      and (p_quest_id is null or tr.to_quest_id = p_quest_id)
    order by tr.to_quest_id, tr.to_beat_id, tr.seq asc
  ),
  -- For a beat nobody has visited yet (revealed early, or rumoured ahead of
  -- the party), whichever live cursor can still reach it forward claims it.
  -- A waiting thread can still reach beyond its converge point; a closed or
  -- merged one reaches nowhere new.
  live_cursors as (
    select s.quest_id, s.thread_id, s.current_beat_id
    from public.quest_runtime_state s
    join public.quest_threads t on t.id = s.thread_id
    where s.campaign_id = p_campaign_id
      and (p_quest_id is null or s.quest_id = p_quest_id)
      and s.current_beat_id is not null
      and t.status in ('live', 'waiting')
  ),
  reach as (
    select lc.quest_id, lc.thread_id, lc.current_beat_id as beat_id, array[lc.current_beat_id] as seen
    from live_cursors lc
    union all
    select r.quest_id, r.thread_id, e.target_beat_id, r.seen || e.target_beat_id
    from reach r
    join public.quest_beat_edges e
      on e.source_beat_id = r.beat_id and e.quest_id = r.quest_id
    where not (e.target_beat_id = any(r.seen))
  ),
  -- Two live threads reaching the same beat: the senior one (oldest, Main
  -- when it qualifies) wins — deterministic, and keeps a foreshadowed beat
  -- out of a thread that only glimpses it from a spur.
  forward_thread as (
    select distinct on (r.quest_id, r.beat_id)
      r.quest_id, r.beat_id, r.thread_id
    from reach r
    join public.quest_threads t on t.id = r.thread_id
    order by r.quest_id, r.beat_id, t.created_at asc, t.id asc
  ),
  raw_assign as (
    select
      b.id as beat_id, b.quest_id,
      coalesce(fv.thread_id, ft.thread_id, mt.main_thread_id) as raw_thread_id
    from public.quest_beats b
    join scoped s on s.id = b.id
    left join first_visit_thread fv on fv.quest_id = b.quest_id and fv.beat_id = b.id
    left join forward_thread ft on ft.quest_id = b.quest_id and ft.beat_id = b.id
    left join main_threads mt on mt.quest_id = b.quest_id
    where private.beat_seen_by(b.visibility, b.visible_to, v_member)
  ),
  -- A thread earns its own column once at least one beat assigned to it is
  -- revealed. All rumour or hidden means a layer opened in secret: it stays
  -- folded into Main until it says something the party has heard.
  earned_threads as (
    select distinct ra.quest_id, ra.raw_thread_id
    from raw_assign ra
    join public.quest_beats b on b.id = ra.beat_id
    where b.visibility = 'revealed' and private.beat_seen_by(b.visibility, b.visible_to, v_member) and ra.raw_thread_id is not null
  ),
  assign as (
    select
      ra.beat_id,
      case when et.raw_thread_id is not null then ra.raw_thread_id else mt.main_thread_id end as thread_id
    from raw_assign ra
    left join earned_threads et on et.quest_id = ra.quest_id and et.raw_thread_id = ra.raw_thread_id
    left join main_threads mt on mt.quest_id = ra.quest_id
  )

  select
    b.id,
    b.quest_id,
    b.campaign_id,
    b.visibility,
    b.kind,
    b.presentation_hint,
    -- The one change in this version: the text passes the secret-block strip.
    private.withhold_secret_blocks(case b.visibility when 'rumored' then b.rumor_text when 'revealed' then b.reveal_text end),
    coalesce(d.depth, 1000000)::integer,
    case when b.visibility = 'revealed' then coalesce((
      select jsonb_agg(safe.summary order by safe.sort_order, safe.created_at, safe.attachment_id)
      from (
        select a.id attachment_id, a.sort_order, a.created_at,
          jsonb_strip_nulls(jsonb_build_object(
            'attachment_id', a.id, 'type', qr.ref_type, 'ref_id', qr.ref_id,
            'role', nullif(a.role, '')
          )) summary
        from public.quest_beat_attachments a
        join public.quest_refs qr on qr.quest_id = a.quest_id and qr.is_player_visible and (
          (a.attachment_type = 'quest_ref' and qr.id::text = a.ref_id)
          or (a.attachment_type in ('encounter', 'npc', 'faction', 'item', 'monster')
            and qr.ref_type = a.attachment_type
            and qr.ref_id::text = a.ref_id)
        )
        where a.beat_id = b.id
      ) safe
    ), '[]'::jsonb) else '[]'::jsonb end,
    coalesce((
      select jsonb_agg(jsonb_build_object('visit_id', t.id, 'visited_at', t.created_at) order by t.created_at, t.id)
      from public.quest_beat_transitions t
      where t.campaign_id = b.campaign_id and t.to_quest_id = b.quest_id and t.to_beat_id = b.id
    ), '[]'::jsonb),
    b.updated_at,
    case when b.visibility = 'revealed' then b.staged_at_location_id end,
    a.thread_id,
    th.label,
    exists (
      select 1
      from public.quest_runtime_state s2
      join public.quest_threads t2 on t2.id = s2.thread_id
      where s2.campaign_id = b.campaign_id
        and s2.quest_id = b.quest_id
        and s2.current_beat_id = b.id
        and t2.status in ('live', 'waiting')
    ),
    case when b.visibility = 'revealed' then coalesce((
      select jsonb_agg(entry.item order by entry.item_group, entry.sort_at, entry.tiebreak)
      from (
        -- Knowledge the party learned here: journal entries a grant_knowledge
        -- rule wrote from an event on one of this beat's arrival transitions.
        select 1 as item_group, ev.created_at as sort_at, ev.id as tiebreak,
          jsonb_build_object('kind', 'knowledge', 'text', pje.content) as item
        from public.quest_consequence_events ev
        join public.quest_beat_transitions trx on trx.id = ev.transition_id
        join public.player_journal_entries pje on pje.id = ev.journal_entry_id
        where trx.campaign_id = b.campaign_id
          and trx.to_quest_id = b.quest_id
          and trx.to_beat_id = b.id
          and ev.journal_entry_id is not null

        union all

        -- Loot dispatched from this beat. Only dispatched rows: loot still
        -- held is DM prep, not yet part of the party's story. The delivery
        -- ladder collapses to the two states a player acts on.
        select 2, l.dispatched_at, l.id,
          jsonb_build_object(
            'kind', 'loot',
            'label', coalesce(nullif(l.label, ''), i.name, li.name, l.payload ->> 'loot_table_name', 'Loot'),
            'state', computed.state,
            'claimed_by', case when computed.state = 'claimed' then computed.claimed_by else null end,
            'message_id', l.dispatch_message_id
          )
        from public.loot_placements l
        left join public.items i on i.id = l.item_id
        left join public.library_items li on li.id = l.library_item_id
        left join public.campaign_messages m on m.id = l.dispatch_message_id
        cross join lateral (
          select
            case
              when m.id is null then 'claimed'
              when l.kind = 'item' and coalesce((m.metadata ->> 'quantity_remaining')::integer, l.quantity) <= 0 then 'claimed'
              when l.kind = 'currency' and m.metadata ->> 'claimed_by_user_id' is not null then 'claimed'
              when l.kind = 'loot_chest' and jsonb_array_length(coalesce(m.metadata -> 'claims', '[]'::jsonb)) >= coalesce((m.metadata ->> 'claims_total')::integer, 0) then 'claimed'
              else 'claimable'
            end as state,
            case
              when l.kind = 'currency' then m.metadata ->> 'claimed_by_name'
              else (
                select string_agg(distinct coalesce(claim ->> 'name', claim ->> 'claimed_by_name'), ', ')
                from jsonb_array_elements(coalesce(m.metadata -> 'claims', '[]'::jsonb)) claim
              )
            end as claimed_by
        ) computed
        where l.beat_id = b.id and l.dispatched_at is not null
      ) entry
    ), '[]'::jsonb) else '[]'::jsonb end
  from public.quest_beats b
  join scoped s on s.id = b.id
  left join depths d on d.beat_id = b.id
  left join assign a on a.beat_id = b.id
  left join public.quest_threads th on th.id = a.thread_id
  where private.beat_seen_by(b.visibility, b.visible_to, v_member)
  order by 8, b.canvas_x, b.created_at, b.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_site_state(p_site_location_id uuid, p_preview_party_member_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  with target as (
    -- A beat may now be staged at a ROOM (#868 S12: "Opens at"), and the
    -- player's quest page hands this function whatever the beat names. A
    -- room has no plan of its own; its site does. Resolve here, once, rather
    -- than in every caller: the room's parent is the site, and the parent's
    -- own admission below still applies in full.
    select case when private.location_is_interior(l.location_type) then l.parent_id else l.id end as site_id
      from public.locations l
     where l.id = p_site_location_id
  ),
  site as (
    -- The same admission as before (#798): a member of the site's campaign,
    -- the map shared, and the site visible to this character -- or, for a
    -- preview, a DM of THIS campaign asking about a character who is in it.
    -- Both preview checks coalesced: a missing membership row must deny.
    select s.id, s.campaign_id
      from public.locations s
     where s.id = (select site_id from target)
       and s.campaign_id is not null
       and s.is_map_shared
       and exists (
         select 1 from public.campaign_members cm
          where cm.user_id = (select auth.uid())
            and cm.campaign_id = s.campaign_id
       )
       and case
         when p_preview_party_member_id is null then
           private.in_audience(false, s.player_visible_to, private.reader_of(s.campaign_id))
         else coalesce(private.is_campaign_dm(s.campaign_id), false)
              and exists (
                select 1 from public.party_members pm
                 where pm.id = p_preview_party_member_id
                   and pm.campaign_id = s.campaign_id
              )
              and private.in_audience(false, s.player_visible_to, p_preview_party_member_id)
       end
  ),
  -- Every bound space region on this site whose space belongs to the SAME
  -- campaign (the #827 cross-campaign guard, restated for the read path).
  spaces_all as (
    select r.id as region_id, r.space_location_id, sp.name, r.cells, r.vertices, r.label, r.sort_order,
           coalesce((select st.value from public.location_state st
                      where st.location_id = r.space_location_id and st.door_id is null and st.fact = 'explored'), false) as is_explored,
           coalesce((select st.value from public.location_state st
                      where st.location_id = r.space_location_id and st.door_id is null and st.fact = 'cleared'), false) as is_cleared,
           coalesce((select st.value from public.location_state st
                      where st.location_id = r.space_location_id and st.door_id is null and st.fact = 'looted'), false) as is_looted
      from site
      join public.location_map_regions r on r.site_location_id = site.id
      join public.locations sp on sp.id = r.space_location_id
     where r.region_role = 'space'
       and r.space_location_id is not null
       and (sp.campaign_id = site.campaign_id or sp.campaign_id is null)
  ),
  explored as (
    select * from spaces_all where is_explored
  ),
  explored_cells as (
    select distinct c.value as cell
      from explored, jsonb_array_elements_text(explored.cells) c
  ),
  -- Ways out of this site that a player may know about: not secret, or found.
  ways_known as (
    select d.id, d.from_location_id, d.to_location_id, d.door_kind, d.edge_key, d.segment
      from site
      join public.location_doors d on true
      join public.locations f on f.id = d.from_location_id
     where f.parent_id = site.id
       and (
         not d.is_secret
         or coalesce((select st.value from public.location_state st
                       where st.door_id = d.id and st.fact = 'found'), false)
       )
  ),
  -- ...and stood beside: one of the two spaces it joins is explored.
  ways_visible as (
    select w.*
      from ways_known w
     where exists (select 1 from explored e where e.space_location_id in (w.from_location_id, w.to_location_id))
  ),
  glimpsed as (
    select distinct s.region_id, s.cells, s.vertices
      from spaces_all s
      join ways_visible w on s.space_location_id in (w.from_location_id, w.to_location_id)
     where not s.is_explored
  ),
  zones_visible as (
    select r.zone_kind, r.label,
           (select coalesce(jsonb_agg(c.value), '[]'::jsonb)
              from jsonb_array_elements_text(r.cells) c
             where c.value in (select cell from explored_cells)) as cells
      from site
      join public.location_map_regions r on r.site_location_id = site.id
     where r.region_role = 'zone'
       and coalesce((r.zone_payload->>'visible_to_players')::boolean, false)
  )
  select jsonb_build_object(
    'spaces', coalesce((
      select jsonb_agg(jsonb_build_object(
               'space_location_id', e.space_location_id,
               'name', e.name,
               'cells', e.cells,
               'vertices', e.vertices,
               'label', e.label,
               'sort_order', e.sort_order,
               'is_cleared', e.is_cleared,
               'is_looted', e.is_looted
             ) order by e.sort_order nulls last, e.name)
        from explored e
    ), '[]'::jsonb),
    'glimpsed', coalesce((
      select jsonb_agg(jsonb_build_object('cells', g.cells, 'vertices', g.vertices))
        from glimpsed g
    ), '[]'::jsonb),
    'ways', coalesce((
      select jsonb_agg(jsonb_build_object(
               'from_space_id', case when exists (select 1 from explored e where e.space_location_id = w.from_location_id) then w.from_location_id end,
               'to_space_id',   case when exists (select 1 from explored e where e.space_location_id = w.to_location_id)   then w.to_location_id   end,
               'door_kind', w.door_kind,
               'edge_key', w.edge_key,
               'segment', w.segment
             ))
        from ways_visible w
    ), '[]'::jsonb),
    'zones', coalesce((
      select jsonb_agg(jsonb_build_object('zone_kind', z.zone_kind, 'label', z.label, 'cells', z.cells))
        from zones_visible z
       where jsonb_array_length(z.cells) > 0
    ), '[]'::jsonb)
  )
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_monsters(p_campaign_id uuid)
 RETURNS SETOF monsters
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with discovered as (
    select dm.monster_id,
           bool_or(dm.reveal_stats) as reveal_stats
    from discovered_monsters dm
    where dm.campaign_id = p_campaign_id
      and dm.monster_id is not null
      and private.in_audience(dm.visible_to is null, dm.visible_to, private.reader_of(p_campaign_id))
    group by dm.monster_id
  ),
  pinned as (
    select pf.monster_id
    from pinned_forms pf
    where pf.campaign_id = p_campaign_id
      and pf.monster_id is not null
      and pf.party_member_id = private.reader_of(p_campaign_id)
  ),
  visible as (
    select monster_id, bool_or(reveal_stats) as reveal_stats
    from (
      select monster_id, reveal_stats from discovered
      union all
      select monster_id, true as reveal_stats from pinned
    ) u
    group by monster_id
  )
  select
    m.id,
    m.user_id,
    m.name,
    m.monster_type,
    m.size,
    m.alignment,
    m.habitat,
    m.source,
    m.tags,
    case when v.reveal_stats then m.stat_block - 'tactics' else null::jsonb end,  -- stat_block gated by reveal_stats, never the DM's tactics
    null::text,                                                       -- notes (DM-only)
    m.created_at,
    m.updated_at,
    m.image_url,
    null::text,                                                       -- description (DM-only)
    m.portrait_focal_point,
    m.open5e_import,
    m.source_title,
    m.source_url,
    null::uuid,                                                       -- lair_location_id (DM-only)
    m.ruleset,
    m.conceptual_key,
    m.source_document_key,
    m.source_record_key,
    m.source_revision,
    m.source_license,
    m.provenance,
    m.ai_provenance,
    null::uuid,                                                       -- campaign_id (DM-only scope)
    null::text,                                                       -- demo_source (#912): a quota marker, nothing for players
    m.cutout_url                                                      -- cutout_url (#917): same art as image_url
  from monsters m
  join visible v on v.monster_id = m.id
  where private.is_campaign_member(p_campaign_id);
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_items()
 RETURNS SETOF items
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with vault as (
    select pi.item_id,
           bool_and(pi.is_identified)  as all_identified,
           bool_and(pi.curse_revealed) as all_curse_revealed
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
    i.armor_class,
    i.properties,
    i.charges,
    i.recharge,
    i.spell_ids,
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
    i.provenance,
    i.mastery,
    i.ai_provenance,
    case when v.item_id is not null and not v.all_identified then null else private.withhold_secret_blocks(i.content) end,
    i.content_player_writable,
    i.content_updated_at
  from items i
  left join vault v on v.item_id = i.id
  where
    exists (
      select 1
      from party_inventory pi
      join campaign_members cm on cm.campaign_id = pi.campaign_id
      where pi.item_id = i.id
        and cm.user_id = (select auth.uid())
    )
    or exists (
      select 1
      from store_items si
      join locations l on l.id = si.location_id
      where si.item_id = i.id
        and private.in_audience(false, l.player_visible_to, private.reader_of(l.campaign_id))
        and l.is_inventory_shared = true
        and si.visible = true
    );
$function$;

CREATE OR REPLACE FUNCTION public.get_my_unread(p_campaign_id uuid, p_preview_member_id uuid DEFAULT NULL::uuid)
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
  if p_preview_member_id is not null then
    if not coalesce(private.is_campaign_dm(p_campaign_id), false)
       or not exists (select 1 from public.party_members pm where pm.id = p_preview_member_id and pm.campaign_id = p_campaign_id) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    v_member := p_preview_member_id;
    v_owner := true;
  else
    if not exists (select 1 from public.campaign_members cm where cm.campaign_id = p_campaign_id and cm.user_id = v_uid) then
      raise exception 'Not authorized' using errcode = '42501';
    end if;
    select cm.party_member_id, cm.seated_at, coalesce(pm.owner_user_id = v_uid, false)
      into v_member, v_seated, v_owner
      from public.campaign_members cm
      join public.party_members pm on pm.id = cm.party_member_id
     where cm.campaign_id = p_campaign_id and cm.user_id = v_uid
     limit 1;
    if v_member is null then
      return;
    end if;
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
     where l.campaign_id = p_campaign_id and private.in_audience(false, l.player_visible_to, v_member)
    union all
    select 'handout', d.id, m.revealed_at, d.title
      from mine m join public.scriptorium_documents d on d.id = m.document_id
     where d.campaign_id = p_campaign_id and private.in_audience(false, d.player_visible_to, v_member)
    union all
    -- A DM note or a Chronicle entry (a note filed under a session); the client tells them apart.
    select 'note', n.id, m.revealed_at, n.title
      from mine m join public.notes n on n.id = m.note_id
     where n.campaign_id = p_campaign_id and private.in_audience(false, n.player_visible_to, v_member)
    union all
    select 'puzzle', p.id, m.revealed_at, p.name
      from mine m join public.puzzle_rooms p on p.id = m.puzzle_id
     where p.campaign_id = p_campaign_id and private.in_audience(false, p.player_visible_to, v_member)
    union all
    -- A quest is news when a beat of it was newly shown, and only while the Quest Log lists it.
    select 'quest', q.id, max(m.revealed_at), q.title
      from mine m
      join public.quest_beats b on b.id = m.quest_beat_id
      join public.quests q on q.id = b.quest_id
     where q.campaign_id = p_campaign_id
       and q.status::text in ('active', 'completed', 'failed')
       and private.beat_seen_by(b.visibility, b.visible_to, v_member)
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
       and private.in_audience(dm.visible_to is null, dm.visible_to, v_member)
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

CREATE OR REPLACE FUNCTION private.player_world_ties(p_campaign_id uuid, p_member uuid, p_preview uuid)
 RETURNS TABLE(source text, row_id uuid, type text, from_kind text, from_id uuid, from_name text, from_image text, to_kind text, to_id uuid, to_name text, to_image text, told text, role text, status text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with seen_npcs as (
    select v.id, v.name, v.portrait_url, v.location_id
      from public.get_player_visible_npcs(p_campaign_id, null, p_preview) v
     where v.name is not null
  ),
  seen_factions as (
    select v.id, v.name, v.emblem_url, v.seat_location_id
      from public.get_player_visible_factions(p_campaign_id, p_preview) v
  ),
  seen_locations as (
    select lo.id, lo.name, lo.image_url, lo.is_inventory_shared
      from public.locations lo
     where lo.campaign_id = p_campaign_id and private.in_audience(false, lo.player_visible_to, p_member)
  ),
  seen_items as (
    select i.id, i.name, i.image_url from public.items i
     where exists (select 1 from public.party_inventory pi
                    where pi.campaign_id = p_campaign_id and pi.item_id = i.id)
        or exists (select 1 from public.store_items s join seen_locations sl on sl.id = s.location_id
                    where s.item_id = i.id and s.visible and sl.is_inventory_shared)
  ),
  seen (kind, id, name, image) as (
    select 'npc', n.id, n.name, n.portrait_url from seen_npcs n
    union all
    select 'party_member', pm.id, pm.name, pm.portrait_url from public.party_members pm
     where pm.campaign_id = p_campaign_id
    union all
    select 'faction', f.id, f.name, f.emblem_url from seen_factions f
    union all
    select 'location', lo.id, lo.name, lo.image_url from seen_locations lo
    union all
    select 'deity', d.id, d.name, coalesce(d.portrait_url, d.symbol_image_url) from public.deities d
     where d.campaign_id = p_campaign_id and private.in_audience(false, d.player_visible_to, p_member)
    union all
    select 'item', i.id, i.name, i.image_url from seen_items i
    union all
    select 'quest', q.id, q.title, null from public.quests q
     where q.campaign_id = p_campaign_id and private.quest_shown_to(q.id, p_member)
    union all
    select 'canon', ce.id, ce.title, ce.image_url from public.canon_entries ce
     where ce.campaign_id = p_campaign_id and private.canon_entry_seen(ce.id, p_member)
  ),
  ties (source, row_id, type, from_kind, from_id, to_kind, to_id, told, role, status) as (
    select 'link', l.id, l.type, l.from_kind, l.from_id, l.to_kind, l.to_id, nullif(l.told, ''), null, null
      from public.world_links l where l.campaign_id = p_campaign_id and private.in_audience(false, l.player_visible_to, p_member)
    union all
    select 'membership', m.id, 'member_of', 'npc', m.npc_id, 'faction', m.faction_id, null, m.role, m.status
      from public.faction_npcs m join seen_factions f on f.id = m.faction_id
     where (private.in_audience(false, m.player_visible_to, p_member) or private.in_faction(m.faction_id, p_member))
       -- A disguised NPC is seen under the cover; the true one's allegiances stay the DM's until the cover falls.
       and not exists (select 1 from public.npcs n
                        where n.id = m.npc_id and not n.is_revealed
                          and (n.disguise_name is not null or n.disguise_portrait_url is not null))
    union all
    select 'membership', m.id, 'member_of', 'party_member', m.party_member_id, 'faction', m.faction_id, null, m.role,
           m.status
      from public.faction_party_members m join seen_factions f on f.id = m.faction_id
     where m.party_member_id = p_member or private.in_audience(false, m.player_visible_to, p_member)
        or private.in_faction(m.faction_id, p_member)
    union all
    select 'npc_home', n.id, 'lives_in', 'npc', n.id, 'location', n.location_id, null, null, null
      from seen_npcs n where n.location_id is not null
    union all
    select 'pc_place', pm.id, 'is_at', 'party_member', pm.id, 'location', pm.current_location_id, null, null, null
      from public.party_members pm where pm.campaign_id = p_campaign_id and pm.current_location_id is not null
    union all
    select 'keeper', lo.id, 'keeps', 'npc', lo.npc_owner_id, 'location', lo.id, null, null, null
      from public.locations lo where lo.campaign_id = p_campaign_id and lo.npc_owner_id is not null
    union all
    select 'seat', f.id, 'seat', 'faction', f.id, 'location', f.seat_location_id, null, null, null
      from seen_factions f where f.seat_location_id is not null
    union all
    select 'patron_deity', pm.id, 'patron_deity', 'party_member', pm.id, 'deity', pm.deity_id, null, null, null
      from public.party_members pm where pm.campaign_id = p_campaign_id and pm.deity_id is not null
    union all
    select 'inventory', i.id, 'carries', 'party_member', i.carried_by, 'item', i.item_id, null, null, null
      from public.party_inventory i
     where i.campaign_id = p_campaign_id and i.item_id is not null and i.carried_by is not null
    union all
    select 'store', s.id, 'sold_at', 'item', s.item_id, 'location', s.location_id, null, null, null
      from public.store_items s join seen_locations sl on sl.id = s.location_id
     where s.item_id is not null and s.visible and sl.is_inventory_shared
    union all
    select 'quest', q.id, 'quest_giver', 'quest', q.id, 'npc', q.giver_npc_id, null, null, q.status::text
      from public.quests q where q.campaign_id = p_campaign_id and q.giver_npc_id is not null
    union all
    select 'quest', q.id, 'quest_place', 'quest', q.id, 'location', q.location_id, null, null, q.status::text
      from public.quests q where q.campaign_id = p_campaign_id and q.location_id is not null
    union all
    select 'quest', r.id, 'quest_ref', 'quest', q.id, r.ref_type, case when r.ref_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then r.ref_id::uuid end, null, null, q.status::text
      from public.quest_refs r join public.quests q on q.id = r.quest_id
     where q.campaign_id = p_campaign_id and r.is_player_visible and r.ref_type in ('npc', 'location', 'faction', 'item')
       and r.ref_id is distinct from q.giver_npc_id::text and r.ref_id is distinct from q.location_id::text
       -- A shared-library ref holds a text slug, not a row of this campaign: it names nothing a tie can reach.
       and r.ref_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  )
  -- Both ends must be seen; the joins are the rule.
  select t.source, t.row_id, t.type, t.from_kind, t.from_id, a.name, a.image, t.to_kind, t.to_id, b.name, b.image,
         t.told, t.role, t.status
    from ties t
    join seen a on a.kind = t.from_kind and a.id = t.from_id
    join seen b on b.kind = t.to_kind and b.id = t.to_id
$function$;

CREATE OR REPLACE FUNCTION private.player_roads(p_campaign_id uuid, p_member uuid)
 RETURNS TABLE(id uuid, from_location_id uuid, to_location_id uuid, distance numeric, unit text, name text, going text, terrain text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select r.id, r.from_location_id, r.to_location_id, r.distance, r.unit, r.name, r.going, r.terrain
  from public.location_roads r
  join public.locations a on a.id = r.from_location_id
  join public.locations b on b.id = r.to_location_id
  where r.campaign_id = p_campaign_id
    and p_member is not null
    and private.in_audience(false, a.player_visible_to, p_member)
    and private.in_audience(false, b.player_visible_to, p_member);
$function$;
