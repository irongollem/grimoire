-- #1305 wave 4: every feature a character holds gives the spells it names, from the level its grant says.
--
-- 1. Where does this fact live today? A feature's `mechanics.grants.spells`. It reached a character two ways: the server's
--    sync (`private.sync_feature_spells`) for a species trait, a background's feature or one the DM gave, and the level-up
--    wizard for a class or subclass feature, which wrote the rows once, at the level that granted it. So a grant added to
--    a class feature later (a fix, an enhancement pass) never reached anyone already past that level, and a de-level left
--    the spell behind.
-- 2. Why no new column or table: a grant gains an optional `level` inside the same jsonb (FeatureSpellGrant.level), checked
--    against `private.character_features(...).holder_level`, which is already the granting class's level for a class
--    feature and the character's level for anything else.
-- 3. What does it replace? The wizard's writing of class features' fixed spells (src/levelup/useLevelUpFeatures.ts now
--    sends only feats', whose casting ability the player picks there). Rows it wrote for a class feature still held are
--    adopted below, so the sync owns them and removes them with the feature.
--
-- Feats stay out of the sync: their casting ability is the player's choice at level-up, which no row records.

create or replace function private.owed_feature_spells(p_member_id uuid)
returns table (feature_id uuid, label text, spell_id text, source_type text, casting_ability text, uses integer, resets_on text)
language sql stable
set search_path to ''
as $_$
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
   where f.kind <> 'feat'
     -- A grant "from level N" holds once the holder's level (the granting class's, or the character's) reaches N.
     and (coalesce(g.entry ->> 'level', '') !~ '^[0-9]{1,2}$' or held.holder_level >= (g.entry ->> 'level')::integer)
     and (exists (select 1 from public.library_spells s where s.id = given.spell_id)
       or exists (select 1 from public.spells s
                   where s.id::text = given.spell_id
                     and (s.user_id = f.user_id or s.user_id in (pm.user_id, pm.owner_user_id) or s.campaign_id = pm.campaign_id)))
   order by given.spell_id, f.kind = 'species_trait', f.id;
$_$;
revoke all on function private.owed_feature_spells(uuid) from public;

-- A feature's grants changing resyncs everyone who holds it, a class feature's holders included now.
create or replace function private.trait_resyncs_feature_spells()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_member uuid;
begin
  for v_member in
    select pm.id from public.party_members pm
     where exists (select 1 from private.character_features(pm.id) held where held.feature_id = new.id)
       and (pm.campaign_id = new.campaign_id or new.campaign_id is null)
  loop
    perform private.try_sync_feature_spells(v_member);
  end loop;
  return null;
end;
$$;
revoke all on function private.trait_resyncs_feature_spells() from public;

-- One spell, one row. A grant with no limited use (a cantrip, or a spell always prepared) does everything a class pick
-- of the same spell does, so the two never stand side by side:
--   * a grant that arrives after the pick takes its place, and the pick's slot is the player's to spend again;
--   * a class pick of a spell such a grant already gives is refused (private.refuse_granted_class_pick below);
--   * a grant meeting a spell the class already has always prepared (a subclass grant, a feature's pick) adds nothing.
-- A grant that is only a limited free cast ("once per long rest") leaves a class pick alone: the pick casts with slots,
-- which the grant does not, so both are real (a tiefling warlock who also learned Darkness).
create or replace function private.sync_feature_spells(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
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
  delete from public.character_spells cs
   using private.owed_feature_spells(p_member_id) o
   where cs.party_member_id = p_member_id and cs.spell_id = o.spell_id and o.uses is null
     and cs.source_type = 'class' and not cs.always_prepared and not cs.granted_by_subclass;
  insert into public.character_spells
    (party_member_id, spell_id, source_type, source_label, casting_ability, uses_per_day, uses_remaining, resets_on, granted_by_feature)
  select p_member_id, o.spell_id, o.source_type, o.label, o.casting_ability, o.uses, o.uses, o.resets_on, o.feature_id
    from private.owed_feature_spells(p_member_id) o
   where not exists (select 1 from public.character_spells cs
                      where cs.party_member_id = p_member_id and cs.spell_id = o.spell_id
                        and cs.source_type = o.source_type and cs.source_class_id is null)
     and not (o.uses is null and exists (select 1 from public.character_spells cs
                                          where cs.party_member_id = p_member_id and cs.spell_id = o.spell_id
                                            and cs.source_type = 'class' and cs.always_prepared));
end;
$$;
revoke all on function private.sync_feature_spells(uuid) from public;

create function private.refuse_granted_class_pick()
returns trigger
language plpgsql
set search_path to ''
as $$
declare
  v_label text;
begin
  if new.source_type <> 'class' or new.granted_by_subclass
     or current_setting('grimoire.spell_limits', true) = 'suspended' then
    return new;
  end if;
  if tg_op = 'UPDATE' and (old.spell_id, old.source_type, old.source_class_id)
                          is not distinct from (new.spell_id, new.source_type, new.source_class_id) then
    return new;
  end if;
  select g.source_label into v_label from public.character_spells g
   where g.party_member_id = new.party_member_id and g.spell_id = new.spell_id
     and g.granted_by_feature is not null and g.uses_per_day is null
   limit 1;
  if found then
    raise exception '% already gives this spell', coalesce(v_label, 'A feature') using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_granted_class_pick() from public, anon, authenticated;
create trigger character_spells_refuse_granted_pick
  before insert or update of spell_id, source_type, source_class_id on public.character_spells
  for each row execute function private.refuse_granted_class_pick();

-- The rows the wizard wrote for a class feature the character still holds: the sync takes them over, so they follow the
-- feature (a de-level removes them) instead of staying as rows nobody manages.
do $$
declare
  v_member uuid;
begin
  for v_member in
    select distinct cs.party_member_id
      from public.character_spells cs
     where cs.granted_by_feature is null and cs.source_type = 'other' and cs.source_class_id is null
  loop
    update public.character_spells cs
       set granted_by_feature = o.feature_id
      from private.owed_feature_spells(v_member) o
      join private.character_features(v_member) held on held.feature_id = o.feature_id and held.class_name is not null
     where cs.party_member_id = v_member
       and cs.granted_by_feature is null
       and cs.source_class_id is null
       and cs.spell_id = o.spell_id
       and cs.source_type = o.source_type
       and cs.source_label = o.label;
    perform private.try_sync_feature_spells(v_member);
  end loop;
end $$;

-- What a class row holds also changes when its subclass is set without a level change (a DM correcting a character),
-- and when the class's or subclass's own feature list is edited. Both now resync, as a level change does.
-- Not `class_definition_id`: only an edition conversion (private.convert_party_member_ruleset) swaps it, and that
-- converts the character's spells in place afterwards, keeping spent uses; a resync at the swap would refill them first
-- (species_spells_on_their_traits.test.sql).
drop trigger character_classes_sync_feature_spells on public.character_classes;
create trigger character_classes_sync_feature_spells
  after insert or delete or update of levels, subclass_definition_id on public.character_classes
  for each row execute function private.class_row_syncs_feature_spells();

create function private.class_definition_resyncs_feature_spells()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_member uuid;
begin
  for v_member in
    select distinct cc.party_member_id from public.character_classes cc
     where cc.class_definition_id = new.id or cc.subclass_definition_id = new.id
  loop
    perform private.try_sync_feature_spells(v_member);
  end loop;
  return null;
end;
$$;
revoke all on function private.class_definition_resyncs_feature_spells() from public;

create trigger custom_classes_resync_feature_spells
  after update of features on public.custom_classes
  for each row when (old.features is distinct from new.features)
  execute function private.class_definition_resyncs_feature_spells();
create trigger custom_subclasses_resync_feature_spells
  after update of features on public.custom_subclasses
  for each row when (old.features is distinct from new.features)
  execute function private.class_definition_resyncs_feature_spells();
create trigger system_classes_resync_feature_spells
  after update of features on public.system_classes
  for each row when (old.features is distinct from new.features)
  execute function private.class_definition_resyncs_feature_spells();
