-- #1292 PR 6b: the world tables take the audience value.
--
-- `npcs`, `locations`, `factions`, `faction_npcs`, `faction_party_members`, `deities`, `pantheons` and `world_links`
-- each held `player_visible_to uuid[]` and a `shared_with_party` latch that a trigger (`stamp_shared_with_party`)
-- derived from the list and `reconcile_party_shares` widened on every party change. "The party" was "a list that
-- happened to name everyone when it was last written", kept true by 16 triggers and a reconcile. Each table now holds
-- the same one value 6a gave beats and discoveries:
--
--   audience         public.audience not null default 'nobody'    nobody | party | members
--   audience_members uuid[]          not null default '{}'        the named characters, only for 'members'
--   check ((audience = 'members') = (cardinality(audience_members) > 0))
--
-- 'party' is stored as itself, so a character who joins later is admitted without a write, and a fallen character's
-- player keeps reading what the party was told (#1292 decision 2; it changes no row, it is read through in_audience).
--
-- The three questions CLAUDE.md asks before a column is added:
--   1. Where does this fact live today? In `player_visible_to` + `shared_with_party` on these same rows, and nowhere
--      else. The other seven latch tables' columns are a different table's fact (PRs 6c-6d).
--   2. Why can no existing table hold it? It is a column on the row it describes, so no table is added; the enum is
--      the type 6a defined once.
--   3. What does it replace? Both columns on all eight tables, and the 16 `zzz_shared_with_party_*` triggers on them,
--      all dropped here with every reader and writer moved in this file. The columns are dropped rather than kept
--      beside the new pair so that a stale `= any (x.player_visible_to)` fails loudly.
--
-- Data. `shared_with_party` true becomes 'party'; otherwise a non-empty list becomes 'members' with that list; an
-- empty list becomes 'nobody'. A list that names everyone but whose latch is false stays 'members': a DM who ticked
-- every box may have meant "these five", and a guess here would widen who reads a row.
--
-- Players read these rows through projections that return the row (`SETOF npcs` and the like). Those return
-- `audience` and an EMPTY `audience_members`: a player is told whether a row is theirs, never who else it is shown to.
-- The reader tables below it (`get_connections`, `get_world_ties`) are the DM's and return both.
--
-- `reconcile_party_shares` and `stamp_shared_with_party` stay for the seven tables that keep the latch until 6c/6d.
-- Ring triggers and `live_sync_registry` are unchanged: no table is added.

alter table public.npcs
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.locations
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.factions
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.faction_npcs
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.faction_party_members
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.deities
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.pantheons
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';
alter table public.world_links
  add column audience public.audience not null default 'nobody',
  add column audience_members uuid[] not null default '{}';

-- The mapping changes no one's row as far as the app is concerned: keep updated_at (an editor's optimistic lock),
-- the stamp triggers and the rings out of it. Rows that are shared with nobody already hold the default.
alter table public.npcs disable trigger user;
alter table public.locations disable trigger user;
alter table public.factions disable trigger user;
alter table public.faction_npcs disable trigger user;
alter table public.faction_party_members disable trigger user;
alter table public.deities disable trigger user;
alter table public.pantheons disable trigger user;
alter table public.world_links disable trigger user;

update public.npcs
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.locations
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.factions
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.faction_npcs
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.faction_party_members
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.deities
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.pantheons
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;
update public.world_links
   set audience = case when shared_with_party then 'party'::public.audience else 'members'::public.audience end,
       audience_members = case when shared_with_party then '{}'::uuid[] else player_visible_to end
 where shared_with_party or cardinality(player_visible_to) > 0;

alter table public.npcs enable trigger user;
alter table public.locations enable trigger user;
alter table public.factions enable trigger user;
alter table public.faction_npcs enable trigger user;
alter table public.faction_party_members enable trigger user;
alter table public.deities enable trigger user;
alter table public.pantheons enable trigger user;
alter table public.world_links enable trigger user;

alter table public.npcs add constraint npcs_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.locations add constraint locations_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.factions add constraint factions_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.faction_npcs add constraint faction_npcs_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.faction_party_members add constraint faction_party_members_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.deities add constraint deities_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.pantheons add constraint pantheons_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));
alter table public.world_links add constraint world_links_audience_members_check
  check ((audience = 'members') = (cardinality(audience_members) > 0));

-- Everything that named an old column goes before the columns do.
drop policy deities_select on public.deities;
drop policy pantheons_select on public.pantheons;
drop trigger npcs_record_reveals on public.npcs;
drop trigger locations_record_npc_reveals on public.locations;
drop trigger locations_record_reveals on public.locations;
drop trigger zzz_shared_with_party_insert on public.npcs;
drop trigger zzz_shared_with_party_update on public.npcs;
drop trigger zzz_shared_with_party_insert on public.locations;
drop trigger zzz_shared_with_party_update on public.locations;
drop trigger zzz_shared_with_party_insert on public.factions;
drop trigger zzz_shared_with_party_update on public.factions;
drop trigger zzz_shared_with_party_insert on public.faction_npcs;
drop trigger zzz_shared_with_party_update on public.faction_npcs;
drop trigger zzz_shared_with_party_insert on public.faction_party_members;
drop trigger zzz_shared_with_party_update on public.faction_party_members;
drop trigger zzz_shared_with_party_insert on public.deities;
drop trigger zzz_shared_with_party_update on public.deities;
drop trigger zzz_shared_with_party_insert on public.pantheons;
drop trigger zzz_shared_with_party_update on public.pantheons;
drop trigger zzz_shared_with_party_insert on public.world_links;
drop trigger zzz_shared_with_party_update on public.world_links;

alter table public.npcs drop column player_visible_to, drop column shared_with_party;
alter table public.locations drop column player_visible_to, drop column shared_with_party;
alter table public.factions drop column player_visible_to, drop column shared_with_party;
alter table public.faction_npcs drop column player_visible_to, drop column shared_with_party;
alter table public.faction_party_members drop column player_visible_to, drop column shared_with_party;
alter table public.deities drop column player_visible_to, drop column shared_with_party;
alter table public.pantheons drop column player_visible_to, drop column shared_with_party;
alter table public.world_links drop column player_visible_to, drop column shared_with_party;

-- ── Bookkeeping for a write that adds characters to an audience (apply_handout_reveals) ─────────────────────────
-- Built on in_audience, so the single rule stays the only place that tests membership.
CREATE OR REPLACE FUNCTION private.audience_covers(p_audience public.audience, p_members uuid[], p_add uuid[])
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select not exists (
    select 1 from unnest(coalesce(p_add, '{}'::uuid[])) x where not private.in_audience(p_audience, p_members, x))
$function$;

-- 'party' stays the party; anything else is the named members plus the added ones ('nobody' if that is no one).
CREATE OR REPLACE FUNCTION private.audience_after_adding(p_audience public.audience, p_members uuid[], p_add uuid[])
 RETURNS public.audience
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_audience = 'party' then 'party'::public.audience
    when cardinality(array(select distinct x from unnest(coalesce(p_members, '{}'::uuid[]) || coalesce(p_add, '{}'::uuid[])) x)) = 0
      then 'nobody'::public.audience
    else 'members'::public.audience
  end
$function$;

CREATE OR REPLACE FUNCTION private.audience_members_after_adding(p_audience public.audience, p_members uuid[], p_add uuid[])
 RETURNS uuid[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_audience = 'party' then '{}'::uuid[]
    else array(select distinct x from unnest(coalesce(p_members, '{}'::uuid[]) || coalesce(p_add, '{}'::uuid[])) x)
  end
$function$;

-- ── The policies ──────────────────────────────────────────────────────────────────────────────────────────────
create policy deities_select on public.deities for select using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(audience, audience_members, private.reader_of(campaign_id))));
create policy pantheons_select on public.pantheons for select using (
  private.is_campaign_dm(campaign_id)
  or (private.is_campaign_member(campaign_id)
      and private.in_audience(audience, audience_members, private.reader_of(campaign_id))));

-- ── Readers and writers, each restated whole from its newest definition ──────────────────────────────────────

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
      and private.in_audience(l.audience, l.audience_members, private.reader_of(l.campaign_id))
      and l.is_inventory_shared = true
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
      and private.in_audience(l.audience, l.audience_members, private.reader_of(l.campaign_id))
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
        and private.in_audience(l.audience, l.audience_members, private.reader_of(l.campaign_id))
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
    and private.in_audience(a.audience, a.audience_members, p_member)
    and private.in_audience(b.audience, b.audience_members, p_member);
$function$;

CREATE OR REPLACE FUNCTION private.faction_shown_to(p_faction_id uuid, p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(exists (
    select 1 from public.factions f
     where f.id = p_faction_id
       and (private.in_audience(f.audience, f.audience_members, p_member)
            or exists (select 1 from public.faction_party_members fpm
                        where fpm.faction_id = f.id and fpm.party_member_id = p_member))
  ), false)
$function$;

CREATE OR REPLACE FUNCTION private.npc_shown_to(p_npc_id uuid, p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(exists (
    select 1 from public.npcs n
     where n.id = p_npc_id
       and (private.in_audience(n.audience, n.audience_members, p_member)
            or exists (select 1 from public.locations l
                        where l.id = n.location_id and l.is_npcs_shared
                          and private.in_audience(l.audience, l.audience_members, p_member)))
  ), false)
$function$;

CREATE OR REPLACE FUNCTION public.get_player_book_nook(p_location_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF book_nooks
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

declare
  v_reader uuid;
begin
  -- The seat, or the character a DM plays, in the campaign of the place asked about.
  v_reader := private.reader_of((select pl.campaign_id from public.locations pl where pl.id = p_location_id), p_play_as_member_id);
  return query
  select n.*
    from public.locations l
    join public.book_nooks n on n.id = l.book_nook_id and n.campaign_id = l.campaign_id
   where l.id = p_location_id
     and private.in_audience(l.audience, l.audience_members, v_reader);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_notice_boards(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_reader uuid;
begin
  if (select auth.uid()) is null or not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  -- The seat, or the character a DM plays (a non-DM that names one is refused).
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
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
                                          and private.in_audience(l.audience, l.audience_members, v_reader)), '[]'::jsonb),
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

CREATE OR REPLACE FUNCTION public.get_player_store_items(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF store_items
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
    select s.*
      from public.store_items s
      join public.locations l on l.id = s.location_id
     where l.campaign_id = p_campaign_id
       and s.visible = true
       and l.is_inventory_shared = true
       and private.in_audience(l.audience, l.audience_members, v_reader)
     order by s.sort_order;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_items(p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF items
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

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
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_site_state(p_site_location_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_reader uuid;
begin
  -- Resolved once, for the campaign of the place asked about: reader_of refuses a non-DM that names a character, and a
  -- character of another campaign, whatever the place holds.
  v_reader := private.reader_of(
    (select l.campaign_id from public.locations l where l.id = p_site_location_id),
    p_play_as_member_id);
  return (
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
    -- the map shared, and the site visible to the reader (the seat, or the character a DM plays here).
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
       and private.in_audience(s.audience, s.audience_members, v_reader)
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
  );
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

CREATE OR REPLACE FUNCTION private.player_world_ties(p_campaign_id uuid, p_member uuid, p_play_as uuid)
 RETURNS TABLE(source text, row_id uuid, type text, from_kind text, from_id uuid, from_name text, from_image text, to_kind text, to_id uuid, to_name text, to_image text, told text, role text, status text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$

  with seen_npcs as (
    select v.id, v.name, v.portrait_url, v.location_id
      from public.get_player_visible_npcs(p_campaign_id, null, p_play_as) v
     where v.name is not null
  ),
  seen_factions as (
    select v.id, v.name, v.emblem_url, v.seat_location_id
      from public.get_player_visible_factions(p_campaign_id, p_play_as) v
  ),
  seen_locations as (
    select lo.id, lo.name, lo.image_url, lo.is_inventory_shared
      from public.locations lo
     where lo.campaign_id = p_campaign_id and private.in_audience(lo.audience, lo.audience_members, p_member)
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
     where d.campaign_id = p_campaign_id and private.in_audience(d.audience, d.audience_members, p_member)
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
      from public.world_links l where l.campaign_id = p_campaign_id and private.in_audience(l.audience, l.audience_members, p_member)
    union all
    select 'membership', m.id, 'member_of', 'npc', m.npc_id, 'faction', m.faction_id, null, m.role, m.status
      from public.faction_npcs m join seen_factions f on f.id = m.faction_id
     where (private.in_audience(m.audience, m.audience_members, p_member) or private.in_faction(m.faction_id, p_member))
       -- A disguised NPC is seen under the cover; the true one's allegiances stay the DM's until the cover falls.
       and not exists (select 1 from public.npcs n
                        where n.id = m.npc_id and not n.is_revealed
                          and (n.disguise_name is not null or n.disguise_portrait_url is not null))
    union all
    select 'membership', m.id, 'member_of', 'party_member', m.party_member_id, 'faction', m.faction_id, null, m.role,
           m.status
      from public.faction_party_members m join seen_factions f on f.id = m.faction_id
     where m.party_member_id = p_member or private.in_audience(m.audience, m.audience_members, p_member)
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

CREATE OR REPLACE FUNCTION public.get_player_deities(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF jsonb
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
    select to_jsonb(d) || jsonb_build_object('audience_members', '[]'::jsonb, 'pantheon', (
             select jsonb_build_object('id', p.id, 'name', p.name)
               from public.pantheons p
              where p.id = d.pantheon_id
                and private.in_audience(p.audience, p.audience_members, v_reader)
           ))
      from public.deities d
     where d.campaign_id = p_campaign_id
       and private.in_audience(d.audience, d.audience_members, v_reader)
     order by d.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_npcs(p_campaign_id uuid DEFAULT NULL::uuid, p_location_ids uuid[] DEFAULT NULL::uuid[], p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF npcs
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  -- A DM playing a character reads as it, and only in that character's campaign (asked for by id, with no campaign
  -- named, the character's own); anyone else reads as their own seat, row by row (the call may span campaigns).
  if p_play_as_member_id is not null then
    v_play_campaign := coalesce(p_campaign_id, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;
  return query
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
    s.audience,                                            -- audience (#1292 6b): nobody, the party or members; a later joiner is in 'party' without a write
    '{}'::uuid[]                                           -- audience_members: the other characters' ids are not the reader's to see
  from (
    select n.*,
      ((n.disguise_name is not null or n.disguise_portrait_url is not null)
        and not n.is_revealed) as concealed,
      (n.is_revealed and n.unmasked_at is not null
        and (n.disguise_name is not null or n.disguise_portrait_url is not null)) as unmasked
    from npcs n
    where (p_campaign_id is null or n.campaign_id = p_campaign_id)
      and (p_location_ids is null or n.location_id = any (p_location_ids))
      -- Individually shared with the reader, or shared through the NPC's own place ("Share linked NPCs"): direct place only.
      and (v_play_campaign is null or n.campaign_id = v_play_campaign)
      and private.npc_shown_to(n.id, coalesce(v_play_as, private.reader_of(n.campaign_id)))
  ) s;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_locations(p_campaign_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF locations
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$


declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  -- A DM plays one character, in that character's campaign; reader_of refuses a non-DM that names one, and a character
  -- of another campaign. Anyone else reads as their own seat, row by row.
  if p_play_as_member_id is not null then
    v_play_campaign := coalesce(p_campaign_id, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;
  return query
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
    l.audience,                                           -- audience (#1292 6b): nobody, the party or members; a later joiner is in 'party' without a write
    '{}'::uuid[]                                          -- audience_members: the other characters' ids are not the reader's to see
  from locations l
  where l.campaign_id is not null
    and (p_campaign_id is null or l.campaign_id = p_campaign_id)
    and (p_location_id is null or l.id = p_location_id)
    and (v_play_campaign is null or l.campaign_id = v_play_campaign)
    and exists (
      select 1 from campaign_members cm
      where cm.user_id = (select auth.uid())
        and cm.campaign_id = l.campaign_id
    )
    and (
      private.in_audience(l.audience, l.audience_members, coalesce(v_play_as, private.reader_of(l.campaign_id)))
      -- A battle map the audience does not list is readable by id only while a fight (or the party exploring it on the
      -- Table screen) is on that place, never on the map flag alone.
      or (p_location_id is not null and l.is_map_shared = true and private.place_is_live(l.id))
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_player_visible_factions(p_campaign_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF factions
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_reader uuid := private.reader_of(p_campaign_id, p_play_as_member_id);
begin
  return query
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
    f.campaign_id,
    f.ai_provenance,
    f.setting_source,
    null::text,                          -- demo_source (#912): a quota marker, nothing for players
    f.party_standing,
    f.descent,                           -- #1083: how the house reckons its own
    ''::text,                            -- succession_note (#1083): the DM's
    case                                 -- seat_location_id: only a seat the reader can already see
      when exists (
        select 1 from locations l
         where l.id = f.seat_location_id
           and private.in_audience(l.audience, l.audience_members, v_reader)
      ) then f.seat_location_id
      else null::uuid
    end,
    f.audience,                                           -- audience (#1292 6b): nobody, the party or members; a later joiner is in 'party' without a write
    '{}'::uuid[]                                          -- audience_members: the other characters' ids are not the reader's to see
  from factions f
  where f.campaign_id = p_campaign_id
    and private.faction_shown_to(f.id, v_reader);
end;
$function$;

DROP FUNCTION public.get_connections(text, uuid, uuid);
CREATE FUNCTION public.get_connections(p_kind text, p_id uuid, p_campaign_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source text, row_id uuid, type text, outward boolean, other_kind text, other_id uuid, other_name text, other_image text, note text, told text, audience public.audience, audience_members uuid[], role text, status text, ai_provenance jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with ties (source, row_id, type, outward, other_kind, other_id, note, told, audience, audience_members, role, status,
             ai_provenance, campaign_id) as (
    -- Links, either end.
    select'link', l.id, l.type, true, l.to_kind, l.to_id, l.note, l.told, l.audience, l.audience_members, null, null,
           l.ai_provenance, l.campaign_id
      from public.world_links l where l.from_kind = p_kind and l.from_id = p_id
    union all
    select'link', l.id, l.type, false, l.from_kind, l.from_id, l.note, l.told, l.audience, l.audience_members, null, null,
           l.ai_provenance, l.campaign_id
      from public.world_links l where l.to_kind = p_kind and l.to_id = p_id
    -- Membership.
    union all
    select'membership', m.id, 'member_of', true, 'faction', m.faction_id, null, null, m.audience, m.audience_members, m.role,
           m.status, null, null
      from public.faction_npcs m where p_kind = 'npc' and m.npc_id = p_id
    union all
    select'membership', m.id, 'member_of', true, 'faction', m.faction_id, null, null, m.audience, m.audience_members, m.role,
           m.status, null, null
      from public.faction_party_members m where p_kind = 'party_member' and m.party_member_id = p_id
    union all
    select'membership', m.id, 'member_of', false, 'npc', m.npc_id, null, null, m.audience, m.audience_members, m.role, m.status,
           null, null
      from public.faction_npcs m where p_kind = 'faction' and m.faction_id = p_id
    union all
    select'membership', m.id, 'member_of', false, 'party_member', m.party_member_id, null, null, m.audience, m.audience_members,
           m.role, m.status, null, null
      from public.faction_party_members m where p_kind = 'faction' and m.faction_id = p_id
    -- An NPC's home.
    union all
    select'npc_home', n.id, 'lives_in', true, 'location', n.location_id, null, null, null, null, null, null, null, null
      from public.npcs n where p_kind = 'npc' and n.id = p_id and n.location_id is not null
    union all
    select'npc_home', n.id, 'lives_in', false, 'npc', n.id, null, null, null, null, null, null, null, n.campaign_id
      from public.npcs n where p_kind = 'location' and n.location_id = p_id
    -- A PC's place.
    union all
    select'pc_place', pm.id, 'is_at', true, 'location', pm.current_location_id, null, null, null, null, null, null, null,
           null
      from public.party_members pm
     where p_kind = 'party_member' and pm.id = p_id and pm.current_location_id is not null
    union all
    select'pc_place', pm.id, 'is_at', false, 'party_member', pm.id, null, null, null, null, null, null, null,
           pm.campaign_id
      from public.party_members pm where p_kind = 'location' and pm.current_location_id = p_id
    -- A venue's keeper.
    union all
    select'keeper', lo.id, 'keeps', true, 'location', lo.id, null, null, null, null, null, null, null, null
      from public.locations lo where p_kind = 'npc' and lo.npc_owner_id = p_id
    union all
    select'keeper', lo.id, 'keeps', false, 'npc', lo.npc_owner_id, null, null, null, null, null, null, null, null
      from public.locations lo where p_kind = 'location' and lo.id = p_id and lo.npc_owner_id is not null
    -- A house's seat.
    union all
    select'seat', f.id, 'seat', true, 'location', f.seat_location_id, null, null, null, null, null, null, null, null
      from public.factions f where p_kind = 'faction' and f.id = p_id and f.seat_location_id is not null
    union all
    select'seat', f.id, 'seat', false, 'faction', f.id, null, null, null, null, null, null, null, null
      from public.factions f where p_kind = 'location' and f.seat_location_id = p_id
    -- A PC's patron deity.
    union all
    select'patron_deity', pm.id, 'patron_deity', true, 'deity', pm.deity_id, null, null, null, null, null, null, null, null
      from public.party_members pm where p_kind = 'party_member' and pm.id = p_id and pm.deity_id is not null
    union all
    select'patron_deity', pm.id, 'patron_deity', false, 'party_member', pm.id, null, null, null, null, null, null, null,
           null
      from public.party_members pm where p_kind = 'deity' and pm.deity_id = p_id
    -- What someone carries. A row with no item of the campaign's own (a library or a hand-typed one) has no sheet to
    -- point at, so it is not a tie.
    union all
    select'inventory', i.id, 'carries', true, 'item', i.item_id, null, null, null, null, null, null, null, i.campaign_id
      from public.npc_inventory i where p_kind = 'npc' and i.npc_id = p_id and i.item_id is not null
    union all
    select'inventory', i.id, 'carries', true, 'item', i.item_id, null, null, null, null, null, null, null, i.campaign_id
      from public.party_inventory i where p_kind = 'party_member' and i.carried_by = p_id and i.item_id is not null
    union all
    select'inventory', i.id, 'carries', false, 'npc', i.npc_id, null, null, null, null, null, null, null, i.campaign_id
      from public.npc_inventory i where p_kind = 'item' and i.item_id = p_id
    union all
    select'inventory', i.id, 'carries', false, 'party_member', i.carried_by, null, null, null, null, null, null, null,
           i.campaign_id
      from public.party_inventory i where p_kind = 'item' and i.item_id = p_id and i.carried_by is not null
    -- What a store sells.
    union all
    select'store', s.id, 'sold_at', true, 'location', s.location_id, null, null, null, null, null, null, null,
           (select lo.campaign_id from public.locations lo where lo.id = s.location_id)
      from public.store_items s where p_kind = 'item' and s.item_id = p_id
    union all
    select'store', s.id, 'sold_at', false, 'item', s.item_id, null, null, null, null, null, null, null,
           (select lo.campaign_id from public.locations lo where lo.id = s.location_id)
      from public.store_items s where p_kind = 'location' and s.location_id = p_id and s.item_id is not null
    -- A quest's own records, read from the thing's side (the quest is always the `from`).
    union all
    select'quest', q.id, 'quest_giver', false, 'quest', q.id, null, null, null, null, null, q.status::text, null,
           q.campaign_id
      from public.quests q where p_kind = 'npc' and q.giver_npc_id = p_id
    union all
    select'quest', q.id, 'quest_place', false, 'quest', q.id, null, null, null, null, null, q.status::text, null,
           q.campaign_id
      from public.quests q where p_kind = 'location' and q.location_id = p_id
    union all
    select'quest', r.id, 'quest_ref', false, 'quest', r.quest_id, null, null, null, null, null, q.status::text, null,
           q.campaign_id
      from public.quest_refs r
      join public.quests q on q.id = r.quest_id
     where r.ref_type = p_kind and r.ref_id = p_id::text
       -- Already said by the giver or the place.
       and q.giver_npc_id is distinct from p_id and q.location_id is distinct from p_id
  )
  select t.source, t.row_id, t.type, t.outward, t.other_kind, t.other_id,
         coalesce(n.name, pm.name, f.name, lo.name, d.name, i.name, q.title, nullif(btrim(ce.title), ''), nullif(cpm.name, '') || '''s backstory', 'Canon entry'),
         coalesce(n.portrait_url, pm.portrait_url, f.emblem_url, lo.image_url, d.portrait_url, d.symbol_image_url,
                  i.image_url, ce.image_url, cpm.portrait_url),
         t.note, t.told, t.audience, t.audience_members, t.role, t.status, t.ai_provenance
    from ties t
    left join public.npcs n on t.other_kind = 'npc' and n.id = t.other_id
    left join public.party_members pm on t.other_kind = 'party_member' and pm.id = t.other_id
    left join public.factions f on t.other_kind = 'faction' and f.id = t.other_id
    left join public.locations lo on t.other_kind = 'location' and lo.id = t.other_id
    left join public.deities d on t.other_kind = 'deity' and d.id = t.other_id
    left join public.items i on t.other_kind = 'item' and i.id = t.other_id
    left join public.quests q on t.other_kind = 'quest' and q.id = t.other_id
    left join public.canon_entries ce on t.other_kind = 'canon' and ce.id = t.other_id
    left join public.party_members cpm on t.other_kind = 'canon' and ce.part = 'backstory' and cpm.id = ce.party_member_id
   where coalesce(n.id, pm.id, f.id, lo.id, d.id, i.id, q.id, ce.id) is not null
     and (p_campaign_id is null or t.campaign_id is null or t.campaign_id = p_campaign_id)
$function$;

DROP FUNCTION public.get_world_ties(uuid);
CREATE FUNCTION public.get_world_ties(p_campaign_id uuid)
 RETURNS TABLE(source text, row_id uuid, type text, from_kind text, from_id uuid, from_name text, from_image text, to_kind text, to_id uuid, to_name text, to_image text, note text, told text, audience public.audience, audience_members uuid[], role text, status text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with ties (source, row_id, type, from_kind, from_id, to_kind, to_id, note, told, audience, audience_members, role, status) as (
    select'link', l.id, l.type, l.from_kind, l.from_id, l.to_kind, l.to_id, l.note, l.told, l.audience, l.audience_members, null, null
      from public.world_links l where l.campaign_id = p_campaign_id
    union all
    select'kin', k.id, k.kind || '_of',
           case when k.from_npc_id is not null then 'npc' else 'party_member' end,
           coalesce(k.from_npc_id, k.from_party_member_id),
           case when k.to_npc_id is not null then 'npc' else 'party_member' end,
           coalesce(k.to_npc_id, k.to_party_member_id), nullif(k.note, ''), null, null, null, k.parent_role, null
      from public.kin_links k where k.campaign_id = p_campaign_id
    union all
    select'membership', m.id, 'member_of', 'npc', m.npc_id, 'faction', m.faction_id, null, null, m.audience, m.audience_members,
           m.role, m.status
      from public.faction_npcs m join public.factions f on f.id = m.faction_id where f.campaign_id = p_campaign_id
    union all
    select'membership', m.id, 'member_of', 'party_member', m.party_member_id, 'faction', m.faction_id, null, null, m.audience, m.audience_members, m.role, m.status
      from public.faction_party_members m join public.factions f on f.id = m.faction_id
     where f.campaign_id = p_campaign_id
    union all
    select'npc_home', n.id, 'lives_in', 'npc', n.id, 'location', n.location_id, null, null, null, null, null, null
      from public.npcs n where n.campaign_id = p_campaign_id and n.location_id is not null
    union all
    select'pc_place', pm.id, 'is_at', 'party_member', pm.id, 'location', pm.current_location_id, null, null, null, null, null, null
      from public.party_members pm where pm.campaign_id = p_campaign_id and pm.current_location_id is not null
    union all
    select'keeper', lo.id, 'keeps', 'npc', lo.npc_owner_id, 'location', lo.id, null, null, null, null, null, null
      from public.locations lo where lo.campaign_id = p_campaign_id and lo.npc_owner_id is not null
    union all
    select'seat', f.id, 'seat', 'faction', f.id, 'location', f.seat_location_id, null, null, null, null, null, null
      from public.factions f where f.campaign_id = p_campaign_id and f.seat_location_id is not null
    union all
    select'patron_deity', pm.id, 'patron_deity', 'party_member', pm.id, 'deity', pm.deity_id, null, null, null, null, null, null
      from public.party_members pm where pm.campaign_id = p_campaign_id and pm.deity_id is not null
    union all
    select'inventory', i.id, 'carries', 'npc', i.npc_id, 'item', i.item_id, null, null, null, null, null, null
      from public.npc_inventory i where i.campaign_id = p_campaign_id and i.item_id is not null
    union all
    select'inventory', i.id, 'carries', 'party_member', i.carried_by, 'item', i.item_id, null, null, null, null, null, null
      from public.party_inventory i
     where i.campaign_id = p_campaign_id and i.item_id is not null and i.carried_by is not null
    union all
    select'store', s.id, 'sold_at', 'item', s.item_id, 'location', s.location_id, null, null, null, null, null, null
      from public.store_items s join public.locations lo on lo.id = s.location_id
     where lo.campaign_id = p_campaign_id and s.item_id is not null
    union all
    select'quest', q.id, 'quest_giver', 'quest', q.id, 'npc', q.giver_npc_id, null, null, null, null, null, q.status::text
      from public.quests q where q.campaign_id = p_campaign_id and q.giver_npc_id is not null
    union all
    select'quest', q.id, 'quest_place', 'quest', q.id, 'location', q.location_id, null, null, null, null, null, q.status::text
      from public.quests q where q.campaign_id = p_campaign_id and q.location_id is not null
    union all
    select'quest', r.id, 'quest_ref', 'quest', q.id, r.ref_type, case when r.ref_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then r.ref_id::uuid end, null, null, null, null, null, q.status::text
      from public.quest_refs r join public.quests q on q.id = r.quest_id
     where q.campaign_id = p_campaign_id and r.ref_type in ('npc', 'location', 'faction', 'item')
       and r.ref_id is distinct from q.giver_npc_id::text and r.ref_id is distinct from q.location_id::text
       -- A shared-library ref holds a text slug, not a row of this campaign: it names nothing a tie can reach.
       and r.ref_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  names (kind, id, name, image) as (
    select 'npc', n.id, n.name, n.portrait_url from public.npcs n where n.campaign_id = p_campaign_id
    union all
    select 'party_member', pm.id, pm.name, pm.portrait_url from public.party_members pm
     where pm.campaign_id = p_campaign_id
    union all
    select 'faction', f.id, f.name, f.emblem_url from public.factions f where f.campaign_id = p_campaign_id
    union all
    select 'location', lo.id, lo.name, lo.image_url from public.locations lo where lo.campaign_id = p_campaign_id
    union all
    select 'deity', d.id, d.name, coalesce(d.portrait_url, d.symbol_image_url) from public.deities d
     where d.campaign_id = p_campaign_id
    union all
    -- The campaign's own items and the DM's vault (campaign_id null), which a campaign's packs may hold.
    select 'item', i.id, i.name, i.image_url from public.items i
     where i.campaign_id = p_campaign_id or i.campaign_id is null
    union all
    select 'quest', q.id, q.title, null from public.quests q where q.campaign_id = p_campaign_id
    union all
    select 'canon', ce.id, coalesce(nullif(btrim(ce.title), ''), nullif(pm.name, '') || '''s backstory', 'Canon entry'),
           coalesce(ce.image_url, pm.portrait_url)
      from public.canon_entries ce
      left join public.party_members pm on ce.part = 'backstory' and pm.id = ce.party_member_id
     where ce.campaign_id = p_campaign_id
  )
  select t.source, t.row_id, t.type, t.from_kind, t.from_id, a.name, a.image, t.to_kind, t.to_id, b.name, b.image,
         t.note, t.told, t.audience, t.audience_members, t.role, t.status
    from ties t
    join names a on a.kind = t.from_kind and a.id = t.from_id
    join names b on b.kind = t.to_kind and b.id = t.to_id
$function$;

DROP FUNCTION public.get_player_connections(uuid, text, uuid, uuid);
CREATE FUNCTION public.get_player_connections(p_campaign_id uuid, p_kind text, p_id uuid, p_play_as_member_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source text, row_id uuid, type text, outward boolean, other_kind text, other_id uuid, other_name text, other_image text, note text, told text, audience public.audience, audience_members uuid[], role text, status text, ai_provenance jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare
  v_member uuid;
begin
  -- A stranger is refused (42501) before anything is read; reader_of refuses a character named by a non-DM (42501)
  -- or one of another campaign (22023).
  if not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_member := private.reader_of(p_campaign_id, p_play_as_member_id);
  if v_member is null then
    return;
  end if;
  return query
    select t.source, t.row_id, t.type, true, t.to_kind, t.to_id, t.to_name, t.to_image, null::text, t.told,
           null::public.audience, null::uuid[], t.role, t.status, null::jsonb
      from private.player_world_ties(p_campaign_id, v_member, p_play_as_member_id) t
     where t.from_kind = p_kind and t.from_id = p_id
    union all
    select t.source, t.row_id, t.type, false, t.from_kind, t.from_id, t.from_name, t.from_image, null::text, t.told,
           null::public.audience, null::uuid[], t.role, t.status, null::jsonb
      from private.player_world_ties(p_campaign_id, v_member, p_play_as_member_id) t
     where t.to_kind = p_kind and t.to_id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_location_reveals()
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
    p_location_id => new.id);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_npc_reveals_from_location()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not new.is_npcs_shared or new.campaign_id is null or new.audience = 'nobody' then
    return null;
  end if;
  -- A place that shares its people reveals everyone living there to its audience.
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id and private.in_audience(new.audience, new.audience_members, pm.id)),
    p_npc_id => n.id)
     from public.npcs n
    where n.location_id = new.id and n.campaign_id = new.campaign_id;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_npc_reveals_from_npc()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Shared with nobody and living nowhere: the common case for a new NPC,
  -- and every NPC of a campaign copy, which inserts them one row at a time.
  if new.campaign_id is null
     or (new.audience = 'nobody' and new.location_id is null) then
    return null;
  end if;
  -- The NPC's own audience, and the audience of the place it lives in when that place shares its people.
  perform private.log_reveals(new.campaign_id,
    array(select pm.id from public.party_members pm
           where pm.campaign_id = new.campaign_id
             and (private.in_audience(new.audience, new.audience_members, pm.id)
                  or exists (select 1 from public.locations l
                              where l.id = new.location_id and l.is_npcs_shared
                                and private.in_audience(l.audience, l.audience_members, pm.id)))),
    p_npc_id => new.id);
  return null;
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
             private.open_book_whole_party(n.player_visible_to, v_party), v_book.include_shared);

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

CREATE OR REPLACE FUNCTION private.apply_handout_reveals(p_campaign_id uuid, p_content text, p_members uuid[], p_dry_run boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_doc jsonb;
  v_attrs jsonb;
  v_reveal jsonb;
  v_type text;
  v_uuid uuid;
  v_off boolean;
  v_fields text[];
  v_new_fields text[];
  v_new_to uuid[];
  v_new_aud public.audience;
  v_owner uuid;
  v_name text;
  v_flag boolean;
  v_revealed jsonb := '[]'::jsonb;
  v_withheld jsonb := '[]'::jsonb;
  r_npc record;
  r_loc record;
  r_quest record;
  r_disc record;
  r_shared record;
begin
  if p_members is null or cardinality(p_members) = 0 then
    return jsonb_build_object('revealed', v_revealed, 'withheld', v_withheld);
  end if;

  v_doc := coalesce(nullif(p_content, '')::jsonb, '{}'::jsonb);
  select c.user_id into v_owner from public.campaigns c where c.id = p_campaign_id;

  -- Document order, each embed node once (the result is collapsed to one line
  -- per entity after the loop): the share dialog lists what it reveals in the
  -- order the DM reads it on the page.
  for v_attrs in
    select t.attrs
      from (select e -> 'attrs' as attrs, min(ord) as first_at
              from jsonb_path_query(v_doc, 'strict $.**') with ordinality as q(e, ord)
             where jsonb_typeof(e) = 'object' and e ->> 'type' = 'entityEmbed'
             group by e -> 'attrs') t
     order by t.first_at
  loop
    v_type := v_attrs ->> 'entityType';
    v_reveal := case when jsonb_typeof(v_attrs -> 'reveal') = 'object' then v_attrs -> 'reveal' end;
    -- jsonb comparisons, never ::boolean casts: a malformed value in the
    -- document must reveal less, not abort a quest's Advance mid-transition.
    v_off := v_reveal -> 'off' = 'true'::jsonb;
    v_off := coalesce(v_off, false);
    -- A library monster's id is text; anything else is a uuid or nothing.
    -- (private.try_uuid exists but is closed to clients, and this runs as one.)
    begin
      v_uuid := (v_attrs ->> 'entityId')::uuid;
    exception when invalid_text_representation then
      v_uuid := null;
    end;

    -- ── npc: who (audience) and what (player_visible_fields) ──
    if v_type = 'npc' then
      select n.id, n.name, n.audience, n.audience_members, n.player_visible_fields, n.disguise_name, n.is_revealed
        into r_npc
        from public.npcs n
       where n.id = v_uuid and n.campaign_id = p_campaign_id;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if v_reveal ? 'fields' and jsonb_typeof(v_reveal -> 'fields') = 'array' then
        select coalesce(array_agg(f), '{}') into v_fields
          from jsonb_array_elements_text(v_reveal -> 'fields') f
         where f in ('name', 'portrait', 'race', 'occupation', 'location');
      else
        v_fields := array['name']
          || case when v_attrs -> 'showArt' is distinct from 'false'::jsonb then array['portrait'] else '{}'::text[] end;
      end if;

      -- No fields is no reveal (effectiveEmbedReveal says the same): sharing
      -- an NPC with nothing of it visible would only add an invisible entry.
      if v_off or cardinality(v_fields) = 0 then
        if not private.audience_covers(r_npc.audience, r_npc.audience_members, p_members) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_npc.id, 'name', r_npc.name, 'reason', 'not_revealed');
        end if;
        continue;
      end if;

      v_new_fields := array(select distinct x from unnest(r_npc.player_visible_fields || v_fields) x order by 1);
      v_new_aud := private.audience_after_adding(r_npc.audience, r_npc.audience_members, p_members);
      v_new_to := private.audience_members_after_adding(r_npc.audience, r_npc.audience_members, p_members);

      if not (r_npc.player_visible_fields @> v_fields
              and private.audience_covers(r_npc.audience, r_npc.audience_members, p_members)) then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', r_npc.id, 'name', r_npc.name, 'fields', to_jsonb(v_fields),
          -- A disguised NPC is revealed as its cover: the projection shows the
          -- disguise until the DM unmasks it, so say so before the DM confirms.
          'seen_as', case when r_npc.disguise_name is not null and not r_npc.is_revealed then r_npc.disguise_name end);
        if not p_dry_run then
          update public.npcs
             set audience = v_new_aud, audience_members = v_new_to, player_visible_fields = v_new_fields
           where id = r_npc.id;
        end if;
      end if;

    -- ── location: shared, and optionally its description ──
    elsif v_type = 'location' then
      select l.id, l.name, l.audience, l.audience_members, l.is_description_shared
        into r_loc
        from public.locations l
       where l.id = v_uuid and l.campaign_id = p_campaign_id;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if v_off then
        if not private.audience_covers(r_loc.audience, r_loc.audience_members, p_members) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_loc.id, 'name', r_loc.name, 'reason', 'not_revealed');
        end if;
        continue;
      end if;
      v_flag := coalesce(v_reveal -> 'description' = 'true'::jsonb, false);
      if not private.audience_covers(r_loc.audience, r_loc.audience_members, p_members)
         or (v_flag and not r_loc.is_description_shared) then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', r_loc.id, 'name', r_loc.name, 'description', v_flag);
        if not p_dry_run then
          update public.locations
             set audience = private.audience_after_adding(audience, audience_members, p_members),
                 audience_members = private.audience_members_after_adding(audience, audience_members, p_members),
                 is_description_shared = is_description_shared or v_flag
           where id = r_loc.id;
        end if;
      end if;

    -- ── quest: a handout can start one ──
    -- What unlock_quest does (undiscovered -> active, a hidden entry beat
    -- becomes its rumour), plus the recipients, which unlock_quest alone never
    -- adds: a quest nobody may see is not one the party has heard of.
    elsif v_type = 'quest' then
      select q.id, q.title, q.status, q.entry_beat_id
        into r_quest
        from public.quests q
       where q.id = v_uuid and q.campaign_id = p_campaign_id;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if v_off then
        if not private.quest_shown_to_all(r_quest.id, p_members) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_quest.id, 'name', r_quest.title, 'reason', 'not_revealed');
        end if;
        continue;
      end if;
      if not private.quest_shown_to_all(r_quest.id, p_members) or r_quest.status = 'undiscovered' then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', r_quest.id, 'name', r_quest.title,
          'starts', r_quest.status = 'undiscovered');
        if not p_dry_run then
          perform private.reveal_quest(p_campaign_id, r_quest.id, p_members);
        end if;
      end if;

    -- ── monster: discovered, optionally with its stats ──
    elsif v_type = 'monster' then
      if v_uuid is not null then
        select m.name into v_name
          from public.monsters m
         where m.id = v_uuid
           and (m.campaign_id = p_campaign_id or (m.campaign_id is null and m.user_id = v_owner));
      else
        select lm.name into v_name from public.library_monsters lm where lm.id = v_attrs ->> 'entityId';
      end if;
      if v_name is null then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;

      select d.id, d.audience, d.audience_members, d.reveal_stats into r_disc
        from public.discovered_monsters d
       where d.campaign_id = p_campaign_id
         and (case when v_uuid is not null then d.monster_id = v_uuid
                   else d.library_monster_id = v_attrs ->> 'entityId' end);

      if v_off then
        if r_disc.id is null or not coalesce((select bool_and(private.in_audience(r_disc.audience, r_disc.audience_members, m)) from unnest(p_members) m), true) then
          v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'name', v_name, 'reason', 'not_revealed');
        end if;
        continue;
      end if;

      v_flag := coalesce(v_reveal -> 'stats' = 'true'::jsonb, false);
      -- 'Already told' is asked of the one rule, per recipient: a party-wide discovery has told them all.
      if r_disc.id is null
         or not coalesce((select bool_and(private.in_audience(r_disc.audience, r_disc.audience_members, m)) from unnest(p_members) m), true)
         or (v_flag and not r_disc.reveal_stats) then
        v_revealed := v_revealed || jsonb_build_object(
          'type', v_type, 'id', v_attrs ->> 'entityId', 'name', v_name, 'stats', v_flag);
        if not p_dry_run then
          if r_disc.id is null then
            insert into public.discovered_monsters (campaign_id, monster_id, library_monster_id, audience, audience_members, reveal_stats)
            values (p_campaign_id, v_uuid,
                    case when v_uuid is null then v_attrs ->> 'entityId' end,
                    'members', p_members, v_flag);
          else
            update public.discovered_monsters
               set audience = case when audience = 'party' then 'party'::public.audience else 'members'::public.audience end,
                   audience_members = case when audience = 'party' then '{}'::uuid[]
                                           else array(select distinct x from unnest(audience_members || p_members) x) end,
                   reveal_stats = reveal_stats or v_flag
             where id = r_disc.id;
          end if;
        end if;
      end if;

    -- ── deity, faction: shared with the recipients, as a place is ──
    -- No sub-options: a player reads a shared deity's row directly and a shared
    -- faction through get_player_visible_factions, both keyed on
    -- its audience alone. A faction row may have no campaign; one outside
    -- this campaign is never touched.
    elsif v_type in ('deity', 'faction') then
      if v_type = 'deity' then
        select d.id, d.name, d.audience, d.audience_members into r_shared
          from public.deities d
         where d.id = v_uuid and d.campaign_id = p_campaign_id;
      else
        select f.id, f.name, f.audience, f.audience_members into r_shared
          from public.factions f
         where f.id = v_uuid and f.campaign_id = p_campaign_id;
      end if;
      if not found then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', v_attrs ->> 'entityId', 'reason', 'outside_campaign');
        continue;
      end if;
      if private.audience_covers(r_shared.audience, r_shared.audience_members, p_members) then
        continue;
      end if;
      if v_off then
        v_withheld := v_withheld || jsonb_build_object('type', v_type, 'id', r_shared.id, 'name', r_shared.name, 'reason', 'not_revealed');
        continue;
      end if;
      v_revealed := v_revealed || jsonb_build_object('type', v_type, 'id', r_shared.id, 'name', r_shared.name);
      if not p_dry_run then
        if v_type = 'deity' then
          update public.deities
             set audience = private.audience_after_adding(audience, audience_members, p_members),
                 audience_members = private.audience_members_after_adding(audience, audience_members, p_members)
           where id = r_shared.id;
        else
          update public.factions
             set audience = private.audience_after_adding(audience, audience_members, p_members),
                 audience_members = private.audience_members_after_adding(audience, audience_members, p_members)
           where id = r_shared.id;
        end if;
      end if;

    -- ── item: never revealed by paper; the party sees it once it has it ──
    elsif v_type = 'item' then
      select i.name into v_name from public.items i where i.id = v_uuid;
      v_withheld := v_withheld || jsonb_build_object(
        'type', v_type, 'id', v_attrs ->> 'entityId', 'name', v_name, 'reason', 'found_only');
    end if;
    -- spell, species, subclass: rules text a campaign's players can already
    -- read; nothing to reveal.
  end loop;

  -- One line per entity. The loop above runs once per embed node (each has its
  -- own blockId in attrs), so an NPC linked twice would otherwise be listed
  -- twice: duplicate rows in the share dialog and a doubled pending count.
  -- An entity some other embed of it reveals is not also "withheld".
  v_revealed := (
    select coalesce(jsonb_agg(s.x order by s.o), '[]'::jsonb)
      from (select distinct on (t.x ->> 'type', t.x ->> 'id') t.x, t.o
              from jsonb_array_elements(v_revealed) with ordinality t(x, o)
             order by t.x ->> 'type', t.x ->> 'id', t.o) s);
  v_withheld := (
    select coalesce(jsonb_agg(s.x order by s.o), '[]'::jsonb)
      from (select distinct on (t.x ->> 'type', t.x ->> 'id') t.x, t.o
              from jsonb_array_elements(v_withheld) with ordinality t(x, o)
             where not exists (
               select 1 from jsonb_array_elements(v_revealed) r
                where r ->> 'type' = t.x ->> 'type' and r ->> 'id' = t.x ->> 'id')
             order by t.x ->> 'type', t.x ->> 'id', t.o) s);

  return jsonb_build_object('revealed', v_revealed, 'withheld', v_withheld);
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
    'canon_entries', 'canon_lore_passages', 'crafting_recipes', 'notes', 'npc_memories', 'puzzle_rooms',
    'scriptorium_documents'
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

CREATE OR REPLACE FUNCTION private.stamp_shared_with_party()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_campaign uuid;
  v_party uuid[];
begin
  v_campaign := (to_jsonb(new) ->> 'campaign_id')::uuid;

  v_party := case when v_campaign is null then '{}'::uuid[] else private.active_party(v_campaign) end;
  new.shared_with_party := cardinality(v_party) > 0 and v_party <@ new.player_visible_to;

  -- The party changing is not an edit to the row (see the header); a row may have no `updated_at`.
  if tg_op = 'UPDATE'
     and current_setting('grimoire.party_join', true) = 'on'
     and to_jsonb(old) ? 'updated_at' then
    new := jsonb_populate_record(new, jsonb_build_object('updated_at', to_jsonb(old) -> 'updated_at'));
  end if;
  return new;
end;
$function$;

-- The three tables' readers changed their output columns, so they were dropped and recreated: restore their grants.
revoke execute on function public.get_connections(text, uuid, uuid) from public, anon;
grant execute on function public.get_connections(text, uuid, uuid) to authenticated, service_role;
revoke execute on function public.get_world_ties(uuid) from public, anon;
grant execute on function public.get_world_ties(uuid) to authenticated, service_role;
revoke execute on function public.get_player_connections(uuid, text, uuid, uuid) from public, anon;
grant execute on function public.get_player_connections(uuid, text, uuid, uuid) to authenticated, service_role;

create trigger npcs_record_reveals
  after insert or update of audience, audience_members, location_id on public.npcs
  for each row execute function public.record_npc_reveals_from_npc();
create trigger locations_record_npc_reveals
  after update of is_npcs_shared, audience, audience_members on public.locations
  for each row execute function public.record_npc_reveals_from_location();
create trigger locations_record_reveals
  after insert or update of audience, audience_members on public.locations
  for each row execute function public.record_location_reveals();
