-- A library picture is stored once (#1292 first-pass row 10): on the row of the monster, spell or item it shows, as species, classes and
-- backgrounds have always had it. Five tables become one.
--
-- 1. Where the fact lives today: twice. library_monsters, library_spells and library_items hold image and focal point, and the two
--    *_canonical tables and library_art_defaults hold the same again, brought over by three sync functions and by every writer. In
--    production on 1 Dec 2026 not one of 3,543 monsters, 1,353 spells and 2,811 items differed between its two copies.
-- 2. The columns those tables had and the rows did not move to the rows (cutout, when a focal point was last checked). The one table left
--    is a different audience: a person's own picture over a library entry, readable by that person alone. Monsters and spells shared its
--    shape, so they share it.
-- 3. What it replaces: library_monster_art, library_spell_art, library_monster_art_canonical, library_spell_art_canonical,
--    library_art_defaults and sync_library_{monster,spell,item}_art.

alter table public.library_monsters add column cutout_url text, add column focal_point_checked_at timestamptz;
alter table public.library_spells add column focal_point_checked_at timestamptz;
alter table public.library_items add column focal_point_checked_at timestamptz;
comment on column public.library_monsters.cutout_url is 'The picture without its background (#917), for a Table token.';
comment on column public.library_monsters.focal_point_checked_at is 'When an admin last looked at the focal point of this picture; null: not yet.';
comment on column public.library_spells.focal_point_checked_at is 'See library_monsters.focal_point_checked_at.';
comment on column public.library_items.focal_point_checked_at is 'See library_monsters.focal_point_checked_at.';

-- A picture that lives only in the old place moves; a row that has its own keeps it.
update public.library_monsters m
   set image_url = coalesce(m.image_url, c.image_url), portrait_focal_point = coalesce(m.portrait_focal_point, c.portrait_focal_point),
       cutout_url = c.cutout_url, focal_point_checked_at = c.focal_point_checked_at
  from public.library_monster_art_canonical c
 where c.entry_id = m.id;
update public.library_spells s
   set image_url = coalesce(s.image_url, c.image_url), image_focal_point = coalesce(s.image_focal_point, c.portrait_focal_point),
       focal_point_checked_at = c.focal_point_checked_at
  from public.library_spell_art_canonical c
 where c.entry_id = s.id;
update public.library_items i
   set image_url = coalesce(i.image_url, d.image_url), image_focal_point = coalesce(i.image_focal_point, d.image_focal_point),
       focal_point_checked_at = d.focal_point_checked_at
  from public.library_art_defaults d
 where d.content_type = 'item' and d.content_name = lower(i.name);

create table public.library_art_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('monster', 'spell')),
  entry_id text not null,
  image_url text,
  cutout_url text,
  portrait_focal_point jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, kind, entry_id)
);
comment on table public.library_art_overrides is 'A person''s own picture over a library monster or spell. A null field is no override: the library''s shows.';
create trigger library_art_overrides_updated_at
  before update on public.library_art_overrides
  for each row execute procedure update_updated_at();
alter table public.library_art_overrides enable row level security;
-- Own rows only. The old tables also let a campaign's members read each other's, which nothing ever asked for.
create policy "library_art_overrides_select" on public.library_art_overrides for select using ((select auth.uid()) = user_id);
create policy "library_art_overrides_insert" on public.library_art_overrides for insert with check ((select auth.uid()) = user_id);
create policy "library_art_overrides_update" on public.library_art_overrides for update using ((select auth.uid()) = user_id);
create policy "library_art_overrides_delete" on public.library_art_overrides for delete using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.library_art_overrides to authenticated, service_role;

insert into public.library_art_overrides (user_id, kind, entry_id, image_url, cutout_url, portrait_focal_point, updated_at)
select user_id, 'monster', entry_id, image_url, cutout_url, portrait_focal_point, updated_at from public.library_monster_art
union all
select user_id, 'spell', entry_id, image_url, null, portrait_focal_point, updated_at from public.library_spell_art;

create or replace function public.browse_monsters(p_slugs text[], p_ruleset text, p_campaign_id uuid DEFAULT NULL::uuid, p_search text DEFAULT NULL::text, p_source text DEFAULT 'all'::text, p_type text DEFAULT NULL::text, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0, p_lock_count integer DEFAULT 0) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with
  pat as (select private.contains_pattern(p_search) as p),
  lib as (
    select lm.id, lm.name, lm.size, lm.monster_type, lm.habitat, lm.source, lm.source_title,
           true as is_shared, lm.tags,
           coalesce(own.image_url, lm.image_url) as image_url,
           coalesce(own.portrait_focal_point, lm.portrait_focal_point) as portrait_focal_point,
           null::timestamptz as created_at,
           0 as origin,
           lm.id as lib_id, null::uuid as own_id, null::uuid as campaign_id
      from public.library_monsters lm
      left join public.library_art_overrides own on own.kind = 'monster' and own.entry_id = lm.id and own.user_id = (select auth.uid())
     where lm.source = any (p_slugs) and lm.ruleset = p_ruleset
  ),
  own as (
    select m.id::text as id, m.name, m.size, m.monster_type, m.habitat, m.source, m.source_title,
           false as is_shared, m.tags, m.image_url, m.portrait_focal_point,
           m.created_at,
           1 as origin,
           null::text as lib_id, m.id as own_id, m.campaign_id
      from public.monsters m
     -- This campaign's rows whoever wrote them, the caller's library, and the
     -- owner's, which a co-DM reads (#590) and the monster views mark read-only.
     where not m.open5e_import
       and (m.ruleset is null or m.ruleset = p_ruleset)
       and (m.campaign_id = p_campaign_id
            or (m.campaign_id is null
                and (m.user_id = auth.uid()
                     or m.user_id = (select c.user_id from public.campaigns c where c.id = p_campaign_id))))
  ),
  scoped as (select * from lib union all select * from own),
  filtered as (
    select s.* from scoped s, pat
     where (coalesce(p_source, 'all') = 'all'
            or (p_source = 'custom' and not s.is_shared)
            or (p_source = 'campaign' and s.campaign_id = p_campaign_id)
            or s.source = p_source)
       and (p_type is null or s.monster_type = p_type)
       and (pat.p is null
            or s.name ilike pat.p
            or s.monster_type ilike pat.p
            or s.habitat ilike pat.p
            or exists (select 1 from unnest(s.tags) t where t ilike pat.p))
  ),
  page as (
    select * from filtered
     order by lower(name), name, origin, id
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  ),
  -- The stat summary is read for the page's rows only. `filtered` is used twice
  -- (the page and the totals), so it is materialised, and reading the stat
  -- block there unpacked it for every monster in scope on every page. Each row
  -- carries its key typed for its own table, so the join needs no cast.
  paged as (
    select p.*, coalesce(lm.stat_block, m.stat_block) as sb
      from page p
      left join public.library_monsters lm on lm.id = p.lib_id
      left join public.monsters m on m.id = p.own_id
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'size', size, 'monster_type', monster_type, 'habitat', habitat,
               'source', source, 'source_title', source_title, 'is_shared', is_shared, 'tags', tags,
               'image_url', image_url, 'portrait_focal_point', portrait_focal_point,
               'challenge_rating', sb -> 'challenge_rating', 'armor_class', sb -> 'armor_class',
               'hit_points', sb -> 'hit_points')
             order by lower(name), name, origin, id)
        from paged), '[]'::jsonb)
  ) || case when greatest(p_offset, 0) = 0 then jsonb_build_object(
    'total', (select count(*) from filtered),
    'scope_total', (select count(*) from scoped),
    'selectable_ids', coalesce((select jsonb_agg(id order by id) from filtered where not is_shared), '[]'::jsonb),
    -- The NEWEST own monsters beyond the quota, the ones MonsterList locked.
    'locked_ids', coalesce((
      select jsonb_agg(id) from (
        select id from own order by created_at desc, id limit greatest(p_lock_count, 0)
      ) l), '[]'::jsonb)
  ) else '{}'::jsonb end
$$;

create or replace function public.browse_spells(p_slugs text[], p_ruleset text, p_campaign_id uuid DEFAULT NULL::uuid, p_search text DEFAULT NULL::text, p_level integer DEFAULT NULL::integer, p_school text DEFAULT NULL::text, p_class text DEFAULT NULL::text, p_source text DEFAULT 'all'::text, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0, p_extra_ids text[] DEFAULT NULL::text[]) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with
  pat as (select private.contains_pattern(p_search) as p),
  lib as (
    select s.id, s.name, s.level, s.school, s.ritual, s.casting_time, s.range, s.components,
           s.concentration, s.classes, s.tags, s.source, s.source_title, s.source_url,
           coalesce(mine.image_url, s.image_url) as image_url,
           coalesce(mine.portrait_focal_point, s.image_focal_point) as image_focal_point,
           true as is_shared, false as is_own, 0 as origin
      from public.library_spells s
      left join public.library_art_overrides mine on mine.kind = 'spell' and mine.entry_id = s.id and mine.user_id = (select auth.uid())
     where s.source = any (p_slugs) and s.ruleset = p_ruleset
  ),
  -- No user filter, on purpose: spells_select lets a player read the custom
  -- spells of a DM they share a campaign with, and the player's spell list
  -- relies on it. Scoped by campaign like useAllSpells. So a listed custom
  -- spell is not necessarily the caller's: `is_own` says which are, and only
  -- those can be edited or selected.
  own as (
    select s.id::text as id, s.name, s.level::int, s.school, s.ritual, s.casting_time, s.range, s.components,
           s.concentration, s.classes, s.tags, s.source, s.source_title, s.source_url,
           s.image_url, s.image_focal_point,
           s.source_record_key is not null as is_shared,
           s.user_id = (select auth.uid()) as is_own, 1 as origin
      from public.spells s
     where not s.open5e_import
       and (s.ruleset is null or s.ruleset = p_ruleset)
       and (s.campaign_id is null or s.campaign_id = p_campaign_id)
  ),
  scoped as (select * from lib union all select * from own),
  filtered as (
    select f.* from scoped f, pat
     where (coalesce(p_source, 'all') = 'all'
            or (p_source = 'custom' and not f.is_shared)
            or f.source = p_source)
       and (p_level is null or f.level = p_level)
       and (p_school is null or f.school = p_school)
       and (p_class is null or p_class = any (f.classes) or f.id = any (p_extra_ids))
       and (pat.p is null or f.name ilike pat.p)
  ),
  page as (
    select * from filtered
     order by level, lower(name), name, origin, id
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'level', level, 'school', school, 'ritual', ritual,
               'casting_time', casting_time, 'range', range, 'components', components,
               'concentration', concentration, 'classes', classes, 'tags', tags,
               'source', source, 'source_title', source_title, 'source_url', source_url,
               'image_url', image_url, 'image_focal_point', image_focal_point, 'is_shared', is_shared,
               'is_own', is_own)
             order by level, lower(name), name, origin, id)
        from page), '[]'::jsonb)
  ) || case when greatest(p_offset, 0) = 0 then jsonb_build_object(
    'total', (select count(*) from filtered),
    'selectable_ids', coalesce((select jsonb_agg(id order by id) from filtered where is_own and not is_shared), '[]'::jsonb)
  ) else '{}'::jsonb end
$$;

-- The default picture by name is gone with its table: a library row has its own, and an own item shows what it holds.
create or replace function public.browse_items(p_slugs text[], p_ruleset text, p_campaign_id uuid DEFAULT NULL::uuid, p_search text DEFAULT NULL::text, p_type text DEFAULT NULL::text, p_rarity text DEFAULT NULL::text, p_source text DEFAULT NULL::text, p_scope text DEFAULT NULL::text, p_limit integer DEFAULT 48, p_offset integer DEFAULT 0) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with
  pat as (select private.contains_pattern(p_search) as p),
  own as (
    select i.id::text as id, i.name, i.item_type, i.rarity, i.subtype, i.tags, i.source, i.source_title,
           i.source_document_key, i.source_record_key, coalesce(nullif(i.image_url, ''), i.bases -> 'items' -> 0 ->> 'image_url') as image_url,
           case when nullif(i.image_url, '') is null and i.bases is not null then i.bases -> 'items' -> 0 -> 'focal_point' else i.image_focal_point end as image_focal_point,
           i.damage_rolls, i.armor, i.charges, i.requires_attunement, i.bases, i.content is not null as has_content,
           i.campaign_id, false as is_shared, 1 as origin
      from public.items i
     -- The caller's own rows (other campaigns' too, for the 'other_campaign'
     -- scope), plus this campaign's rows whoever wrote them and the owner's
     -- library, which a co-DM reads (#590) and the item view marks read-only.
     where (i.ruleset is null or i.ruleset = p_ruleset)
       and ((i.user_id = auth.uid()
             and (p_scope = 'other_campaign' or i.campaign_id is null or i.campaign_id = p_campaign_id))
            or i.campaign_id = p_campaign_id
            or (i.campaign_id is null
                and i.user_id = (select c.user_id from public.campaigns c where c.id = p_campaign_id)))
  ),
  lib as (
    select l.id, l.name, l.item_type, l.rarity, l.subtype, l.tags, l.source, l.source_title,
           l.source_document_key, l.source_record_key, coalesce(nullif(l.image_url, ''), l.bases -> 'items' -> 0 ->> 'image_url') as image_url,
           case when nullif(l.image_url, '') is null and l.bases is not null then l.bases -> 'items' -> 0 -> 'focal_point' else l.image_focal_point end as image_focal_point,
           l.damage_rolls, l.armor, l.charges, l.requires_attunement, l.bases, false as has_content,
           null::uuid as campaign_id, true as is_shared, 0 as origin
      from public.library_items l
     where l.source_document_key = any (array['grimoire-bundled'] || p_slugs)
       and (l.ruleset is null or l.ruleset = p_ruleset)
       -- An own row shadows its library twin: by identity when it carries
       -- both keys, else by name when it has a source; homebrew never does.
       -- Two anti-joins rather than one with an OR: each is an equality the
       -- planner can hash, where the OR forced a nested loop of every library
       -- row against every own row (#999 6.1).
       and not exists (
         select 1 from own o
          where o.source_document_key = l.source_document_key
            and o.source_record_key = l.source_record_key
       )
       and not exists (
         select 1 from own o
          where o.source is not null
            and not (o.source_document_key is not null and o.source_record_key is not null)
            and lower(o.name) = lower(l.name)
       )
  ),
  merged as (
    select m.*,
           case when m.is_shared then 'library'
                when m.campaign_id is null then 'general'
                when m.campaign_id = p_campaign_id then 'campaign'
                else 'other_campaign' end as scope
      from (select * from lib union all select * from own) m
  ),
  filtered as (
    select f.* from merged f, pat
     where (p_type is null or f.item_type = p_type)
       and (p_rarity is null or f.rarity = p_rarity)
       and (p_source is null or coalesce(f.source_document_key, f.source) = p_source)
       and (p_scope is null or f.scope = p_scope)
       and (pat.p is null
            or f.name ilike pat.p
            or f.subtype ilike pat.p
            or exists (select 1 from unnest(f.tags) t where t ilike pat.p)
            -- "longsword" finds what comes on one.
            or exists (select 1 from jsonb_array_elements(f.bases -> 'items') b join public.library_items bl on bl.id = b ->> 'item' where bl.name ilike pat.p))
  ),
  page as (
    select * from filtered
     order by lower(name), name, origin, id
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'item_type', item_type, 'rarity', rarity, 'tags', tags,
               'image_url', image_url, 'image_focal_point', image_focal_point,
               'damage_rolls', damage_rolls, 'armor', armor, 'charges', charges,
               'requires_attunement', requires_attunement, 'base_count', coalesce(jsonb_array_length(bases -> 'items'), 0),
               'has_content', has_content, 'campaign_id', campaign_id, 'is_shared', is_shared,
               'source', source, 'source_title', source_title, 'source_document_key', source_document_key)
             order by lower(name), name, origin, id)
        from page), '[]'::jsonb)
  ) || case when greatest(p_offset, 0) = 0 then jsonb_build_object(
    'total', (select count(*) from filtered),
    'selectable_ids', coalesce((select jsonb_agg(id order by id) from filtered where not is_shared), '[]'::jsonb),
    -- The Source filter's options: the books and sources of what the page can show.
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('slug', source, 'title', title) order by lower(coalesce(title, source)))
        from (select coalesce(source_document_key, source) as source, max(source_title) as title
                from merged where coalesce(source_document_key, source) is not null
               group by coalesce(source_document_key, source)) s
    ), '[]'::jsonb)
  ) else '{}'::jsonb end
$$;

drop function public.sync_library_monster_art();
drop function public.sync_library_spell_art();
drop function public.sync_library_item_art();
drop table public.library_monster_art, public.library_spell_art, public.library_monster_art_canonical, public.library_spell_art_canonical, public.library_art_defaults;
