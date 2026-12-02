-- #911 wave 9: a rule belongs to whoever holds the feature, not to a class of a certain name.
--
--   Where does the fact live today? "Who has sorcery points, ki, a spellbook, Wild Shape or a disguise" was read off
--   names: the class name 'Sorcerer' (seven functions through sorcerer_level) and 'Wizard', a class name holding
--   'druid', a boolean on the species. The character's granted features already say it.
--   Why no new table: none is needed. A pool a feature row holds (`mechanics.uses.key`) IS the gate for what spends it,
--   and where there is no pool the row says `unlocks` (`mechanics.passive`, wave 1): Wild Shape, a disguise, a
--   pact weapon, a spellbook.
--   What it replaces: the name literals, `is_shapeshifter` on both species tables, set_shapeshifter_appearance and
--   clear_shapeshifter_appearance. The unlock names sorcery, ki, infusions, maneuvers and favored_foe, which nothing
--   ever held or read, leave the vocabulary in code.

-- ── The one reader of the grant path in SQL ───────────────────────────────────

-- The features a per-level map (`{"1": [ids], "5": [ids]}`) grants by a level. Anything malformed grants nothing.
create function private.features_by_level(p_features jsonb, p_level integer)
returns table(feature_id uuid, at_level integer)
language sql stable set search_path to '' as $$
  select private.try_uuid(listed.feature_id), tier.lvl::integer
    from jsonb_each(case when jsonb_typeof(p_features) = 'object' then p_features else '{}'::jsonb end) tier(lvl, ids),
         jsonb_array_elements_text(case when jsonb_typeof(tier.ids) = 'array' then tier.ids else '[]'::jsonb end) listed(feature_id)
   where case when tier.lvl ~ '^[0-9]{1,3}$' then tier.lvl::integer <= p_level else false end
     and private.try_uuid(listed.feature_id) is not null;
$$;
revoke all on function private.features_by_level(jsonb, integer) from public;

-- What a class row grants by its level: its class's map and its subclass's.
create function private.class_row_features(p_class_row uuid)
returns table(feature_id uuid, at_level integer)
language sql stable set search_path to '' as $$
  with class_row as (
    select * from public.character_classes where id = p_class_row
  ),
  feature_maps as (
    select definition.features from public.system_classes definition, class_row
     where class_row.class_definition_kind = 'system' and definition.id = class_row.class_definition_id
    union all
    select definition.features from public.custom_classes definition, class_row
     where class_row.class_definition_kind <> 'system' and definition.id = class_row.class_definition_id
    union all
    select definition.features from public.custom_subclasses definition, class_row
     where definition.id = class_row.subclass_definition_id
  )
  select g.feature_id, g.at_level
    from feature_maps, class_row, private.features_by_level(feature_maps.features, class_row.levels) g;
$$;
revoke all on function private.class_row_features(uuid) from public;

-- Every feature a character holds, as `grantedFeatures` (src/rules/features/characterFeatures.ts) grants them: its classes
-- and subclasses with what it swapped, its species, subrace and background, its feats and what its DM gave it.
-- `class_name` is null, and the level the character's own, for what no class grants.
create function private.character_features(p_member_id uuid)
returns table(feature_id uuid, class_name text, holder_level integer)
language sql stable set search_path to '' as $$
  with member as (
    select pm.*, (select coalesce(sum(cc.levels), 0)::integer from public.character_classes cc where cc.party_member_id = pm.id) as total_level
      from public.party_members pm where pm.id = p_member_id
  ),
  swaps as (
    select s.key, private.try_uuid(s.value) as replacement
      from member, jsonb_each_text(case when jsonb_typeof(member.class_choices -> 'feature_swaps') = 'object'
                                        then member.class_choices -> 'feature_swaps' else '{}'::jsonb end) s
  ),
  by_class as (
    select coalesce(swaps.replacement, g.feature_id) as feature_id, cc.class_name, cc.levels
      from public.character_classes cc
      cross join lateral private.class_row_features(cc.id) g
      left join public.class_features f on f.id = g.feature_id
      left join swaps on swaps.key = cc.class_name || ':' || f.conceptual_key
     where cc.party_member_id = p_member_id
  ),
  origin as (
    select public.origin_grants(pm) as grants, member.total_level
      from public.party_members pm, member where pm.id = member.id
  ),
  origin_maps as (
    select grants #> '{species,features}' as features, total_level from origin
    union all select grants #> '{species,subrace,features}', total_level from origin
    union all select grants #> '{background,features}', total_level from origin
  ),
  given as (
    select private.try_uuid(pick.id) as feature_id, member.total_level
      from member
      cross join lateral (values (member.class_choices -> 'feats'), (member.class_choices -> 'granted_features')) as list(ids)
      cross join lateral jsonb_array_elements_text(
             case when jsonb_typeof(list.ids) = 'array' then list.ids else '[]'::jsonb end) as pick(id)
  )
  select by_class.feature_id, by_class.class_name, by_class.levels from by_class where by_class.feature_id is not null
  union all
  select g.feature_id, null, m.total_level from origin_maps m, private.features_by_level(m.features, greatest(m.total_level, 1)) g
  union all
  select given.feature_id, null, given.total_level from given where given.feature_id is not null;
$$;
revoke all on function private.character_features(uuid) from public;

-- Whether a feature the character holds unlocks `p_system`. Total: false, never NULL. Definer, because the caller of an
-- invoker function may not read every row of the grant path; it answers one boolean and is not on the API.
create function private.holds_unlock(p_member_id uuid, p_system text) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce(exists (
    select 1 from private.character_features(p_member_id) held
      join public.class_features f on f.id = held.feature_id
     where f.mechanics -> 'passive' @> jsonb_build_array(jsonb_build_object('kind', 'unlocks', 'system', p_system))
  ), false);
$$;
revoke all on function private.holds_unlock(uuid, text) from public;
grant execute on function private.holds_unlock(uuid, text) to authenticated, service_role;

create or replace function private.feature_spell_picks(p_class_row uuid) RETURNS TABLE(spell_level integer, lists text[], picks integer)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $_$
  with class_row as (
    select * from public.character_classes where id = p_class_row
  ),
  -- Every (feature, class level that grants it) the row has reached.
  granted as (
    select g.feature_id, g.at_level from private.class_row_features(p_class_row) g
  ),
  spell_choices as (
    select feature.id as feature_id, granted.at_level, choice.ordinality as choice_index, choice.value as choice
      from granted
      join public.class_features feature on feature.id = granted.feature_id and feature.kind = 'feature'
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(feature.mechanics -> 'choices') = 'array'
             then feature.mechanics -> 'choices' else '[]'::jsonb end) with ordinality choice(value, ordinality)
     where choice.value -> 'pick' ->> 'kind' = 'spell'
       and jsonb_typeof(choice.value -> 'pick' -> 'level') = 'number'
       and jsonb_typeof(choice.value -> 'pick' -> 'lists') = 'array'
  ),
  -- per_grant: `amount` at every level that grants the feature.
  -- known: the total at the row's level, once per choice (valueAtLevel).
  counted as (
    select (choice -> 'pick' ->> 'level')::integer as spell_level,
           choice -> 'pick' -> 'lists' as lists,
           case when jsonb_typeof(choice -> 'count' -> 'amount') = 'number'
                then (choice -> 'count' ->> 'amount')::integer else 0 end as picks
      from spell_choices
     where choice -> 'count' ->> 'kind' = 'per_grant'
    union all
    select distinct on (feature_id, choice_index)
           (choice -> 'pick' ->> 'level')::integer,
           choice -> 'pick' -> 'lists',
           coalesce((
             select case when jsonb_typeof(known.total) = 'number' then (known.total #>> '{}')::integer else 0 end
               from jsonb_each(case when jsonb_typeof(choice -> 'count' -> 'values') = 'object'
                                    then choice -> 'count' -> 'values' else '{}'::jsonb end) known(lvl, total), class_row
              where case when known.lvl ~ '^[0-9]{1,3}$' then known.lvl::integer <= class_row.levels else false end
              order by known.lvl::integer desc limit 1), 0)
      from spell_choices
     where choice -> 'count' ->> 'kind' = 'known'
  )
  select counted.spell_level,
         array(select distinct lower(list.name)
                 from counted pooled, jsonb_array_elements_text(pooled.lists) list(name)
                where pooled.spell_level = counted.spell_level),
         sum(greatest(counted.picks, 0))::integer
    from counted
   group by counted.spell_level;
$_$;

-- ── Sorcery ───────────────────────────────────────────────────────────────────

-- The level sorcery counts at: the highest level of a class that grants the sorcery points or Innate Sorcery.
create or replace function public.sorcerer_level(p_member public.party_members) returns integer
language sql stable set search_path to 'public' as $$
  select coalesce(max(held.holder_level), 0)
    from private.character_features(p_member.id) held
    join public.class_features f on f.id = held.feature_id
   where held.class_name is not null
     and f.mechanics -> 'uses' ->> 'key' in ('sorcery_points', 'innate_sorcery');
$$;

-- Innate Sorcery is its own feature: the points alone do not bring it.
create or replace function public.activate_innate_sorcery(p_party_member_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_member public.party_members%rowtype;
  v_level integer;
  v_ruleset text;
  v_resources jsonb;
  v_choices jsonb;
  v_uses integer;
  v_points integer;
begin
  select * into v_member from public.party_members where id = p_party_member_id for update;
  if not found then raise exception 'Party member not found'; end if;
  if not coalesce((v_member.owner_user_id = (select auth.uid()) or (v_member.owner_user_id is null and v_member.user_id = (select auth.uid()))
    or private.is_campaign_dm(v_member.campaign_id)
    or exists (select 1 from public.campaign_members cm where cm.user_id = (select auth.uid()) and cm.party_member_id = v_member.id)), false)
  then raise exception 'Access denied'; end if;
  v_ruleset := private.party_member_ruleset(v_member.id);
  v_level := public.sorcerer_level(v_member);
  if v_ruleset <> '2024' or not exists (
       select 1 from private.character_features(v_member.id) held
         join public.class_features f on f.id = held.feature_id
        where f.mechanics -> 'uses' ->> 'key' = 'innate_sorcery')
  then raise exception 'This character has no Innate Sorcery'; end if;

  v_resources := v_member.resources_used;
  v_choices := coalesce(v_member.class_choices, '{}'::jsonb);
  -- Two uses a long rest (SRD 5.2).
  v_uses := 2 - private.slot_count(v_resources #> '{innate_sorcery,used}');
  v_points := private.sorcery_points_left(v_member);
  if v_uses > 0 then
    v_resources := private.resource_spent(v_resources, 'innate_sorcery', 1, 2, 'long', null);
  elsif v_level >= 7 and v_points >= 2 then
    v_resources := private.resource_spent(v_resources, 'sorcery_points', 2, v_level, 'long', null);
  else
    raise exception 'No Innate Sorcery use remains';
  end if;
  v_choices := jsonb_set(jsonb_set(v_choices, '{innate_sorcery_active}', 'true'::jsonb, true),
    '{innate_sorcery_expires_at}', to_jsonb((now() + interval '1 minute')::text), true);
  update public.party_members set resources_used = v_resources, class_choices = v_choices where id = v_member.id;
  return jsonb_build_object('resources_used', v_resources, 'class_choices', v_choices);
end;
$$;

-- ── The spellbook ─────────────────────────────────────────────────────────────

create or replace function public.required_level_up_spell_choices(p_member_id uuid, p_class_name text, p_new_class_level integer, p_definition_kind text DEFAULT NULL::text, p_definition_id uuid DEFAULT NULL::uuid, p_subclass_definition_id uuid DEFAULT NULL::uuid) RETURNS TABLE(spell_count integer, cantrip_count integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_ruleset text;
  v_policy public.class_spellcasting_policies%rowtype;
  v_caster_type text;
  v_spells_known jsonb;
  v_cantrips_known integer[];
  v_current integer;
  v_previous integer;
  v_spellbook_count integer;
  v_features jsonb;
  v_subclass jsonb;
begin
  if p_new_class_level < 1 or p_new_class_level > 20 then
    raise exception 'Class level must be between 1 and 20';
  end if;

  if not exists (select 1 from public.party_members pm where pm.id = p_member_id) then
    raise exception 'Party member not found' using errcode = 'P0002';
  end if;
  v_ruleset := private.party_member_ruleset(p_member_id);

  -- A spellbook (the `spellbook` unlock on a feature the class has by this level) takes 6 spells at level 1 and 2 a
  -- level after that, whichever class it is, however the class's other numbers are resolved below.
  select sc.features into v_features from public.system_classes sc
   where sc.class_name = p_class_name
     and (sc.id = p_definition_id or (p_definition_id is null and sc.ruleset = v_ruleset))
     and coalesce(p_definition_kind, 'system') = 'system' limit 1;
  if not found then
    select cc.features into v_features
      from public.custom_classes cc
      join public.party_members pm on pm.id = p_member_id
     where cc.class_name = p_class_name
       and (p_definition_id is null or cc.id = p_definition_id)
       and coalesce(p_definition_kind, 'custom') = 'custom'
       and (cc.campaign_id = pm.campaign_id
         or (cc.campaign_id is null
           and (cc.user_id is null or cc.user_id in (pm.user_id, pm.owner_user_id))))
     order by (cc.campaign_id is not null) desc, (cc.user_id is not null) desc limit 1;
  end if;
  if exists (
    select 1 from private.features_by_level(v_features, p_new_class_level) g
      join public.class_features f on f.id = g.feature_id
     where f.mechanics -> 'passive' @> '[{"kind":"unlocks","system":"spellbook"}]'
  ) then
    v_spellbook_count := case when p_new_class_level = 1 then 6 else 2 end;
  end if;

  select * into v_policy from public.class_spellcasting_policies
  where ruleset = v_ruleset and class_name = p_class_name
    and coalesce(p_definition_kind, 'system') = 'system';

  if found then
    if v_spellbook_count is not null then
      spell_count := v_spellbook_count;
    elsif v_policy.prepared_limit is not null then
      v_current := coalesce(v_policy.prepared_limit[p_new_class_level], 0);
      v_previous := case when p_new_class_level = 1 then 0
        else coalesce(v_policy.prepared_limit[p_new_class_level - 1], 0) end;
      spell_count := greatest(0, v_current - v_previous);
    else
      spell_count := 0;
    end if;
    if v_policy.cantrip_limit is not null then
      v_current := coalesce(v_policy.cantrip_limit[p_new_class_level], 0);
      v_previous := case when p_new_class_level = 1 then 0
        else coalesce(v_policy.cantrip_limit[p_new_class_level - 1], 0) end;
      cantrip_count := greatest(0, v_current - v_previous);
    else
      cantrip_count := 0;
    end if;
    return next;
    return;
  end if;

  select caster_type, spells_known, cantrips_known
    into v_caster_type, v_spells_known, v_cantrips_known
  from public.system_classes where class_name = p_class_name
    and (id = p_definition_id or (p_definition_id is null and ruleset = v_ruleset))
    and coalesce(p_definition_kind, 'system') = 'system' limit 1;
  if not found then
    select cc.caster_type, cc.spells_known, cc.cantrips_known
      into v_caster_type, v_spells_known, v_cantrips_known
    from public.custom_classes cc
    join public.party_members pm on pm.id = p_member_id
    where cc.class_name = p_class_name
      and (p_definition_id is null or cc.id = p_definition_id)
      and coalesce(p_definition_kind, 'custom') = 'custom'
      and (cc.campaign_id = pm.campaign_id
        or (cc.campaign_id is null
          and (cc.user_id is null or cc.user_id in (pm.user_id, pm.owner_user_id))))
    order by (cc.campaign_id is not null) desc, (cc.user_id is not null) desc limit 1;
  end if;

  -- A class that does not cast takes its subclass's casting (a third caster).
  if coalesce(v_caster_type, 'none') = 'none' then
    v_subclass := private.subclass_casting(p_member_id, p_class_name, p_definition_kind, p_definition_id, p_subclass_definition_id);
    if v_subclass is not null then
      v_caster_type := v_subclass ->> 'caster_type';
      v_spells_known := v_subclass -> 'spells_known';
      v_cantrips_known := private.jsonb_int_array(v_subclass -> 'cantrips_known');
    end if;
  end if;

  if v_spellbook_count is not null then
    spell_count := v_spellbook_count;
  elsif v_caster_type = 'known' and v_spells_known is not null then
    v_current := coalesce((v_spells_known ->> (p_new_class_level - 1))::integer, 0);
    v_previous := case when p_new_class_level = 1 then 0
      else coalesce((v_spells_known ->> (p_new_class_level - 2))::integer, 0) end;
    spell_count := greatest(0, v_current - v_previous);
  else
    spell_count := 0;
  end if;
  if v_cantrips_known is not null then
    v_current := coalesce(v_cantrips_known[p_new_class_level], 0);
    v_previous := case when p_new_class_level = 1 then 0
      else coalesce(v_cantrips_known[p_new_class_level - 1], 0) end;
    cantrip_count := greatest(0, v_current - v_previous);
  else
    cantrip_count := 0;
  end if;
  return next;
end;
$$;

-- ── Wild Shape ────────────────────────────────────────────────────────────────

create or replace function public.exchange_wild_shape(p_party_member_id uuid, p_action text, p_slot_level integer, p_slot_pool text DEFAULT 'spellcasting'::text, p_healing integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_member public.party_members%rowtype;
  v_slots jsonb;
  v_used integer;
  v_uses integer;
  v_choices jsonb;
  v_form jsonb;
begin
  -- Total checks: `x not in (...)` is NULL for a NULL x and would not raise,
  -- so every argument is tested for absence explicitly.
  if p_action is null or p_action not in ('slot_for_healing', 'slot_for_use', 'use_for_slot') then
    raise exception 'Invalid Wild Shape exchange';
  end if;
  if p_action in ('slot_for_healing', 'slot_for_use')
     and (p_slot_level is null or p_slot_level not between 1 and 9 or p_slot_pool is null) then
    raise exception 'Choose a spell slot to spend';
  end if;

  select * into v_member from public.party_members where id = p_party_member_id for update;
  if not found then raise exception 'Party member not found'; end if;
  if not coalesce((
    v_member.owner_user_id = (select auth.uid())
    or (v_member.owner_user_id is null and v_member.user_id = (select auth.uid()))
    or private.is_campaign_dm(v_member.campaign_id)
    or exists (
      select 1 from public.campaign_members cm
      where cm.user_id = (select auth.uid()) and cm.party_member_id = v_member.id
    )
  ), false) then raise exception 'Access denied'; end if;

  -- The same test as the client's `canWildShape`: a feature the character has unlocks it, whatever its class is called.
  if not private.holds_unlock(v_member.id, 'wild_shape') then
    raise exception 'This character cannot Wild Shape'; end if;

  v_uses := coalesce(v_member.wildshapes_used, 0);
  v_choices := coalesce(v_member.class_choices, '{}'::jsonb);
  v_form := v_member.wildshape_state;
  v_slots := public.spell_slots(v_member);

  if p_action = 'slot_for_healing' then
    -- Only a form with its own hit point pool (2014) can be healed this way.
    -- Coalesced: an absent key makes jsonb_typeof NULL, the IF would not fire,
    -- and the slot would be spent before jsonb_set nulled the whole form.
    if v_form is null
       or coalesce(jsonb_typeof(v_form -> 'beast_hp'), '') <> 'number'
       or coalesce(jsonb_typeof(v_form -> 'beast_max_hp'), '') <> 'number' then
      raise exception 'Not in a beast form with its own hit points';
    end if;
    if p_healing is null or p_healing < p_slot_level or p_healing > 8 * p_slot_level then
      raise exception 'Healing must be what 1d8 per slot level can roll';
    end if;
    v_slots := public.spend_spell_slot(p_party_member_id, p_slot_level, p_slot_pool);
    v_form := jsonb_set(v_form, '{beast_hp}', to_jsonb(least(
      (v_form ->> 'beast_max_hp')::integer,
      (v_form ->> 'beast_hp')::integer + p_healing
    )), false);
    update public.party_members set wildshape_state = v_form where id = p_party_member_id;

  elsif p_action = 'slot_for_use' then
    if v_uses <= 0 then raise exception 'No Wild Shape use has been spent'; end if;
    v_slots := public.spend_spell_slot(p_party_member_id, p_slot_level, p_slot_pool);
    v_uses := v_uses - 1;
    update public.party_members set wildshapes_used = v_uses where id = p_party_member_id;

  elsif p_action = 'use_for_slot' then
    if coalesce((v_choices ->> 'wild_resurgence_slot_taken')::boolean, false) then
      raise exception 'Already regained a slot from Wild Shape this long rest';
    end if;
    select (s ->> 'used')::integer into v_used from jsonb_array_elements(v_slots) s
     where (s ->> 'level')::integer = 1 and s ->> 'pool' = 'spellcasting';
    if coalesce(v_used, 0) = 0 then raise exception 'No expended level 1 spell slot to regain'; end if;
    v_member.spell_slots_used := private.slots_marked(v_member.spell_slots_used, 'spellcasting', 1, v_used - 1);
    v_slots := public.spell_slots(v_member);
    v_uses := v_uses + 1;
    v_choices := jsonb_set(v_choices, '{wild_resurgence_slot_taken}', 'true'::jsonb, true);
    update public.party_members
      set spell_slots_used = v_member.spell_slots_used, wildshapes_used = v_uses, class_choices = v_choices
      where id = p_party_member_id;
  else
    raise exception 'Invalid Wild Shape exchange';
  end if;

  return jsonb_build_object(
    'spell_slots', v_slots,
    'wildshapes_used', v_uses,
    'wildshape_state', v_form,
    'class_choices', v_choices
  );
end;
$$;

-- ── The rows ──────────────────────────────────────────────────────────────────

-- An official row that tracks the import takes its baseline along; one somebody edited keeps its own.
create function pg_temp.unlock_row(p_id uuid, p_system text) returns void language sql as $$
  update public.class_features f
     set mechanics = next.mechanics,
         provenance = case when f.provenance #> '{imported,mechanics}' = f.mechanics
                           then jsonb_set(f.provenance, '{imported,mechanics}', next.mechanics) else f.provenance end
    from (select jsonb_set(x.mechanics, '{passive}',
                 (case when jsonb_typeof(x.mechanics -> 'passive') = 'array' then x.mechanics -> 'passive' else '[]'::jsonb end)
                 || jsonb_build_array(jsonb_build_object('kind', 'unlocks', 'system', p_system))) as mechanics
            from public.class_features x where x.id = p_id) next
   where f.id = p_id
     and not coalesce(f.mechanics -> 'passive' @> jsonb_build_array(jsonb_build_object('kind', 'unlocks', 'system', p_system)), false);
$$;

do $$
declare
  v record;
  v_id uuid;
begin
  -- A database without the library's rows (a fresh one, before any import) gets them with the book's identity, so the
  -- importer fills them in place. Where the class already lists a row that holds the pool, nothing is written.
  for v in
    select sc.id as class_id, sc.class_name, sc.ruleset, sc.source_document_key, sc.source_license, want.*
      from (values
        ('Sorcerer', '2014', '2', 'Font of Magic', 'srd_sorcerer_font-of-magic', 'sorcery_points',
         '{"uses":{"key":"sorcery_points","pool":true,"label":"Sorcery Points","amount":{"kind":"class_level","multiplier":1},"recharge":"long"}}'),
        ('Sorcerer', '2024', '2', 'Font of Magic', 'srd-2024_sorcerer_font-of-magic', 'sorcery_points',
         '{"uses":{"key":"sorcery_points","pool":true,"label":"Sorcery Points","amount":{"kind":"class_level","multiplier":1},"recharge":"long"}}'),
        ('Sorcerer', '2024', '1', 'Innate Sorcery', 'srd-2024_sorcerer_innate-sorcery', 'innate_sorcery',
         '{"uses":{"key":"innate_sorcery","pool":false,"label":"Innate Sorcery","amount":{"kind":"fixed","value":2},"recharge":"long"}}'),
        ('Monk', '2014', '2', 'Ki', 'srd_monk_ki', 'ki_points',
         '{"uses":{"key":"ki_points","pool":true,"label":"Ki","amount":{"kind":"class_level","multiplier":1},"recharge":"short"}}'),
        ('Monk', '2024', '2', 'Monk''s Focus', 'srd-2024_monk_monks-focus', 'ki_points',
         '{"uses":{"key":"ki_points","pool":true,"label":"Focus Points","amount":{"kind":"class_level","multiplier":1},"recharge":"short"}}'),
        ('Wizard', '2014', '1', 'Spellcasting', 'srd_wizard_spellcasting', null, '{}'),
        ('Wizard', '2024', '1', 'Spellcasting', 'srd-2024_wizard_spellcasting', null, '{}')
      ) as want(class, edition, lvl, name, record, pool, mechanics)
      join public.system_classes sc on sc.class_name = want.class and sc.ruleset = want.edition
     where not exists (
       select 1 from private.features_by_level(sc.features, 20) g
         join public.class_features f on f.id = g.feature_id
        where f.mechanics -> 'uses' ->> 'key' = want.pool or f.source_record_key = want.record)
  loop
    select f.id into v_id from public.class_features f
     where f.user_id is null and f.source_record_key = v.record and f.ruleset = v.ruleset limit 1;
    if v_id is null then
      insert into public.class_features (name, kind, ruleset, source_document_key, source_record_key, source_license, mechanics)
      values (v.name, 'feature', v.ruleset, v.source_document_key, v.record, v.source_license, v.mechanics::jsonb)
      returning id into v_id;
    end if;
    update public.system_classes
       set features = jsonb_set(features, array[v.lvl],
             (case when jsonb_typeof(features -> v.lvl) = 'array' then features -> v.lvl else '[]'::jsonb end) || to_jsonb(v_id::text))
     where id = v.class_id;
  end loop;

  perform pg_temp.unlock_row(f.id, 'spellbook') from public.class_features f
   where f.source_record_key in ('srd_wizard_spellcasting', 'srd-2024_wizard_spellcasting');
  perform pg_temp.unlock_row(f.id, 'disguise') from public.class_features f
   where f.kind = 'species_trait' and f.source_record_key in ('grimoire_2014_changeling_face_loom', 'grimoire_2024_changeling_face_loom');

  -- A species that was flagged and whose traits say nothing of it yet (a homebrew one) gets the trait, owned like it.
  for v in
    select sp.id::text as id, sp.user_id, sp.campaign_id, sp.ruleset, sp.source, sp.features, false as library
      from public.species sp where sp.is_shapeshifter
    union all
    select ls.id, null, null, ls.ruleset, null, ls.features, true from public.library_species ls where ls.is_shapeshifter
  loop
    if exists (
      select 1 from private.features_by_level(v.features, 20) g join public.class_features f on f.id = g.feature_id
       where f.mechanics -> 'passive' @> '[{"kind":"unlocks","system":"disguise"}]') then continue; end if;
    insert into public.class_features (user_id, campaign_id, name, description, kind, ruleset, source, mechanics)
    values (v.user_id, v.campaign_id, 'Shapechanger', 'You can change your appearance to that of another species.', 'species_trait',
            v.ruleset, v.source, '{"passive":[{"kind":"unlocks","system":"disguise"}]}'::jsonb)
    returning id into v_id;
    if v.library then
      update public.library_species set features = jsonb_set(features, '{1}',
        (case when jsonb_typeof(features -> '1') = 'array' then features -> '1' else '[]'::jsonb end) || to_jsonb(v_id::text)) where id = v.id;
    else
      update public.species set features = jsonb_set(features, '{1}',
        (case when jsonb_typeof(features -> '1') = 'array' then features -> '1' else '[]'::jsonb end) || to_jsonb(v_id::text)) where id = v.id::uuid;
    end if;
  end loop;
end $$;

alter table public.species drop column is_shapeshifter;
alter table public.library_species drop column is_shapeshifter;

-- ── The disguise ──────────────────────────────────────────────────────────────

drop function public.set_shapeshifter_appearance(uuid, text);
drop function public.clear_shapeshifter_appearance(uuid);

create function public.set_disguise(member_id uuid, target_species text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  -- Who is asking comes first: a stranger is refused as a stranger, whatever species they name.
  perform 1 from party_members
   where id = member_id
     and (
       owner_user_id = auth.uid()
       or (owner_user_id is null and user_id = auth.uid())
       or exists (
         select 1 from campaign_members cm
          where cm.user_id = auth.uid()
            and cm.party_member_id = member_id
       )
     );
  if not found then
    raise exception 'Access denied';
  end if;
  if not private.holds_unlock(member_id, 'disguise') then
    raise exception 'This character has nothing that changes its appearance' using errcode = '42501';
  end if;
  if not exists (select 1 from library_species where id = target_species)
     and not exists (select 1 from species where id::text = target_species) then
    raise exception 'No such species' using errcode = '22023';
  end if;
  update party_members set disguise_species_id = target_species where id = member_id;
end;
$$;

create function public.clear_disguise(member_id uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  update party_members
     set disguise_species_id = null,
         disguise_subrace    = null
   where id = member_id
     and (
       owner_user_id = auth.uid()
       or (owner_user_id is null and user_id = auth.uid())
       or exists (
         select 1 from campaign_members cm
          where cm.user_id = auth.uid()
            and cm.party_member_id = member_id
       )
     );
  if not found then
    raise exception 'Access denied';
  end if;
end;
$$;

revoke all on function public.set_disguise(uuid, text) from public, anon;
grant execute on function public.set_disguise(uuid, text) to authenticated, service_role;
revoke all on function public.clear_disguise(uuid) from public, anon;
grant execute on function public.clear_disguise(uuid) to authenticated, service_role;
