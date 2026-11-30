-- #911 wave 3a, #1292 PR 7: a species' traits are feature rows carrying their rules.
--
-- Where does this fact live today? `library_species.traits` and `species.traits` hold each trait as prose,
-- `{ name, description }`, and every subrace holds its own `traits` the same way. The rules a trait carries were
-- found some other way: Powerful Build (counts as one size larger for carrying) by a `carries_as_larger` flag inside
-- the trait jsonb, set by a migration from the trait's name and words; natural armour by the species' own
-- `natural_armor_ac` column; darkvision by the trait's name, its range read out of the prose. So one fact (what a
-- trait does) lived on the species row and, as prose, in the trait.
-- Why can no existing table hold it? One can: `class_features`, the table a class's features and a feat already are,
-- carries a rule in `mechanics.passive` (#911 wave 1), and its `kind` is the marker a dedicated feature needs (the
-- maintainer, 29 Nov 2026: "just mark them as such so they aren't available to normal selection"). A species lists
-- its trait rows in a per-level `features` map, the shape `system_classes.features` has. No new table.
-- What does it replace? `library_species.traits`, `species.traits`, each subrace's `traits`, the `carries_as_larger`
-- flag and `natural_armor_ac` on both species tables, all dropped below, and their readers move in the same change
-- (`traitTextCarriesAsLarger`, the darkvision name and prose parsing, the natural armour seed).
--
-- `class_features.kind` widens to feature | feat | species_trait | background_feature. Only species_trait is used
-- here; background_feature is added with it because the architecture fixes the four together (wave 3b uses it).
--
-- Data. One `class_features` row per trait, kind species_trait, listed at level 1 in the species' (or subrace's) map:
--   * a library species' rows are official (no owner), identified as (the species' source_document_key,
--     <species record key>_<trait slug>, ruleset), a subrace's traits carrying the subrace's slug as well;
--   * a homebrew species' rows are owned like the species (its user and campaign) and carry no source identity;
--   * `carries_as_larger`  ->  passive size effect, purpose carry, one step (Powerful Build and its kin);
--   * `natural_armor_ac`   ->  passive ac_base effect labelled "Natural Armor". The species' own trait that states the
--     number in its rules text ("your Armour Class is 13 plus your Dexterity modifier") carries it, so the effect and
--     its words are one row; where no trait states it, a new "Natural Armor" trait does. The ability the formula adds
--     and whether a shield still works are read from that one trait's text, the only place they were ever written
--     (the column held the base alone); text that says neither leaves a flat base that allows a shield.
--   * senses the trait's words state outright become `sense` effects: "darkvision" (or blindsight, tremorsense,
--     truesight) with a range in feet in its own sentence ("You have Darkvision with a range of 60 feet", "Your
--     darkvision has a radius of 120 feet", "Blindsight 10 ft."). Neither table had a structured range, so this is
--     the one place prose is read, once, here, and the trait's name plays no part (Superior Darkvision is just a larger
--     number) except for a trait named for the sense whose prose never says the word (the 2014 SRD's "Darkvision": "You
--     can see in dim light within 60 feet..."), which takes the first range in its words. A mention with no range sets nothing. The same conversion is `sensesStatedIn` in
--     src/lib/library/traitSenses.ts, which the Open5e importer, the library seed and the species AI apply when
--     they create a trait row; nothing at runtime reads a trait's words. Every trait converted this way is listed
--     in a notice (species, edition, trait, sense, feet) for #1305's audit to verify.
-- A species with no traits gets an empty map. Nothing is lost: the migration counts the traits it read and the rows
-- it wrote, and refuses to go on if they differ.

alter table public.class_features drop constraint class_features_kind_check;
alter table public.class_features add constraint class_features_kind_check
  check (kind in ('feature', 'feat', 'species_trait', 'background_feature'));

alter table public.library_species add column features jsonb not null default '{}'::jsonb;
alter table public.species add column features jsonb not null default '{}'::jsonb;
alter table public.library_species add constraint library_species_features_object check (jsonb_typeof(features) = 'object');
alter table public.species add constraint species_features_object check (jsonb_typeof(features) = 'object');
comment on column public.library_species.features is
  'Character level -> ids of the class_features rows (kind species_trait) the species grants, the shape system_classes.features has. A subrace holds its own `features` the same way.';
comment on column public.species.features is
  'Character level -> ids of the class_features rows (kind species_trait) the species grants, the shape system_classes.features has. A subrace holds its own `features` the same way.';

create function pg_temp.slug(p_text text) returns text
language sql immutable as $$
  select trim(both '_' from regexp_replace(lower(p_text), '[^a-z0-9]+', '_', 'g'));
$$;

create function pg_temp.rich(p_text text) returns text
language sql immutable as $$
  select jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object(
    'type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', p_text)))))::text;
$$;

create temp table conv_stats (k text primary key, n integer not null default 0);
insert into conv_stats (k) values
  ('traits_read'), ('rows_written'), ('size_effects'), ('ac_effects'), ('ac_on_new_row'),
  ('ac_without_ability'), ('senses_converted'), ('darkvision_named_without_range'), ('no_mechanics');
create temp table conv_senses (species text, ruleset text, trait text, sense text, feet integer);

-- A trait's words as plain text: a Tiptap document's text nodes joined, else the text itself.
create function pg_temp.plain_text(p_text text) returns text
language plpgsql immutable as $$
begin
  if p_text is null then return ''; end if;
  if p_text !~ '^\s*\{' then return p_text; end if;
  begin
    return coalesce((select string_agg(t #>> '{}', '') from jsonb_path_query(p_text::jsonb, 'strict $.**.text') t), '');
  exception when others then
    return p_text;
  end;
end;
$$;

-- The senses a trait's words state outright, as sense effects (mirrors sensesStatedIn in src/lib/library/traitSenses.ts):
-- per sentence that names the sense, the range in feet after its name, else one before it; the larger when several.
-- A trait named for the sense takes the first range in its words when they never name it.
create function pg_temp.senses_of(p_text text, p_name text default null) returns jsonb
language plpgsql immutable as $$
declare
  v_txt text := pg_temp.plain_text(p_text);
  v_sense text;
  v_sentence text;
  v_at integer;
  v_m text[];
  v_best integer;
  v_out jsonb := '[]'::jsonb;
begin
  foreach v_sense in array array['darkvision', 'blindsight', 'tremorsense', 'truesight'] loop
    v_best := null;
    for v_sentence in select s from regexp_split_to_table(v_txt, '(?<=[.!?])\s+') s loop
      v_at := position(v_sense in lower(v_sentence));
      if v_at = 0 then continue; end if;
      v_m := regexp_match(substr(v_sentence, v_at + length(v_sense)), '(\d+)[\s-]*(?:feet|foot|ft)\M', 'i');
      if v_m is null then
        v_m := regexp_match(substr(v_sentence, 1, v_at - 1), '(\d+)[\s-]*(?:feet|foot|ft)\M', 'i');
      end if;
      if v_m is null then continue; end if;
      v_best := greatest(coalesce(v_best, 0), v_m[1]::integer);
    end loop;
    -- A trait named for the sense whose prose never says the word (the 2014 SRD's "Darkvision": "You can see in dim light
    -- within 60 feet..."): the name says which sense, the first range in the words how far.
    if v_best is null and coalesce(p_name, '') ilike '%' || v_sense || '%' then
      v_m := regexp_match(v_txt, '(\d+)[\s-]*(?:feet|foot|ft)\M', 'i');
      if v_m is not null then v_best := v_m[1]::integer; end if;
    end if;
    if v_best is not null then
      v_out := v_out || jsonb_build_array(jsonb_build_object('kind', 'sense', 'sense', v_sense, 'feet', v_best));
    end if;
  end loop;
  return v_out;
end;
$$;

create function pg_temp.bump(p_key text) returns void
language sql as $$
  update conv_stats set n = n + 1 where k = p_key;
$$;

-- One list of traits -> its `features` map, writing the rows. `p_row` is the species row as json, `p_record_prefix`
-- the record key the traits' slugs hang under, `p_ac` the natural armour base to attach (species level only).
create function pg_temp.convert_traits(p_traits jsonb, p_row jsonb, p_library boolean, p_record_prefix text, p_ac integer)
returns jsonb
language plpgsql as $$
declare
  v_ids jsonb := '[]'::jsonb;
  v_used text[] := '{}';
  v_trait jsonb;
  v_i integer;
  v_carrier integer := null;
  v_text text;
  v_effects jsonb;
  v_record text;
  v_n integer;
  v_id uuid;
  v_adds jsonb;
  v_senses jsonb;
  v_sense jsonb;
begin
  if jsonb_typeof(p_traits) is distinct from 'array' then
    p_traits := '[]'::jsonb;
  end if;

  -- The trait whose own words state the natural armour base.
  if p_ac is not null then
    for v_i in 0 .. jsonb_array_length(p_traits) - 1 loop
      v_text := pg_temp.plain_text(p_traits -> v_i ->> 'description');
      if v_text ~* 'arm[ou]+r class' and v_text ~* format('\m%s\M', p_ac) then
        v_carrier := v_i;
        exit;
      end if;
    end loop;
  end if;

  for v_i in 0 .. jsonb_array_length(p_traits) - 1 loop
    v_trait := p_traits -> v_i;
    v_text := pg_temp.plain_text(v_trait ->> 'description');
    v_effects := '[]'::jsonb;
    perform pg_temp.bump('traits_read');

    if v_trait ->> 'carries_as_larger' = 'true' then
      v_effects := v_effects || '[{"kind":"size","purpose":"carry","steps":1}]'::jsonb;
      perform pg_temp.bump('size_effects');
    end if;

    if v_carrier = v_i then
      v_adds := case
        when v_text ~* '(plus|\+)\s*(your\s+)?dexterity' then '[{"kind":"ability","ability":"dex"}]'::jsonb
        when v_text ~* '(plus|\+)\s*(your\s+)?constitution' then '[{"kind":"ability","ability":"con"}]'::jsonb
        else '[]'::jsonb end;
      if v_adds = '[]'::jsonb then
        perform pg_temp.bump('ac_without_ability');
      end if;
      v_effects := v_effects || jsonb_build_array(jsonb_build_object(
        'kind', 'ac_base', 'label', 'Natural Armor', 'base', p_ac, 'add', v_adds,
        'allows_shield', not (v_text ~* '(cannot|can''t|can not|may not|unable to)\s+(use|carry|wield|benefit)[^.]{0,20}shield')));
      perform pg_temp.bump('ac_effects');
    end if;

    v_senses := pg_temp.senses_of(v_text, v_trait ->> 'name');
    if jsonb_array_length(v_senses) > 0 then
      v_effects := v_effects || v_senses;
      perform pg_temp.bump('senses_converted');
      for v_sense in select * from jsonb_array_elements(v_senses) loop
        insert into conv_senses values (p_row ->> 'name', p_row ->> 'ruleset', v_trait ->> 'name', v_sense ->> 'sense', (v_sense ->> 'feet')::integer);
      end loop;
    end if;

    if v_effects = '[]'::jsonb then
      perform pg_temp.bump('no_mechanics');
      if coalesce(v_trait ->> 'name', '') ~* 'darkvision' or v_text ~* 'darkvision' then
        perform pg_temp.bump('darkvision_named_without_range');
      end if;
    end if;

    v_record := p_record_prefix || '_' || coalesce(nullif(pg_temp.slug(v_trait ->> 'name'), ''), 'trait');
    v_n := 1;
    while v_record = any (v_used) loop
      v_n := v_n + 1;
      v_record := p_record_prefix || '_' || coalesce(nullif(pg_temp.slug(v_trait ->> 'name'), ''), 'trait') || '_' || v_n;
    end loop;
    v_used := v_used || v_record;

    insert into public.class_features
      (user_id, campaign_id, name, description, source, kind, ruleset, source_document_key, source_record_key,
       source_revision, source_license, ai_provenance, mechanics)
    values (
      case when p_library then null else (p_row ->> 'user_id')::uuid end,
      case when p_library then null else (p_row ->> 'campaign_id')::uuid end,
      coalesce(nullif(v_trait ->> 'name', ''), 'Trait'),
      v_trait ->> 'description',
      p_row ->> 'source',
      'species_trait',
      p_row ->> 'ruleset',
      case when p_library then p_row ->> 'source_document_key' end,
      case when p_library then v_record end,
      case when p_library then p_row ->> 'source_revision' end,
      case when p_library then p_row ->> 'source_license' end,
      nullif(p_row -> 'ai_provenance', 'null'::jsonb),
      case when v_effects = '[]'::jsonb then '{}'::jsonb else jsonb_build_object('passive', v_effects) end)
    returning id into v_id;
    perform pg_temp.bump('rows_written');
    v_ids := v_ids || to_jsonb(v_id::text);
  end loop;

  -- A natural armour base no trait states gets a trait of its own.
  if p_ac is not null and v_carrier is null then
    v_record := p_record_prefix || '_natural_armor';
    insert into public.class_features
      (user_id, campaign_id, name, description, source, kind, ruleset, source_document_key, source_record_key,
       source_revision, source_license, ai_provenance, mechanics)
    values (
      case when p_library then null else (p_row ->> 'user_id')::uuid end,
      case when p_library then null else (p_row ->> 'campaign_id')::uuid end,
      'Natural Armor',
      pg_temp.rich(format('When you are not wearing armor, your base Armor Class is %s.', p_ac)),
      p_row ->> 'source', 'species_trait', p_row ->> 'ruleset',
      case when p_library then p_row ->> 'source_document_key' end,
      case when p_library then v_record end,
      case when p_library then p_row ->> 'source_revision' end,
      case when p_library then p_row ->> 'source_license' end,
      nullif(p_row -> 'ai_provenance', 'null'::jsonb),
      jsonb_build_object('passive', jsonb_build_array(jsonb_build_object(
        'kind', 'ac_base', 'label', 'Natural Armor', 'base', p_ac, 'add', '[]'::jsonb, 'allows_shield', true))))
    returning id into v_id;
    perform pg_temp.bump('rows_written');
    perform pg_temp.bump('ac_effects');
    perform pg_temp.bump('ac_on_new_row');
    perform pg_temp.bump('ac_without_ability');
    v_ids := v_ids || to_jsonb(v_id::text);
  end if;

  return case when jsonb_array_length(v_ids) = 0 then '{}'::jsonb else jsonb_build_object('1', v_ids) end;
end;
$$;

-- A species row -> { features, subraces }: its own traits, then each subrace's, `traits` replaced by `features`.
create function pg_temp.convert_species(p_row jsonb, p_library boolean) returns jsonb
language plpgsql as $$
declare
  v_prefix text;
  v_features jsonb;
  v_subraces jsonb;
  v_sub jsonb;
  v_ac integer := nullif(p_row ->> 'natural_armor_ac', '')::integer;
  v_i integer;
  v_slug text;
  v_slugs text[] := '{}';
  v_n integer;
begin
  v_prefix := case when p_library then p_row ->> 'source_record_key' else 'species_' || (p_row ->> 'id') end;
  v_features := pg_temp.convert_traits(p_row -> 'traits', p_row, p_library, v_prefix, v_ac);
  v_subraces := p_row -> 'subraces';
  if jsonb_typeof(v_subraces) = 'array' then
    for v_i in 0 .. jsonb_array_length(v_subraces) - 1 loop
      v_sub := v_subraces -> v_i;
      -- A subrace's traits hang under its own slug (a second one of the same name takes a number).
      v_slug := coalesce(nullif(pg_temp.slug(v_sub ->> 'name'), ''), 'subrace');
      v_n := 1;
      while v_slug = any (v_slugs) loop
        v_n := v_n + 1;
        v_slug := coalesce(nullif(pg_temp.slug(v_sub ->> 'name'), ''), 'subrace') || '_' || v_n;
      end loop;
      v_slugs := v_slugs || v_slug;
      v_subraces := jsonb_set(v_subraces, array[v_i::text],
        (v_sub - 'traits') || jsonb_build_object('features', pg_temp.convert_traits(
          v_sub -> 'traits', p_row, p_library, v_prefix || '_' || v_slug, null)));
    end loop;
  end if;
  return jsonb_build_object('features', v_features, 'subraces', v_subraces);
end;
$$;

do $$
declare
  v_row record;
  v_out jsonb;
  v_read integer;
  v_written integer;
  v_new integer;
  v_notice text;
begin
  for v_row in select to_jsonb(s) as j from public.library_species s order by s.id loop
    v_out := pg_temp.convert_species(v_row.j, true);
    update public.library_species
       set features = v_out -> 'features',
           subraces = case when jsonb_typeof(v_out -> 'subraces') = 'array' then v_out -> 'subraces' else subraces end
     where id = v_row.j ->> 'id';
  end loop;

  for v_row in select to_jsonb(s) as j from public.species s order by s.created_at, s.id loop
    v_out := pg_temp.convert_species(v_row.j, false);
    update public.species
       set features = v_out -> 'features',
           subraces = case when jsonb_typeof(v_out -> 'subraces') = 'array' then v_out -> 'subraces' else subraces end
     where id = (v_row.j ->> 'id')::uuid;
  end loop;

  -- Nothing is lost: a row per trait read, plus the rows made for a natural armour no trait stated.
  select n into v_read from conv_stats where k = 'traits_read';
  select n into v_written from conv_stats where k = 'rows_written';
  select n into v_new from conv_stats where k = 'ac_on_new_row';
  if v_written <> v_read + v_new then
    raise exception 'species traits: % read, % new natural armour rows, % written', v_read, v_new, v_written;
  end if;
  if exists (
    select 1 from (
      select features from public.library_species
      union all select features from public.species
    ) sp
    cross join lateral jsonb_each(sp.features) as lvl(level, ids)
    cross join lateral jsonb_array_elements_text(lvl.ids) as m(feature_id)
    where not exists (select 1 from public.class_features cf where cf.id::text = m.feature_id and cf.kind = 'species_trait')
  ) then
    raise exception 'a species lists a feature that is not a species_trait row';
  end if;

  select string_agg(k || ' ' || n, ', ' order by k) into v_notice from conv_stats;
  raise notice 'species traits: %', v_notice;
  for v_row in select * from conv_senses order by species, ruleset nulls first, trait, sense loop
    raise notice 'sense converted: % (%) | % | % | % ft', v_row.species, coalesce(v_row.ruleset, 'any'), v_row.trait, v_row.sense, v_row.feet;
  end loop;
end;
$$;

drop table conv_stats;
drop table conv_senses;
-- The conversion's helpers go with it: pg_temp lives for the session, and the CLI applies every migration on one
-- connection, so a later migration defining its own pg_temp.slug or pg_temp.bump would otherwise collide.
drop function pg_temp.convert_species(jsonb, boolean);
drop function pg_temp.convert_traits(jsonb, jsonb, boolean, text, integer);
drop function pg_temp.bump(text);
drop function pg_temp.senses_of(text, text);
drop function pg_temp.plain_text(text);
drop function pg_temp.rich(text);
drop function pg_temp.slug(text);

-- What the rows replace.
alter table public.library_species drop column traits;
alter table public.species drop column traits;
alter table public.library_species drop column natural_armor_ac;
alter table public.species drop column natural_armor_ac;

-- A species deleted takes its own trait rows with it: nothing reads them once the map that listed them is gone.
create or replace function public.cleanup_species_references()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update party_members
  set species_id = null
  where species_id = old.id::text;

  update party_members
  set disguise_species_id = null
  where disguise_species_id = old.id::text;

  update campaigns
  set disabled_species_ids = array_remove(disabled_species_ids, old.id::text)
  where old.id::text = any(disabled_species_ids);

  -- The species' own trait rows, and its subraces', only the ones it owns.
  delete from class_features f
   where f.kind = 'species_trait'
     and f.user_id = old.user_id
     and f.id::text in (
       select m.feature_id
         from (select old.features as map
               union all
               select s.entry -> 'features'
                 from jsonb_array_elements(case when jsonb_typeof(old.subraces) = 'array' then old.subraces else '[]'::jsonb end) as s(entry)) maps
        cross join lateral jsonb_each(case when jsonb_typeof(maps.map) = 'object' then maps.map else '{}'::jsonb end) as lvl(level, ids)
        cross join lateral jsonb_array_elements_text(case when jsonb_typeof(lvl.ids) = 'array' then lvl.ids else '[]'::jsonb end) as m(feature_id));

  return old;
end;
$function$;

-- The nested rows a species holds, for the DM's review of a character's content and its lock: its trait rows (and its
-- subraces') join a class's features as `feat` rows, each at the level its map lists it.
create or replace function private.content_nested_refs(p_kind text, p_id uuid)
 returns table(kind text, id uuid, lvl text)
 language plpgsql
 stable
 set search_path to ''
as $function$
declare
  v_table text := case p_kind
    when 'species' then 'species' when 'class' then 'custom_classes'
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
  if p_kind in ('class', 'subclass', 'species') and jsonb_typeof(v_row -> 'features') = 'object' then
    return query
      select 'feat'::text, private.try_uuid(f.ref), m.lvl
        from jsonb_each(v_row -> 'features') as m(lvl, ids),
             jsonb_array_elements_text(
               case when jsonb_typeof(m.ids) = 'array' then m.ids else '[]'::jsonb end) as f(ref)
       where private.try_uuid(f.ref) is not null;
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

-- A species adopted into a table (a player's character content the DM takes in) brings its trait rows too.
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
