-- #911 wave 3b, #1292 PR 7: a background's feature is a feature row, and its origin feat is found by id.
--
-- Where does this fact live today? `library_backgrounds` and `backgrounds` hold the background's feature as prose in
-- two columns (`feature_name`, `feature_description`), the feat it grants as prose in two more (`feat_grant_name`,
-- `feat_grant_description`), and the same feat a second time as `origin_feat`, `{ name, variant }`, which the client
-- turned into the feat row by slugifying the NAME into a `conceptual_key` on every read (`resolveOriginFeat`). So the
-- feat lived as free text on the background and as a row in `class_features`, joined by a spelling.
-- Why can no existing table hold it? One can: `class_features`, which a class's features, a feat and (wave 3a) a
-- species' traits already are. A background's feature is a row of kind `background_feature` (the kind wave 3a added is
-- the marker that keeps it out of the free pickers), listed at level 1 in the background's `features` map, the shape
-- `system_classes.features` and `species.features` have, so it carries its rules in `mechanics.passive`. The origin
-- feat is the feat row itself: `origin_feat` becomes `{ feature_id, variant }`, and its name and text are the row's.
-- No new table.
-- What does it replace? `feature_name`, `feature_description`, `feat_grant_name` and `feat_grant_description` on both
-- tables, dropped below with their readers moved in the same change; and the lookup of a feat by its spelled name.
--
-- Data.
--   * One `class_features` row per background that has a feature (a name or a text), kind background_feature, listed
--     at level 1 of the background's map. A library background's row is official (no owner), identified as (the
--     background's source_document_key, <its record key>_feature, ruleset); a homebrew background's row is owned like
--     the background (its user, no campaign: a background belongs to its owner, not to a campaign) and carries no
--     source identity. A background with neither a name nor a text gets an empty map.
--   * `origin_feat` is resolved once, here, by the rule `resolveOriginFeat` used until now: the feat's conceptual key
--     (its name slugified), kind feat, category origin or none, the background's own edition. The name is the
--     structured `origin_feat.name`, else the free-text `feat_grant_name` split into "Name (Variant)". Among several
--     rows that match, an official one wins, then the owner's own oldest. A converted reference is data from then on.
--   * An origin feat that resolves to no readable row is not an error and never blocks a deploy (the maintainer,
--     30 Nov 2026: "an unresolvable origin feat is cleared and the DM is told"): `origin_feat` is cleared and the
--     name it carried is kept in `origin_feat_unresolved`, which the background editor shows as "pick the feat again"
--     and which a pick clears (a check holds the two apart). It is a column rather than a notice table because the
--     fact is one line of text about one background, the audience is the background's owner, and its lifetime is the
--     background's: no other row has all three.
-- Nothing is lost: the migration counts the features it read and the rows it wrote, and refuses to go on if they
-- differ. The origin feats it could not resolve are counted and the library's are named in a notice.

alter table public.library_backgrounds add column features jsonb not null default '{}'::jsonb;
alter table public.backgrounds add column features jsonb not null default '{}'::jsonb;
alter table public.library_backgrounds add column origin_feat_unresolved text;
alter table public.backgrounds add column origin_feat_unresolved text;
alter table public.library_backgrounds add constraint library_backgrounds_features_object check (jsonb_typeof(features) = 'object');
alter table public.backgrounds add constraint backgrounds_features_object check (jsonb_typeof(features) = 'object');
comment on column public.library_backgrounds.features is
  'Character level -> ids of the class_features rows (kind background_feature) the background grants, the shape system_classes.features has.';
comment on column public.backgrounds.features is
  'Character level -> ids of the class_features rows (kind background_feature) the background grants, the shape system_classes.features has.';
comment on column public.library_backgrounds.origin_feat_unresolved is
  'The origin feat this background granted before #911 wave 3b, when it named a feat no readable row matched: origin_feat was cleared and the name is kept here until a feat is picked.';
comment on column public.backgrounds.origin_feat_unresolved is
  'The origin feat this background granted before #911 wave 3b, when it named a feat no readable row matched: origin_feat was cleared and the name is kept here until the DM picks the feat again, which clears it.';

create function pg_temp.slug(p_text text) returns text
language sql immutable as $$
  select trim(both '_' from regexp_replace(lower(p_text), '[^a-z0-9]+', '_', 'g'));
$$;

create temp table conv_stats (k text primary key, n integer not null default 0);
insert into conv_stats (k) values
  ('features_read'), ('rows_written'), ('origin_feats'), ('origin_resolved'), ('origin_unresolved');
create temp table conv_unresolved (background text, ruleset text, feat text);

create function pg_temp.bump(p_key text) returns void
language sql as $$
  update conv_stats set n = n + 1 where k = p_key;
$$;

-- One background row -> { features, origin_feat, origin_feat_unresolved }, writing its feature row.
create function pg_temp.convert_background(p_row jsonb, p_library boolean) returns jsonb
language plpgsql as $$
declare
  v_name text := nullif(trim(coalesce(p_row ->> 'feature_name', '')), '');
  v_text text := p_row ->> 'feature_description';
  v_features jsonb := '{}'::jsonb;
  v_id uuid;
  v_grant text := nullif(trim(coalesce(p_row ->> 'feat_grant_name', '')), '');
  v_feat_name text;
  v_variant text;
  v_match text[];
  v_origin jsonb := null;
  v_unresolved text := null;
  v_feat uuid;
begin
  if v_name is not null or nullif(trim(coalesce(v_text, '')), '') is not null then
    perform pg_temp.bump('features_read');
    insert into public.class_features
      (user_id, campaign_id, name, description, source, kind, ruleset, source_document_key, source_record_key,
       source_revision, source_license, ai_provenance, mechanics)
    values (
      case when p_library then null else (p_row ->> 'user_id')::uuid end,
      null,
      coalesce(v_name, 'Feature'),
      v_text,
      p_row ->> 'source',
      'background_feature',
      p_row ->> 'ruleset',
      case when p_library then p_row ->> 'source_document_key' end,
      case when p_library then (p_row ->> 'source_record_key') || '_feature' end,
      case when p_library then p_row ->> 'source_revision' end,
      case when p_library then p_row ->> 'source_license' end,
      nullif(p_row -> 'ai_provenance', 'null'::jsonb),
      '{}'::jsonb)
    returning id into v_id;
    perform pg_temp.bump('rows_written');
    v_features := jsonb_build_object('1', jsonb_build_array(v_id::text));
  end if;

  -- The origin feat the background named: its structured form, else the free text split into name and variant.
  if jsonb_typeof(p_row -> 'origin_feat') = 'object' and nullif(trim(coalesce(p_row -> 'origin_feat' ->> 'name', '')), '') is not null then
    v_feat_name := trim(p_row -> 'origin_feat' ->> 'name');
    v_variant := nullif(trim(coalesce(p_row -> 'origin_feat' ->> 'variant', '')), '');
  elsif v_grant is not null then
    v_match := regexp_match(v_grant, '^(.+?)\s*\(([^)]+)\)\s*$');
    if v_match is not null then
      v_feat_name := trim(v_match[1]);
      v_variant := trim(v_match[2]);
    else
      v_feat_name := v_grant;
    end if;
  end if;

  if v_feat_name is not null then
    perform pg_temp.bump('origin_feats');
    select f.id into v_feat
      from public.class_features f
     where f.kind = 'feat'
       and f.conceptual_key = pg_temp.slug(v_feat_name)
       and (f.feat_category = 'origin' or f.feat_category is null)
       and (p_row ->> 'ruleset' is null or f.ruleset is null or f.ruleset = p_row ->> 'ruleset')
       and (f.user_id is null or (not p_library and f.user_id = (p_row ->> 'user_id')::uuid))
     order by (f.user_id is null) desc, f.created_at, f.id
     limit 1;
    if v_feat is not null then
      v_origin := jsonb_build_object('feature_id', v_feat::text, 'variant', to_jsonb(v_variant));
      perform pg_temp.bump('origin_resolved');
    else
      v_unresolved := coalesce(v_grant, v_feat_name || coalesce(' (' || v_variant || ')', ''));
      perform pg_temp.bump('origin_unresolved');
      if p_library then
        insert into conv_unresolved values (p_row ->> 'name', p_row ->> 'ruleset', v_unresolved);
      end if;
    end if;
  end if;

  return jsonb_build_object('features', v_features, 'origin_feat', v_origin, 'origin_feat_unresolved', to_jsonb(v_unresolved));
end;
$$;

do $$
declare
  v_row record;
  v_out jsonb;
  v_read integer;
  v_written integer;
  v_notice text;
begin
  for v_row in select to_jsonb(b) as j from public.library_backgrounds b order by b.id loop
    v_out := pg_temp.convert_background(v_row.j, true);
    update public.library_backgrounds
       set features = v_out -> 'features',
           origin_feat = case when jsonb_typeof(v_out -> 'origin_feat') = 'object' then v_out -> 'origin_feat' end,
           origin_feat_unresolved = v_out ->> 'origin_feat_unresolved'
     where id = v_row.j ->> 'id';
  end loop;

  for v_row in select to_jsonb(b) as j from public.backgrounds b order by b.created_at, b.id loop
    v_out := pg_temp.convert_background(v_row.j, false);
    update public.backgrounds
       set features = v_out -> 'features',
           origin_feat = case when jsonb_typeof(v_out -> 'origin_feat') = 'object' then v_out -> 'origin_feat' end,
           origin_feat_unresolved = v_out ->> 'origin_feat_unresolved'
     where id = (v_row.j ->> 'id')::uuid;
  end loop;

  select n into v_read from conv_stats where k = 'features_read';
  select n into v_written from conv_stats where k = 'rows_written';
  if v_written <> v_read then
    raise exception 'background features: % read, % written', v_read, v_written;
  end if;
  if exists (
    select 1 from (
      select features from public.library_backgrounds
      union all select features from public.backgrounds
    ) bg
    cross join lateral jsonb_each(bg.features) as lvl(level, ids)
    cross join lateral jsonb_array_elements_text(lvl.ids) as m(feature_id)
    where not exists (select 1 from public.class_features cf where cf.id::text = m.feature_id and cf.kind = 'background_feature')
  ) then
    raise exception 'a background lists a feature that is not a background_feature row';
  end if;

  -- An origin feat that matched nothing is cleared and recorded, never raised: the DM is told in the editor.
  select string_agg(k || ' ' || n, ', ' order by k) into v_notice from conv_stats;
  raise notice 'background features: %', v_notice;
  for v_row in select * from conv_unresolved order by background, ruleset loop
    raise notice 'origin feat unresolved (library): % (%) | %', v_row.background, coalesce(v_row.ruleset, 'any'), v_row.feat;
  end loop;
end;
$$;

drop table conv_stats;
drop table conv_unresolved;
-- Its helpers go too, so no later migration on the same connection meets them (pg_temp lives for the session).
drop function pg_temp.convert_background(jsonb, boolean);
drop function pg_temp.bump(text);
drop function pg_temp.slug(text);

-- What the rows replace.
alter table public.library_backgrounds drop column feature_name;
alter table public.library_backgrounds drop column feature_description;
alter table public.library_backgrounds drop column feat_grant_name;
alter table public.library_backgrounds drop column feat_grant_description;
alter table public.backgrounds drop column feature_name;
alter table public.backgrounds drop column feature_description;
alter table public.backgrounds drop column feat_grant_name;
alter table public.backgrounds drop column feat_grant_description;

-- The shape a reference has from now on, held by the table: a feat row's id (never a name), and a pick clears the
-- notice that the old one could not be found.
alter table public.library_backgrounds add constraint library_backgrounds_origin_feat_by_id
  check (origin_feat is null or (jsonb_typeof(origin_feat) = 'object' and origin_feat ? 'feature_id' and not origin_feat ? 'name'));
alter table public.backgrounds add constraint backgrounds_origin_feat_by_id
  check (origin_feat is null or (jsonb_typeof(origin_feat) = 'object' and origin_feat ? 'feature_id' and not origin_feat ? 'name'));
alter table public.library_backgrounds add constraint library_backgrounds_origin_feat_notice
  check (origin_feat is null or origin_feat_unresolved is null);
alter table public.backgrounds add constraint backgrounds_origin_feat_notice
  check (origin_feat is null or origin_feat_unresolved is null);

-- A background deleted takes its own feature row with it: nothing reads it once the map that listed it is gone, unless
-- another background still lists the row (adopt_content can share one), which then keeps it.
create or replace function public.cleanup_background_references()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update party_members
  set background_id = null
  where background_id = old.id::text;

  delete from class_features f
   where f.kind = 'background_feature'
     and f.user_id = old.user_id
     and f.id::text in (
       select m.feature_id
         from jsonb_each(case when jsonb_typeof(old.features) = 'object' then old.features else '{}'::jsonb end) as lvl(level, ids)
        cross join lateral jsonb_array_elements_text(case when jsonb_typeof(lvl.ids) = 'array' then lvl.ids else '[]'::jsonb end) as m(feature_id))
     and not exists (
       select 1
         from public.backgrounds b
        cross join lateral jsonb_each(case when jsonb_typeof(b.features) = 'object' then b.features else '{}'::jsonb end) as lvl2(level, ids)
        cross join lateral jsonb_array_elements_text(case when jsonb_typeof(lvl2.ids) = 'array' then lvl2.ids else '[]'::jsonb end) as m2(feature_id)
        where b.id <> old.id
          and m2.feature_id = f.id::text);

  return old;
end;
$function$;

-- The nested rows a background holds, for the DM's review of a character's content and its lock: its feature row, and
-- the feat it grants, join a class's features as `feat` rows at level 1.
create or replace function private.content_nested_refs(p_kind text, p_id uuid)
 returns table(kind text, id uuid, lvl text)
 language plpgsql
 stable
 set search_path to ''
as $function$
declare
  v_table text := case p_kind
    when 'species' then 'species' when 'background' then 'backgrounds' when 'class' then 'custom_classes'
    when 'subclass' then 'custom_subclasses' end;
  v_row jsonb;
begin
  if v_table is null or p_id is null then
    return;
  end if;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_table) into v_row using p_id;
  if v_row is null then
    return;
  end if;
  if p_kind in ('class', 'subclass', 'species', 'background') and jsonb_typeof(v_row -> 'features') = 'object' then
    return query
      select 'feat'::text, private.try_uuid(f.ref), m.lvl
        from jsonb_each(v_row -> 'features') as m(lvl, ids),
             jsonb_array_elements_text(
               case when jsonb_typeof(m.ids) = 'array' then m.ids else '[]'::jsonb end) as f(ref)
       where private.try_uuid(f.ref) is not null;
  end if;
  if p_kind = 'background' and private.try_uuid(v_row -> 'origin_feat' ->> 'feature_id') is not null then
    return query select 'feat'::text, private.try_uuid(v_row -> 'origin_feat' ->> 'feature_id'), '1'::text;
  end if;
  if p_kind = 'species' and jsonb_typeof(v_row -> 'subraces') = 'array' then
    return query
      select 'feat'::text, private.try_uuid(f.ref), m.lvl
        from jsonb_array_elements(v_row -> 'subraces') as sub(entry),
             jsonb_each(case when jsonb_typeof(sub.entry -> 'features') = 'object' then sub.entry -> 'features' else '{}'::jsonb end) as m(lvl, ids),
             jsonb_array_elements_text(
               case when jsonb_typeof(m.ids) = 'array' then m.ids else '[]'::jsonb end) as f(ref)
       where private.try_uuid(f.ref) is not null;
  end if;
  if p_kind = 'subclass' and jsonb_typeof(v_row -> 'granted_spells') = 'object' then
    return query
      select 'spell'::text, private.try_uuid(g.ref), m.lvl
        from jsonb_each(v_row -> 'granted_spells') as m(lvl, ids),
             jsonb_array_elements_text(
               case when jsonb_typeof(m.ids) = 'array' then m.ids else '[]'::jsonb end) as g(ref)
       where private.try_uuid(g.ref) is not null;
  end if;
  if p_kind = 'species' and jsonb_typeof(v_row -> 'granted_spells') = 'array' then
    return query
      select 'spell'::text, private.try_uuid(g.entry ->> 'spell_id'), g.entry ->> 'min_level'
        from jsonb_array_elements(v_row -> 'granted_spells') as g(entry)
       where private.try_uuid(g.entry ->> 'spell_id') is not null;
  end if;
end;
$function$;

-- A background adopted into a table (a player's character content the DM takes in) brings its feature row, and the feat
-- it grants, on the same terms as a class's features. A feat the owner cannot hand over (another account's row) is
-- not carried: the grant is cleared and its name kept for the DM, as the migration above does for an unresolvable one.
create or replace function private.adopt_content(p_kind text, p_ref uuid, p_campaign_id uuid, p_owner uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_table text := case p_kind
    when 'species' then 'species' when 'background' then 'backgrounds'
    when 'class' then 'custom_classes' when 'subclass' then 'custom_subclasses'
    when 'spell' then 'spells' when 'feat' then 'class_features' end;
  v_scoped boolean := p_kind <> 'background';
  v_row jsonb;
  v_table_owner uuid;
  v_new_id uuid;
  v_existing uuid;
  v_grants jsonb;
  v_grant jsonb;
  v_spell uuid;
  v_subraces jsonb;
  v_subrace jsonb;
  v_origin uuid;
  v_adopted_origin uuid;
begin
  if v_table is null then
    raise exception 'Unknown content kind %', p_kind;
  end if;

  execute format('select to_jsonb(t) from public.%I t where t.id = $1', v_table) into v_row using p_ref;
  if v_row is null then
    return null;
  end if;

  -- Already the table's, or nobody's (a system feature): nothing to copy.
  if v_row ->> 'user_id' is null
     or (private.is_table_dm(p_campaign_id, (v_row ->> 'user_id')::uuid)
         and (not v_scoped or v_row ->> 'campaign_id' is null
              or (v_row ->> 'campaign_id')::uuid = p_campaign_id)) then
    return p_ref;
  end if;

  if p_owner is null or (v_row ->> 'user_id')::uuid is distinct from p_owner then
    return null;
  end if;

  -- An earlier copy of this very row.
  execute format($q$
    select t.id from public.%I t
     where private.is_table_dm($1, t.user_id)
       and (%s)
       and t.provenance ->> 'adopted_from' = $2
     order by t.created_at
     limit 1
  $q$, v_table, case when v_scoped then 't.campaign_id is null or t.campaign_id = $1' else 'true' end)
    into v_existing using p_campaign_id, p_ref::text;
  if v_existing is not null then
    return v_existing;
  end if;

  select c.user_id into v_table_owner from public.campaigns c where c.id = p_campaign_id;
  if v_table_owner is null then
    raise exception 'Campaign not found';
  end if;

  -- The copy does not keep what the player's row said about where it came
  -- from. The book keys say "this IS that book's entry", which is a claim only
  -- a row the DM made can stand behind (and an account holds at most one row
  -- per pair of keys, so a second player's copy of the same entry could not be
  -- approved at all). The source and licence fields would have the table's own
  -- content display a book's name over text a player wrote. What the row
  -- claimed is kept in provenance, where it identifies and displays nothing.
  -- AI provenance is not a claim about a book and stays: it has to travel.
  v_new_id := gen_random_uuid();
  v_row := v_row || jsonb_build_object(
    'id', v_new_id,
    'user_id', v_table_owner,
    'created_at', now(),
    'updated_at', now(),
    'source_document_key', null,
    'source_record_key', null,
    'source_revision', null,
    'source_license', null,
    'source', null,
    'source_title', null,
    'source_url', null,
    'conceptual_key', null,
    'open5e_import', false,
    'provenance', coalesce(nullif(v_row -> 'provenance', 'null'::jsonb), '{}'::jsonb)
                  || jsonb_build_object(
                       'adopted_from', p_ref::text,
                       'adopted_claims', jsonb_build_object(
                         'document', v_row -> 'source_document_key',
                         'record', v_row -> 'source_record_key',
                         'source', v_row -> 'source')));
  if v_scoped then
    v_row := v_row || jsonb_build_object('campaign_id', p_campaign_id);
  end if;

  -- What it points at comes too, on the same terms.
  if p_kind in ('class', 'subclass') then
    v_row := v_row || jsonb_build_object(
      'features', private.adopt_id_map(v_row -> 'features', 'feat', p_campaign_id, p_owner));
  end if;
  if p_kind = 'subclass' then
    v_row := v_row || jsonb_build_object(
      'granted_spells', private.adopt_id_map(v_row -> 'granted_spells', 'spell', p_campaign_id, p_owner));
  end if;
  -- A species' traits are feature rows, in its map and in each subrace's: they come on the same terms as a class's.
  if p_kind = 'species' then
    v_row := v_row || jsonb_build_object(
      'features', private.adopt_id_map(v_row -> 'features', 'feat', p_campaign_id, p_owner));
    if jsonb_typeof(v_row -> 'subraces') = 'array' then
      v_subraces := '[]'::jsonb;
      for v_subrace in select * from jsonb_array_elements(v_row -> 'subraces') loop
        v_subrace := v_subrace || jsonb_build_object(
          'features', private.adopt_id_map(v_subrace -> 'features', 'feat', p_campaign_id, p_owner));
        v_subraces := v_subraces || jsonb_build_array(v_subrace);
      end loop;
      v_row := v_row || jsonb_build_object('subraces', v_subraces);
    end if;
  end if;
  -- A background's feature is a feature row; the feat it grants is a reference to a feat row, adopted the same way.
  if p_kind = 'background' then
    v_row := v_row || jsonb_build_object(
      'features', private.adopt_id_map(v_row -> 'features', 'feat', p_campaign_id, p_owner));
    v_origin := private.try_uuid(v_row -> 'origin_feat' ->> 'feature_id');
    if v_origin is not null then
      v_adopted_origin := private.adopt_content('feat', v_origin, p_campaign_id, p_owner);
      if v_adopted_origin is null then
        v_row := (v_row - 'origin_feat') || jsonb_build_object(
          'origin_feat_unresolved',
          (select f.name from public.class_features f where f.id = v_origin));
      else
        v_row := jsonb_set(v_row, '{origin_feat,feature_id}', to_jsonb(v_adopted_origin::text));
      end if;
    end if;
  end if;
  if p_kind = 'species' and jsonb_typeof(v_row -> 'granted_spells') = 'array' then
    v_grants := '[]'::jsonb;
    for v_grant in select * from jsonb_array_elements(v_row -> 'granted_spells') loop
      if private.try_uuid(v_grant ->> 'spell_id') is not null then
        v_spell := private.adopt_content('spell', private.try_uuid(v_grant ->> 'spell_id'), p_campaign_id, p_owner);
        if v_spell is null then
          continue;
        end if;
        v_grant := v_grant || jsonb_build_object('spell_id', v_spell::text);
      end if;
      v_grants := v_grants || jsonb_build_array(v_grant);
    end loop;
    v_row := v_row || jsonb_build_object('granted_spells', v_grants);
  end if;

  execute format('insert into public.%I select (jsonb_populate_record(null::public.%I, $1)).*', v_table, v_table)
    using v_row;
  return v_new_id;
end;
$function$;

-- Temp objects live as long as the session, and one session applies every pending migration (a replay, `db push`):
-- the next conversion reuses these names, so each drops its own.
drop function pg_temp.slug(text);
drop function pg_temp.bump(text);
drop function pg_temp.convert_background(jsonb, boolean);
