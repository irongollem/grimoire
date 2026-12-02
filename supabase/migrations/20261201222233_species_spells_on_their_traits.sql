-- #911 wave 10: the spells a species gives are on its traits, and whoever holds the trait has them.
--
--   Where does this fact live today? Twice. `species.granted_spells` and `library_species.granted_spells` hold a list of
--   spells per species, level and subrace, which the client copied onto the character at creation and when the species
--   changed; and a feature row's `mechanics.grants.spells` says the same for any other feature, read only when a level
--   is taken. A spell on a species trait was never given to anyone.
--   Why no new table: `mechanics.grants.spells` on the trait row holds it, and the species' per-level `features` map (and
--   each subrace's) already says from which level. character_spells gains `granted_by_feature`, beside
--   `granted_by_subclass`, so a spell the server gave is told from one the player added, and goes with its feature.
--   What it replaces: both `granted_spells` columns, dropped here with their readers (adopt_content,
--   content_nested_refs, and in the client applySpeciesSpellGrants, removeSpeciesSpellGrants and the species editor's list).

alter table public.character_spells
  add column granted_by_feature uuid references public.class_features(id) on delete cascade;
comment on column public.character_spells.granted_by_feature is
  'The feature (a species trait, a background''s feature, one the DM gave) whose grants.spells put this spell here. Written only by private.sync_feature_spells; null for a spell somebody added.';
create index character_spells_granted_by_feature_idx on public.character_spells (granted_by_feature) where granted_by_feature is not null;

-- ── The old lists become traits ───────────────────────────────────────────────

-- A whole number out of a list the editor wrote; anything else is none.
create function pg_temp.whole(p jsonb, p_max integer) returns integer language sql as $$
  select case when p #>> '{}' ~ '^[0-9]{1,6}([.][0-9]+)?$' then least(p_max, trunc((p #>> '{}')::numeric)::integer) end
$$;
-- The spell an entry names: its `spell_id`, or, in the oldest lists, the entry itself.
create function pg_temp.spell_of(p jsonb) returns text language sql as $$
  select nullif(case when jsonb_typeof(p) = 'string' then p #>> '{}' else p ->> 'spell_id' end, '')
$$;

do $$
declare
  v_species record;
  v_group record;
  v_id uuid;
  v_map jsonb;
  v_sub integer;
  v_left integer;
begin
  for v_species in
    select sp.id::text as id, sp.user_id, sp.campaign_id, sp.ruleset, sp.source, sp.granted_spells, false as library
      from public.species sp where jsonb_typeof(sp.granted_spells) = 'array' and sp.granted_spells <> '[]'::jsonb
    union all
    select ls.id, null, null, ls.ruleset, null, ls.granted_spells, true
      from public.library_species ls where jsonb_typeof(ls.granted_spells) = 'array' and ls.granted_spells <> '[]'::jsonb
  loop
    for v_group in
      select coalesce(nullif(btrim(g.entry ->> 'source_label'), ''), 'Innate spells') as label,
             greatest(1, coalesce(pg_temp.whole(g.entry -> 'min_level', 20), 1)) as lvl,
             nullif(btrim(g.entry ->> 'subrace'), '') as subrace,
             jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'spell_id', pg_temp.spell_of(g.entry),
               'casting_ability', g.entry ->> 'casting_ability',
               'free_cast', case when pg_temp.whole(g.entry -> 'uses_per_day', 99) >= 1
                                 then jsonb_build_object('uses', pg_temp.whole(g.entry -> 'uses_per_day', 99),
                                                         'resets_on', coalesce(g.entry ->> 'resets_on', 'long_rest')) end))
               order by g.n) filter (where pg_temp.spell_of(g.entry) is not null) as spells,
             bool_or(pg_temp.spell_of(g.entry) is null) as free_pick
        from jsonb_array_elements(v_species.granted_spells) with ordinality as g(entry, n)
       group by 1, 2, 3
    loop
      -- A subrace the species no longer has gave its spells to nobody, and makes no trait.
      continue when v_group.subrace is not null and not exists (
        select 1 from jsonb_array_elements(coalesce(
            (select case when jsonb_typeof(x.subraces) = 'array' then x.subraces end from public.species x where not v_species.library and x.id::text = v_species.id),
            (select case when jsonb_typeof(x.subraces) = 'array' then x.subraces end from public.library_species x where v_species.library and x.id = v_species.id),
            '[]'::jsonb)) as s(entry) where s.entry ->> 'name' = v_group.subrace);
      insert into public.class_features (user_id, campaign_id, name, description, kind, ruleset, source, mechanics)
      values (v_species.user_id, v_species.campaign_id, v_group.label,
              case when v_group.free_pick then 'You also learn a spell of your choice: add it on your spell list under Innate.' end,
              'species_trait', v_species.ruleset, v_species.source,
              case when v_group.spells is null then '{}'::jsonb else jsonb_build_object('grants', jsonb_build_object('spells', v_group.spells)) end)
      returning id into v_id;
      if v_group.subrace is null then
        if v_species.library then
          update public.library_species set features = jsonb_set(features, array[v_group.lvl::text],
            (case when jsonb_typeof(features -> v_group.lvl::text) = 'array' then features -> v_group.lvl::text else '[]'::jsonb end) || to_jsonb(v_id::text)) where id = v_species.id;
        else
          update public.species set features = jsonb_set(features, array[v_group.lvl::text],
            (case when jsonb_typeof(features -> v_group.lvl::text) = 'array' then features -> v_group.lvl::text else '[]'::jsonb end) || to_jsonb(v_id::text)) where id = v_species.id::uuid;
        end if;
      else
        -- On the subrace of that name.
        for v_sub in
          select (s.n - 1)::integer
            from jsonb_array_elements(coalesce(
                   (select case when jsonb_typeof(x.subraces) = 'array' then x.subraces end from public.species x where not v_species.library and x.id::text = v_species.id),
                   (select case when jsonb_typeof(x.subraces) = 'array' then x.subraces end from public.library_species x where v_species.library and x.id = v_species.id),
                   '[]'::jsonb)) with ordinality as s(entry, n)
           where s.entry ->> 'name' = v_group.subrace
        loop
          if v_species.library then
            select subraces -> v_sub -> 'features' into v_map from public.library_species where id = v_species.id;
          else
            select subraces -> v_sub -> 'features' into v_map from public.species where id = v_species.id::uuid;
          end if;
          v_map := case when jsonb_typeof(v_map) = 'object' then v_map else '{}'::jsonb end;
          v_map := jsonb_set(v_map, array[v_group.lvl::text],
            (case when jsonb_typeof(v_map -> v_group.lvl::text) = 'array' then v_map -> v_group.lvl::text else '[]'::jsonb end) || to_jsonb(v_id::text));
          if v_species.library then
            update public.library_species set subraces = jsonb_set(subraces, array[v_sub::text, 'features'], v_map) where id = v_species.id;
          else
            update public.species set subraces = jsonb_set(subraces, array[v_sub::text, 'features'], v_map) where id = v_species.id::uuid;
          end if;
        end loop;
      end if;
    end loop;
  end loop;
end $$;

-- ── The readers ───────────────────────────────────────────────────────────────

create or replace function private.adopt_content(p_kind text, p_ref uuid, p_campaign_id uuid, p_owner uuid) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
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
  -- The spells a feature gives are references to spell rows: adopted the same way, and one that cannot come is left out.
  if p_kind = 'feat' and jsonb_typeof(v_row #> '{mechanics,grants,spells}') = 'array' then
    v_grants := '[]'::jsonb;
    for v_grant in select * from jsonb_array_elements(v_row #> '{mechanics,grants,spells}') loop
      if private.try_uuid(v_grant ->> 'spell_id') is not null then
        v_spell := private.adopt_content('spell', private.try_uuid(v_grant ->> 'spell_id'), p_campaign_id, p_owner);
        if v_spell is null then
          continue;
        end if;
        v_grant := v_grant || jsonb_build_object('spell_id', v_spell::text);
      end if;
      v_grants := v_grants || jsonb_build_array(v_grant);
    end loop;
    v_row := jsonb_set(v_row, '{mechanics,grants,spells}', v_grants);
  end if;

  execute format('insert into public.%I select (jsonb_populate_record(null::public.%I, $1)).*', v_table, v_table)
    using v_row;
  return v_new_id;
end;
$_$;

create or replace function private.content_nested_refs(p_kind text, p_id uuid) RETURNS TABLE(kind text, id uuid, lvl text)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $_$
declare
  v_table text := case p_kind
    when 'species' then 'species' when 'background' then 'backgrounds' when 'class' then 'custom_classes'
    when 'subclass' then 'custom_subclasses' when 'feat' then 'class_features' end;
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
  -- The spells its features give, whichever map lists them: a reader of the species sees the spells its traits bring.
  return query
    select 'spell'::text, private.try_uuid(g.entry ->> 'spell_id'), held.lvl
      from (
        select m.lvl, f.ref
          from jsonb_each(case when jsonb_typeof(v_row -> 'features') = 'object' then v_row -> 'features' else '{}'::jsonb end) as m(lvl, ids),
               jsonb_array_elements_text(case when jsonb_typeof(m.ids) = 'array' then m.ids else '[]'::jsonb end) as f(ref)
        union all
        select m.lvl, f.ref
          from jsonb_array_elements(case when p_kind = 'species' and jsonb_typeof(v_row -> 'subraces') = 'array' then v_row -> 'subraces' else '[]'::jsonb end) as sub(entry),
               jsonb_each(case when jsonb_typeof(sub.entry -> 'features') = 'object' then sub.entry -> 'features' else '{}'::jsonb end) as m(lvl, ids),
               jsonb_array_elements_text(case when jsonb_typeof(m.ids) = 'array' then m.ids else '[]'::jsonb end) as f(ref)
        union all
        select null, p_id::text where p_kind = 'feat'
      ) held
      join public.class_features feature on feature.id = private.try_uuid(held.ref)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(feature.mechanics #> '{grants,spells}') = 'array'
                                                   then feature.mechanics #> '{grants,spells}' else '[]'::jsonb end) as g(entry)
     where private.try_uuid(g.entry ->> 'spell_id') is not null;
end;
$_$;

create or replace function private.guard_character_spell_server_columns() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.granted_by_subclass or new.granted_by_feature is not null or new.pick_was_prepared is not null or new.pick_was_always_prepared is not null then
      raise exception 'Granted spells are written by the server' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.granted_by_subclass is distinct from old.granted_by_subclass
     or new.granted_by_feature is distinct from old.granted_by_feature
     or (old.granted_by_feature is not null and (
           new.spell_id is distinct from old.spell_id
           or new.source_type is distinct from old.source_type
           or new.source_label is distinct from old.source_label
           or new.party_member_id is distinct from old.party_member_id))
     or new.pick_was_prepared is distinct from old.pick_was_prepared
     or new.pick_was_always_prepared is distinct from old.pick_was_always_prepared
     or (old.granted_by_subclass and (
           new.always_prepared is distinct from old.always_prepared
           or new.spell_id is distinct from old.spell_id
           or new.source_type is distinct from old.source_type
           or new.source_class_id is distinct from old.source_class_id
           or new.source_label is distinct from old.source_label
           or new.party_member_id is distinct from old.party_member_id)) then
    raise exception 'Granted spells are written by the server' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- The guard fires on the new column too.
drop trigger character_spells_guard_server_columns on public.character_spells;
create trigger character_spells_guard_server_columns
  before insert or update of granted_by_subclass, granted_by_feature, pick_was_prepared, pick_was_always_prepared, always_prepared, spell_id,
    source_type, source_class_id, source_label, party_member_id
  on public.character_spells for each row execute procedure private.guard_character_spell_server_columns();

alter table public.species drop column granted_spells;
alter table public.library_species drop column granted_spells;

create or replace function private.party_member_content_refs(p_party_member_id uuid) RETURNS TABLE(kind text, ref text)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select 'species', pm.species_id
    from public.party_members pm
   where pm.id = p_party_member_id and pm.species_id is not null
  union
  select 'background', pm.background_id::text
    from public.party_members pm
   where pm.id = p_party_member_id and pm.background_id is not null
  union
  select 'class',
         case when cc.class_definition_kind = 'system'
              then 'system:' || cc.class_name
              else cc.class_definition_id::text end
    from public.character_classes cc
   where cc.party_member_id = p_party_member_id
  union
  select 'subclass', cc.subclass_definition_id::text
    from public.character_classes cc
   where cc.party_member_id = p_party_member_id and cc.subclass_definition_id is not null
  union
  select 'spell', cs.spell_id
    from public.character_spells cs
   where cs.party_member_id = p_party_member_id and cs.granted_by_feature is null  -- a given spell is reviewed with the trait that gives it
  union
  -- Every feat the character holds is in `feats` (level-up, creation and the origin feat all append to it, #976), and
  -- every feature given to this one character is in `granted_features` (#911 wave 5a).
  select 'feat', pick.id
    from public.party_members pm
    cross join lateral (values (pm.class_choices -> 'feats'), (pm.class_choices -> 'granted_features')) as list(ids)
    cross join lateral jsonb_array_elements_text(
           case when jsonb_typeof(list.ids) = 'array' then list.ids else '[]'::jsonb end) as pick(id)
   -- A JSON null in the list is not a choice. Left in, it came out as a NULL
   -- ref, which made every comparison in the review's final delete NULL and so
   -- kept approvals for choices the character no longer had.
   where pm.id = p_party_member_id and pick.id is not null;
$$;

-- ── Whoever holds the feature has its spells ──────────────────────────────────

-- What the features a character holds outside its classes give it (a species' or background's, and what its DM gave it).
-- A class feature's spells and a feat's are chosen, and written when the level is taken. A spell that exists nowhere is
-- left out, and so is somebody else's: a trait gives library spells, its own author's, the character's and its table's. A library spell
-- of the other edition is given as the character's own edition has it, when exactly one spell is that one (as a conversion picks it). One
-- row per spell and kind of source: two features giving the same spell give it once.
create function private.owed_feature_spells(p_member_id uuid)
returns table(feature_id uuid, label text, spell_id text, source_type text, casting_ability text, uses integer, resets_on text)
language sql stable set search_path to '' as $$
  select distinct on (given.spell_id, f.kind = 'species_trait')
         f.id, coalesce(nullif(btrim(f.name), ''), 'Feature'), given.spell_id,
         case when f.kind = 'species_trait' then 'racial' else 'other' end,
         case when g.entry ->> 'casting_ability' in ('int', 'wis', 'cha') then g.entry ->> 'casting_ability' end,
         case when g.entry #>> '{free_cast,uses}' ~ '^[0-9]{1,2}$' then (g.entry #>> '{free_cast,uses}')::integer end,
         case when g.entry #>> '{free_cast,resets_on}' in ('long_rest', 'short_rest') then g.entry #>> '{free_cast,resets_on}' end
    from private.character_features(p_member_id) held
    join public.party_members pm on pm.id = p_member_id
    join public.class_features f on f.id = held.feature_id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(f.mechanics #> '{grants,spells}') = 'array'
                                                 then f.mechanics #> '{grants,spells}' else '[]'::jsonb end) as g(entry)
    cross join lateral (select coalesce(
        (select min(t.id) from public.library_spells s join public.library_spells t
                on t.ruleset = pm.ruleset and t.conceptual_key = s.conceptual_key and t.level = s.level
          where s.id = g.entry ->> 'spell_id' and s.ruleset is distinct from pm.ruleset having count(*) = 1),
        g.entry ->> 'spell_id') as spell_id) given
   where held.class_name is null and f.kind <> 'feat'
     and (exists (select 1 from public.library_spells s where s.id = given.spell_id)
       or exists (select 1 from public.spells s
                   where s.id::text = given.spell_id
                     and (s.user_id = f.user_id or s.user_id in (pm.user_id, pm.owner_user_id) or s.campaign_id = pm.campaign_id)))
   order by given.spell_id, f.kind = 'species_trait', f.id;
$$;
revoke all on function private.owed_feature_spells(uuid) from public;

-- Added when held, gone when not. A spell somebody added themselves is never touched.
create function private.sync_feature_spells(p_member_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  delete from public.character_spells cs
   where cs.party_member_id = p_member_id and cs.granted_by_feature is not null
     and not exists (select 1 from private.owed_feature_spells(p_member_id) o
                      where o.feature_id = cs.granted_by_feature and o.spell_id = cs.spell_id and o.source_type = cs.source_type);
  update public.character_spells cs
     set source_label = o.label, casting_ability = o.casting_ability, uses_per_day = o.uses, resets_on = o.resets_on,
         uses_remaining = case when o.uses is null then null
                               when cs.uses_per_day is not distinct from o.uses then cs.uses_remaining else o.uses end
    from private.owed_feature_spells(p_member_id) o
   where cs.party_member_id = p_member_id and cs.granted_by_feature = o.feature_id and cs.spell_id = o.spell_id
     and (cs.source_label, cs.casting_ability, cs.uses_per_day, cs.resets_on)
         is distinct from (o.label, o.casting_ability, o.uses, o.resets_on);
  insert into public.character_spells
    (party_member_id, spell_id, source_type, source_label, casting_ability, uses_per_day, uses_remaining, resets_on, granted_by_feature)
  select p_member_id, o.spell_id, o.source_type, o.label, o.casting_ability, o.uses, o.uses, o.resets_on, o.feature_id
    from private.owed_feature_spells(p_member_id) o
   where not exists (select 1 from public.character_spells cs
                      where cs.party_member_id = p_member_id and cs.spell_id = o.spell_id
                        and cs.source_type = o.source_type and cs.source_class_id is null);
end;
$$;
revoke all on function private.sync_feature_spells(uuid) from public;

-- One character's grants failing must not refuse the change that called for them (a level, an edit of the species).
create function private.try_sync_feature_spells(p_member_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  -- A campaign being copied inserts its rows in no order a character could be read in; the copy syncs its characters at its end.
  if current_setting('grimoire.copying_campaign', true) = 'on' then
    return;
  end if;
  perform private.sync_feature_spells(p_member_id);
exception when others then
  raise warning 'sync_feature_spells: character % not synced (%)', p_member_id, sqlerrm;
end;
$$;
revoke all on function private.try_sync_feature_spells(uuid) from public;

create function private.member_syncs_feature_spells() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform private.try_sync_feature_spells(new.id);
  return null;
end;
$$;
revoke all on function private.member_syncs_feature_spells() from public;
create trigger party_members_sync_feature_spells
  after insert or update of species_id, subrace, background_id, class_choices on public.party_members
  for each row execute procedure private.member_syncs_feature_spells();

create function private.class_row_syncs_feature_spells() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform private.try_sync_feature_spells(case when tg_op = 'DELETE' then old.party_member_id else new.party_member_id end);
  return null;
end;
$$;
revoke all on function private.class_row_syncs_feature_spells() from public;
create trigger character_classes_sync_feature_spells
  after insert or delete or update of levels on public.character_classes
  for each row execute procedure private.class_row_syncs_feature_spells();

-- An author's edit reaches the characters that have the species or background, or one whose trait changed.
create function private.origin_resyncs_feature_spells() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v_member uuid;
begin
  for v_member in
    select pm.id from public.party_members pm
     where case when tg_table_name in ('species', 'library_species') then pm.species_id = new.id::text
                else pm.background_id = new.id::text end
  loop
    perform private.try_sync_feature_spells(v_member);
  end loop;
  return null;
end;
$$;
revoke all on function private.origin_resyncs_feature_spells() from public;
create trigger species_resync_feature_spells after update of features, subraces on public.species
  for each row when (old.features is distinct from new.features or old.subraces is distinct from new.subraces)
  execute procedure private.origin_resyncs_feature_spells();
create trigger library_species_resync_feature_spells after update of features, subraces on public.library_species
  for each row when (old.features is distinct from new.features or old.subraces is distinct from new.subraces)
  execute procedure private.origin_resyncs_feature_spells();
create trigger backgrounds_resync_feature_spells after update of features on public.backgrounds
  for each row when (old.features is distinct from new.features)
  execute procedure private.origin_resyncs_feature_spells();
create trigger library_backgrounds_resync_feature_spells after update of features on public.library_backgrounds
  for each row when (old.features is distinct from new.features)
  execute procedure private.origin_resyncs_feature_spells();

create function private.trait_resyncs_feature_spells() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v_member uuid;
begin
  for v_member in
    select pm.id from public.party_members pm
     where exists (select 1 from private.character_features(pm.id) held where held.feature_id = new.id and held.class_name is null)
       and (pm.campaign_id = new.campaign_id or new.campaign_id is null)
  loop
    perform private.try_sync_feature_spells(v_member);
  end loop;
  return null;
end;
$$;
revoke all on function private.trait_resyncs_feature_spells() from public;
-- Only when what it grants changed, and never for a class's own feature or a feat, which nobody is synced to.
create trigger class_features_resync_feature_spells after update of mechanics, name on public.class_features
  for each row when (new.kind <> 'feat'
    and (old.mechanics #> '{grants,spells}' is distinct from new.mechanics #> '{grants,spells}'
         or (old.name is distinct from new.name and new.mechanics #> '{grants,spells}' is not null)))
  execute procedure private.trait_resyncs_feature_spells();

-- ── Copying a character or the demo ───────────────────────────────────────────

create or replace function private.copy_party_member(p_source_id uuid, p_overrides jsonb) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_new_id uuid := gen_random_uuid();
  v_class record;
  v_new_class_id uuid;
  v_class_map jsonb := '{}'::jsonb;
  v_prev_limits text := current_setting('grimoire.spell_limits', true);
begin
  insert into public.party_members
  select (jsonb_populate_record(null::public.party_members,
            to_jsonb(pm)
            || jsonb_build_object('id', v_new_id, 'created_at', now(), 'updated_at', now())
            || p_overrides)).*
    from public.party_members pm
   where pm.id = p_source_id;
  if not found then
    raise exception 'Character not found';
  end if;

  for v_class in
    select * from public.character_classes
     where party_member_id = p_source_id
     order by sort_order
  loop
    insert into public.character_classes
      (party_member_id, class_name, subclass_name, levels, is_primary, hit_dice_used, sort_order,
       class_definition_id, class_definition_kind, subclass_definition_id, subclass_variant)
    values
      (v_new_id, v_class.class_name, v_class.subclass_name, v_class.levels,
       v_class.is_primary, v_class.hit_dice_used, v_class.sort_order,
       v_class.class_definition_id, v_class.class_definition_kind, v_class.subclass_definition_id,
       v_class.subclass_variant)
    returning id into v_new_class_id;
    v_class_map := v_class_map
      || jsonb_build_object(v_class.id::text, v_new_class_id::text);
  end loop;

  -- A copy is not a new choice, so the count limit stands down: a character
  -- over its limit (a conversion can leave one there) must still be copyable.
  perform set_config('grimoire.spell_limits', 'suspended', true);
  -- Inserting the character and its class rows ran the subclass and feature
  -- syncs, which wrote the grants afresh. The source's own rows say more (a grant that took over a pick
  -- remembers the pick), so they replace the fresh ones rather than doubling them.
  delete from public.character_spells
   where party_member_id = v_new_id and (granted_by_subclass or granted_by_feature is not null);
  insert into public.character_spells
    (party_member_id, spell_id, is_known, is_prepared, source_class_id,
     source_type, uses_per_day, uses_remaining, resets_on, source_label,
     always_prepared, casting_ability, granted_by_subclass, granted_by_feature,
     pick_was_prepared, pick_was_always_prepared)
  select v_new_id, cs.spell_id, cs.is_known, cs.is_prepared,
         (v_class_map ->> cs.source_class_id::text)::uuid,
         cs.source_type, cs.uses_per_day, cs.uses_remaining, cs.resets_on,
         cs.source_label, cs.always_prepared, cs.casting_ability, cs.granted_by_subclass, cs.granted_by_feature,
         cs.pick_was_prepared, cs.pick_was_always_prepared
    from public.character_spells cs
   where cs.party_member_id = p_source_id;
  perform set_config('grimoire.spell_limits', coalesce(v_prev_limits, ''), true);

  insert into public.level_grants (party_member_id, source, granted_by, taken_back_at, level, record, created_at)
  select v_new_id, g.source, g.granted_by, g.taken_back_at, g.level, g.record, g.created_at
    from public.level_grants g where g.party_member_id = p_source_id;

  -- The private opening of the backstory goes with the character (#1290).
  insert into public.party_member_backstories (party_member_id, opening)
  select v_new_id, b.opening
    from public.party_member_backstories b
   where b.party_member_id = p_source_id;

  return v_new_id;
end;
$$;

create or replace function private.copy_demo_template(p_template uuid, p_owner uuid, p_version text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'private'
    AS $_$
declare
  c_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  v_template_owner uuid;
  v_new_campaign   uuid := gen_random_uuid();
  v_campaign       jsonb;
  v_location       jsonb;
  v_bad            text;
  v_count          bigint;
  v_cols           text;
  v_ins            text;
  v_sel            text;
  v_progress       boolean;
  r                record;
  m                record;
begin
  select user_id into v_template_owner from public.campaigns where id = p_template;
  if v_template_owner is null then
    raise exception 'The demo template does not exist';
  end if;

  perform set_config('grimoire.bypass_quota', 'on', true);
  perform set_config('grimoire.copying_campaign', 'on', true);

  drop table if exists pg_temp.demo_rows;
  drop table if exists pg_temp.demo_map;
  create temp table demo_rows (
    seq      bigserial primary key,
    tbl      text not null,
    old_id   uuid,
    new_id   uuid,
    data     jsonb not null,
    deferred jsonb not null default '{}',
    done     boolean not null default false,
    err      text
  ) on commit drop;
  create temp table demo_map (old_id uuid primary key, new_id uuid not null) on commit drop;

  -- 1. Collect. Tier 1 by campaign, then tier 2 through its parent.
  for r in
    select d.table_name,
           exists (select 1 from pg_attribute a
                    where a.attrelid = format('public.%I', d.table_name)::regclass
                      and a.attname = 'id' and a.atttypid = 'uuid'::regtype
                      and not a.attisdropped) as has_id
      from private.demo_campaign_tables d
     where d.tier = 1 and d.copy
     order by d.table_name
  loop
    execute format(
      'insert into pg_temp.demo_rows (tbl, old_id, data) select %L, %s, to_jsonb(x) from public.%I x where x.campaign_id = $1',
      r.table_name, case when r.has_id then 'x.id' else 'null::uuid' end, r.table_name
    ) using p_template;
  end loop;

  insert into pg_temp.demo_map (old_id, new_id)
  select old_id, gen_random_uuid() from pg_temp.demo_rows where old_id is not null;

  for r in
    select d.table_name, d.parent_column,
           exists (select 1 from pg_attribute a
                    where a.attrelid = format('public.%I', d.table_name)::regclass
                      and a.attname = 'id' and a.atttypid = 'uuid'::regtype
                      and not a.attisdropped) as has_id
      from private.demo_campaign_tables d
     where d.tier = 2 and d.copy and not private.is_demo_embedding_table(d.table_name)
     order by d.table_name
  loop
    execute format(
      'insert into pg_temp.demo_rows (tbl, old_id, data) select %L, %s, to_jsonb(x) from public.%I x where x.%I in (select old_id from pg_temp.demo_map)',
      r.table_name, case when r.has_id then 'x.id' else 'null::uuid' end, r.table_name, r.parent_column
    );
  end loop;

  -- A spell a feature gives is not copied: the copied characters' own features give it again at the end.
  delete from pg_temp.demo_rows where tbl = 'character_spells' and data ->> 'granted_by_feature' is not null;

  insert into pg_temp.demo_map (old_id, new_id)
  select old_id, gen_random_uuid() from pg_temp.demo_rows where old_id is not null
  on conflict (old_id) do nothing;

  insert into pg_temp.demo_map (old_id, new_id) values (p_template, v_new_campaign), (v_template_owner, p_owner)
  on conflict (old_id) do nothing;

  select to_jsonb(c) into v_campaign from public.campaigns c where c.id = p_template;

  -- 2. Validate. The template becomes readable by every user who loads it, so
  --    it must not carry anyone else's identity or point into the author's
  --    other content. Both checks fail loudly, and publish_demo_version() runs
  --    this copy as a dry run, so a bad template is refused at publish time
  --    rather than discovered by the next new user.
  select count(*) into v_count
    from (select data from pg_temp.demo_rows union all select v_campaign) d
   cross join lateral regexp_matches(d.data::text, c_uuid, 'g') x
    join auth.users u on u.id = x[1]::uuid
   where not exists (select 1 from pg_temp.demo_map mm where mm.old_id = u.id);
  if v_count > 0 then
    raise exception 'The demo template references another account; remove its players and invites first';
  end if;

  -- A reference into a table the demo copies must be to a row the demo copies.
  select string_agg(distinct d.tbl || '.' || a.attname, ', ') into v_bad
    from pg_temp.demo_rows d
    join pg_class cl on cl.relname = d.tbl and cl.relnamespace = 'public'::regnamespace
    join pg_constraint con on con.conrelid = cl.oid and con.contype = 'f'
    join pg_class ref on ref.oid = con.confrelid and ref.relnamespace = 'public'::regnamespace
    join pg_attribute a on a.attrelid = cl.oid and a.attnum = any (con.conkey) and a.atttypid = 'uuid'::regtype
   where (ref.relname = 'campaigns'
          or ref.relname in (select table_name from private.demo_campaign_tables where copy))
     and d.data ->> a.attname is not null
     and not exists (select 1 from pg_temp.demo_map mm where mm.old_id = (d.data ->> a.attname)::uuid);
  if v_bad is not null then
    raise exception 'The demo template points at rows outside itself (%)', v_bad;
  end if;

  -- And a reference to a user-owned table the demo does not copy (a Scriptorium
  -- document, a tile pack) would hand the loader an id they cannot read.
  for r in
    select distinct cl.relname as tbl, a.attname as col, ref.relname as ref_tbl
      from pg_constraint con
      join pg_class cl on cl.oid = con.conrelid and cl.relnamespace = 'public'::regnamespace
      join pg_class ref on ref.oid = con.confrelid and ref.relnamespace = 'public'::regnamespace
      join pg_attribute a on a.attrelid = cl.oid and a.attnum = any (con.conkey) and a.atttypid = 'uuid'::regtype
     where con.contype = 'f'
       and cl.relname in (select table_name from private.demo_campaign_tables where copy)
       and ref.relname <> 'campaigns'
       and ref.relname not in (select table_name from private.demo_campaign_tables where copy)
       and exists (select 1 from pg_attribute ua
                    where ua.attrelid = ref.oid and ua.attname = 'user_id' and not ua.attisdropped)
  loop
    execute format(
      'select count(*) from pg_temp.demo_rows d join public.%I t on t.id = (d.data ->> %L)::uuid where d.tbl = %L and t.user_id is not null',
      r.ref_tbl, r.col, r.tbl
    ) into v_count;
    if v_count > 0 then
      raise exception 'The demo template points at its author''s own content outside the campaign (%.%)', r.tbl, r.col;
    end if;
  end loop;

  -- 3. Remap every copied row, and the campaign row, through the id map.
  update pg_temp.demo_rows d set new_id = mm.new_id
    from pg_temp.demo_map mm where mm.old_id = d.old_id;

  for r in select seq, data from pg_temp.demo_rows loop
    update pg_temp.demo_rows
       set data = private.remap_demo_ids(r.data::text, v_template_owner)::jsonb
     where seq = r.seq;
  end loop;

  v_campaign := private.remap_demo_ids(v_campaign::text, v_template_owner)::jsonb;
  v_location := v_campaign -> 'current_location_id';

  -- Stamp provenance, restart the clocks, and set the cycle-breaking columns
  -- aside to restore once every row exists.
  update pg_temp.demo_rows d
     set data = d.data
                || case when d.data ? 'demo_source' then jsonb_build_object('demo_source', p_version) else '{}'::jsonb end
                || case when d.data ? 'created_at' then jsonb_build_object('created_at', now()) else '{}'::jsonb end
                || case when d.data ? 'updated_at' then jsonb_build_object('updated_at', now()) else '{}'::jsonb end
   -- Every row, but a WHERE is still required: PostgREST sessions load
   -- pg_safeupdate, which rejects an UPDATE without one -- even on a temp table.
   where d.seq is not null;

  update pg_temp.demo_rows d
     set deferred = (select coalesce(jsonb_object_agg(col, d.data -> col), '{}'::jsonb)
                       from unnest(t.defer_columns) col
                      where d.data ->> col is not null),
         data = d.data || (select coalesce(jsonb_object_agg(col, null), '{}'::jsonb)
                             from unnest(t.defer_columns) col
                            where d.data ->> col is not null)
    from private.demo_campaign_tables t
   where t.table_name = d.tbl and cardinality(t.defer_columns) > 0;

  -- 4. The campaign row. Built from the template, minus everything that is the
  --    author's rather than the campaign's: the Spotify client, the
  --    iCal feed token (a capability URL), the template flags, and the AI
  --    choice. `ai_enabled` is the owner's consent under the AI Act (see
  --    context/compliance/ai-act.md §4) -- only the owner may give it, so the
  --    copy starts unchosen and asks its new owner, whatever the author picked.
  --    The picture provider choice goes with it. AI provenance on the content itself
  --    is copied verbatim: that marks what the content is, not who consented.
  v_campaign := v_campaign || jsonb_build_object(
    'id', v_new_campaign,
    'user_id', p_owner,
    'demo_template', false,
    'demo_version', null,
    'demo_source', p_version,
    'is_archived', false,
    'ical_token', gen_random_uuid(),
    'spotify_client_id', null,
    'ai_enabled', null,
    'image_provider', null,
    'current_location_id', null,
    'created_at', now(),
    'updated_at', now()
  );
  insert into public.campaigns
  select * from jsonb_populate_record(null::public.campaigns, v_campaign);

  -- The campaigns insert trigger enables the default sources; the template's
  -- own set is copied below instead.
  delete from public.campaign_enabled_sources where campaign_id = v_new_campaign;

  -- 5. Insert in passes until every row lands.
  loop
    v_progress := false;
    for r in
      select d.tbl,
             exists (select 1 from pg_constraint con
                      where con.contype = 'f'
                        and con.conrelid = format('public.%I', d.tbl)::regclass
                        and con.confrelid = con.conrelid) as self_ref
        from pg_temp.demo_rows d
       where not d.done
       group by d.tbl
       order by d.tbl
    loop
      -- The columns a row may be written with: never a generated column (world_links' from_id/to_id) or an identity
      -- column the table generates itself. `select x.*` wrote them too, and Postgres refuses that.
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
             string_agg('x.' || quote_ident(a.attname), ', ' order by a.attnum)
        into v_ins, v_sel
        from pg_attribute a
       where a.attrelid = format('public.%I', r.tbl)::regclass and a.attnum > 0 and not a.attisdropped
         and a.attgenerated = '' and a.attidentity <> 'a';
      begin
        execute format(
          'insert into public.%I (%s) select %s from pg_temp.demo_rows d cross join lateral jsonb_populate_record(null::public.%I, d.data) x where d.tbl = %L and not d.done',
          r.tbl, v_ins, v_sel, r.tbl, r.tbl
        );
        update pg_temp.demo_rows set done = true, err = null where tbl = r.tbl and not done;
        v_progress := true;
      exception when others then
        update pg_temp.demo_rows set err = sqlerrm where tbl = r.tbl and not done;
        -- A table that references itself cannot go in one statement when a
        -- child precedes its parent; take it a row at a time.
        if r.self_ref then
          for m in select seq, data from pg_temp.demo_rows where tbl = r.tbl and not done order by seq loop
            begin
              execute format(
                'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) x',
                r.tbl, v_ins, v_sel, r.tbl
              ) using m.data;
              update pg_temp.demo_rows set done = true, err = null where seq = m.seq;
              v_progress := true;
            exception when others then
              update pg_temp.demo_rows set err = sqlerrm where seq = m.seq;
            end;
          end loop;
        end if;
      end;
    end loop;

    exit when not exists (select 1 from pg_temp.demo_rows where not done);

    if not v_progress then
      raise exception 'The demo template could not be copied: %',
        (select string_agg(distinct tbl || ': ' || err, '; ') from pg_temp.demo_rows where not done);
    end if;
  end loop;

  -- 6. Restore the deferred references.
  for r in select tbl, new_id, deferred from pg_temp.demo_rows where deferred <> '{}'::jsonb loop
    select string_agg(format('%I = src.%I', k, k), ', ') into v_cols
      from jsonb_object_keys(r.deferred) k;
    execute format(
      'update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) src where t.id = $2',
      r.tbl, v_cols, r.tbl
    ) using r.deferred, r.new_id;
  end loop;

  -- 7. The embeddings, table to table. They hold nothing to remap but their
  --    parent's id, and routing 1,536-float vectors through jsonb and the text
  --    remap above was most of the copy's time: 7 to 14 seconds against the
  --    8-second statement timeout every logged-in request runs under (#917).
  for r in
    select d.table_name, d.parent_column
      from private.demo_campaign_tables d
     where d.tier = 2 and d.copy and private.is_demo_embedding_table(d.table_name)
     order by d.table_name
  loop
    execute format(
      'insert into public.%1$I (%2$I, embedding, embedding_model, source_hash) '
      'select mm.new_id, e.embedding, e.embedding_model, e.source_hash '
      'from public.%1$I e join pg_temp.demo_map mm on mm.old_id = e.%2$I',
      r.table_name, r.parent_column
    );
  end loop;

  -- 8. The Open Book (#1085), when the template has one: its settings and the author's per-entry choices, so a
  --    new user can open a book that is already laid out. Never its releases, and never public: the copy starts
  --    closed, with no release, unindexed, under an address of its own (the template's is unique and is the
  --    author's). Releasing it is the new owner's act. An entry choice about a row the copy left out is dropped.
  insert into public.open_books (campaign_id, slug, title, subtitle, cover_art, cover_image_url, leather, chapters,
                                 include_shared, allow_pdf, indexable, is_open, live_release_id)
  select v_new_campaign,
         'demo-' || left(replace(v_new_campaign::text, '-', ''), 12),
         b.title, b.subtitle, b.cover_art, b.cover_image_url, b.leather, b.chapters,
         b.include_shared, b.allow_pdf, false, false, null
    from public.open_books b
   where b.campaign_id = p_template;

  insert into public.open_book_entries (campaign_id, entity_type, entity_id, included)
  select v_new_campaign, e.entity_type, mm.new_id, e.included
    from public.open_book_entries e
    join pg_temp.demo_map mm on mm.old_id = e.entity_id
   where e.campaign_id = p_template
     and exists (select 1 from public.open_books b where b.campaign_id = v_new_campaign);

  if v_location is not null and v_location <> 'null'::jsonb then
    update public.campaigns set current_location_id = (v_location #>> '{}')::uuid where id = v_new_campaign;
  end if;

  perform set_config('grimoire.copying_campaign', 'off', true);

  -- The characters are whole now, so what their features give them can be read.
  perform private.try_sync_feature_spells(pm.id) from public.party_members pm where pm.campaign_id = v_new_campaign;
  perform set_config('grimoire.bypass_quota', 'off', true);

  return v_new_campaign;
end;
$_$;

-- The rows the client copied onto characters become the traits' own where they match; the rest stay as somebody's own.
update public.character_spells cs
   set granted_by_feature = o.feature_id
  from public.party_members pm
  cross join lateral private.owed_feature_spells(pm.id) o
 where cs.party_member_id = pm.id and cs.source_type = 'racial' and cs.source_class_id is null
   and o.source_type = 'racial' and o.spell_id = cs.spell_id;
select private.try_sync_feature_spells(pm.id) from public.party_members pm;
