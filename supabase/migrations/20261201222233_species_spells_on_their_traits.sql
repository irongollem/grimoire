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
             coalesce((g.entry ->> 'min_level')::integer, 1) as lvl,
             nullif(btrim(g.entry ->> 'subrace'), '') as subrace,
             jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'spell_id', g.entry ->> 'spell_id',
               'casting_ability', g.entry ->> 'casting_ability',
               'free_cast', case when (g.entry ->> 'uses_per_day')::integer >= 1
                                 then jsonb_build_object('uses', (g.entry ->> 'uses_per_day')::integer,
                                                         'resets_on', coalesce(g.entry ->> 'resets_on', 'long_rest')) end))
               order by g.n) filter (where g.entry ->> 'spell_id' is not null) as spells,
             bool_or(g.entry ->> 'spell_id' is null) as free_pick
        from jsonb_array_elements(v_species.granted_spells) with ordinality as g(entry, n)
       group by 1, 2, 3
    loop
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
        -- On the subrace of that name; a name no subrace has any more gives it to nobody, as the old list did.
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
-- left out, and so is somebody else's: a trait gives library spells, its own author's, the character's and its table's. One row per spell and kind of source: two features giving the same spell give it once.
create function private.owed_feature_spells(p_member_id uuid)
returns table(feature_id uuid, label text, spell_id text, source_type text, casting_ability text, uses integer, resets_on text)
language sql stable set search_path to '' as $$
  select distinct on (g.entry ->> 'spell_id', f.kind = 'species_trait')
         f.id, coalesce(nullif(btrim(f.name), ''), 'Feature'), g.entry ->> 'spell_id',
         case when f.kind = 'species_trait' then 'racial' else 'other' end,
         case when g.entry ->> 'casting_ability' in ('int', 'wis', 'cha') then g.entry ->> 'casting_ability' end,
         case when g.entry #>> '{free_cast,uses}' ~ '^[0-9]{1,2}$' then (g.entry #>> '{free_cast,uses}')::integer end,
         case when g.entry #>> '{free_cast,resets_on}' in ('long_rest', 'short_rest') then g.entry #>> '{free_cast,resets_on}' end
    from private.character_features(p_member_id) held
    join public.party_members pm on pm.id = p_member_id
    join public.class_features f on f.id = held.feature_id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(f.mechanics #> '{grants,spells}') = 'array'
                                                 then f.mechanics #> '{grants,spells}' else '[]'::jsonb end) as g(entry)
   where held.class_name is null and f.kind <> 'feat'
     and (exists (select 1 from public.library_spells s where s.id = g.entry ->> 'spell_id')
       or exists (select 1 from public.spells s
                   where s.id::text = g.entry ->> 'spell_id'
                     and (s.user_id = f.user_id or s.user_id in (pm.user_id, pm.owner_user_id) or s.campaign_id = pm.campaign_id)))
   order by g.entry ->> 'spell_id', f.kind = 'species_trait', f.id;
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

-- The rows the client copied onto characters become the traits' own where they match; the rest stay as somebody's own.
update public.character_spells cs
   set granted_by_feature = o.feature_id
  from public.party_members pm
  cross join lateral private.owed_feature_spells(pm.id) o
 where cs.party_member_id = pm.id and cs.source_type = 'racial' and cs.source_class_id is null
   and o.source_type = 'racial' and o.spell_id = cs.spell_id;
select private.try_sync_feature_spells(pm.id) from public.party_members pm;
