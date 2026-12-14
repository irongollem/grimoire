-- A rest the DM calls, waiting for the hero to take it (#1437 t6).
--
-- 1. Where does this fact live today? Nowhere: no table or column records a rest that was called.
-- 2. Why this table? It describes one hero: a column on the row it describes, no new table.
-- 3. What does it replace? Nothing.
--
-- Read by the hero's sheet (the rest notice) and, later, by the player board's Hearth card (y3).
-- It is a notice: the sheet's own rest never needs it. Only a caller that is answering the call asks
-- `take_spellcasting_rest` to run "only if still called", so the player and the DM cannot both take it.
-- A copy of a character (`private.copy_party_member`) starts with no call.

alter table public.party_members add column rest_called text
  constraint party_members_rest_called_check check (rest_called in ('short', 'long'));
comment on column public.party_members.rest_called is
  'The rest the DM called that this character has not taken yet (#1437 t6). Set by the DM''s party bar, cleared by take_spellcasting_rest. Null is none.';

drop function public.take_spellcasting_rest(uuid, text, jsonb);

create function public.take_spellcasting_rest(p_party_member_id uuid, p_rest text, p_hit_dice jsonb DEFAULT '{}'::jsonb, p_only_if_called boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_member public.party_members%rowtype;
  v_resources jsonb := '{}'::jsonb;
  v_hit_dice integer;
  v_choices jsonb;
  v_ruleset text;
  v_sorcerer_level integer;
  v_slow_healing boolean;
  v_items jsonb;
begin
  if p_rest not in ('short', 'long') then raise exception 'Invalid rest type'; end if;
  select * into v_member from public.party_members where id = p_party_member_id for update;
  if not found then raise exception 'Party member not found'; end if;
  if not coalesce((v_member.owner_user_id = (select auth.uid()) or (v_member.owner_user_id is null and v_member.user_id = (select auth.uid()))
    or private.is_campaign_dm(v_member.campaign_id)
    or exists (select 1 from public.campaign_members cm
      where cm.user_id = (select auth.uid()) and cm.party_member_id = v_member.id)), false)
  then raise exception 'Access denied'; end if;

  -- Read under the row lock above, so of two people answering one call the second is refused.
  if p_only_if_called and v_member.rest_called is distinct from p_rest
  then raise exception 'That rest was already taken or cancelled'; end if;

  -- A long rest gives every slot back and ends the ones that were made; a short rest gives Pact Magic's back.
  if p_rest = 'long' then
    v_member.spell_slots_used := '{}'::jsonb;
    v_member.temporary_spell_slots := '{}'::jsonb;
  else
    v_member.spell_slots_used := coalesce((select jsonb_object_agg(u.key, u.value) from jsonb_each(v_member.spell_slots_used) u
                                            where u.key not like 'pact:%'), '{}'::jsonb);
  end if;

  -- A long rest gives every use back. A short rest gives a short-rest pool's back, and a long-rest pool its `short_rest_regain`
  -- (2024 Rage, Channel Divinity, Second Wind). The owner writes the column, so a value that is not a number counts as none.
  if p_rest = 'short' then
    select coalesce(jsonb_object_agg(r.key, jsonb_set(r.value, '{used}', to_jsonb(r.left_spent))), '{}'::jsonb) into v_resources
      from (select e.key, e.value, private.slot_count(e.value -> 'used') - private.slot_count(e.value -> 'short_rest_regain') as left_spent
              from jsonb_each(v_member.resources_used) e
             where e.value ->> 'rest' is distinct from 'short') r
     where r.left_spent > 0;
  end if;

  v_ruleset := private.party_member_ruleset(v_member.id);
  -- Slow Natural Healing (DMG): a long rest heals nothing by itself, and hit dice may be spent at its end as at a short one's.
  -- They are spent before the rest gives any back.
  v_slow_healing := exists (select 1 from public.campaign_rules r
                             where r.campaign_id = v_member.campaign_id and r.rule_key = 'slow_natural_healing' and r.enabled);
  if p_rest = 'short' or v_slow_healing then
    -- The dice rolled, by class row: {"<class row id>": 2}.
    if jsonb_typeof(p_hit_dice) is distinct from 'object' or exists (
      select 1 from jsonb_each(p_hit_dice) d
       where not exists (select 1 from public.character_classes cc
                          where cc.party_member_id = p_party_member_id and cc.id::text = d.key
                            and jsonb_typeof(d.value) = 'number' and (d.value #>> '{}')::numeric between 0 and cc.levels - cc.hit_dice_used)
    ) then raise exception 'Not that many hit dice left' using errcode = '22023'; end if;
    update public.character_classes cc set hit_dice_used = cc.hit_dice_used + private.slot_count(p_hit_dice -> cc.id::text)
     where cc.party_member_id = p_party_member_id and p_hit_dice ? cc.id::text;
  end if;
  if p_rest = 'long' and v_ruleset = '2024' then
    update public.character_classes set hit_dice_used = 0 where party_member_id = p_party_member_id and hit_dice_used > 0;
  elsif p_rest = 'long' then
    -- 2014: half the character's hit dice, at least one, the largest dice first.
    select greatest(1, sum(cc.levels) / 2)::integer into v_hit_dice from public.character_classes cc where cc.party_member_id = p_party_member_id;
    update public.character_classes cc set hit_dice_used = cc.hit_dice_used - back.n
      from (select o.id, least(o.hit_dice_used, greatest(0, v_hit_dice - (sum(o.hit_dice_used) over (order by d.hit_die desc nulls last, o.sort_order, o.id) - o.hit_dice_used))) as n
              from public.character_classes o
              left join lateral (select c.hit_die from public.system_classes c where o.class_definition_kind = 'system' and c.id = o.class_definition_id
                            union all
                            select c.hit_die from public.custom_classes c where o.class_definition_kind = 'custom' and c.id = o.class_definition_id) d on true
             where o.party_member_id = p_party_member_id) back
     where back.id = cc.id and back.n > 0;
  end if;

  v_choices := coalesce(v_member.class_choices, '{}'::jsonb);
  v_sorcerer_level := public.sorcerer_level(v_member);
  if v_ruleset = '2024' and v_sorcerer_level >= 5 then
    if p_rest = 'short' and coalesce((v_choices ->> 'sorcerous_restoration_used')::boolean, false) is not true then
      v_choices := jsonb_set(v_choices, '{sorcerous_restoration_available}', 'true'::jsonb, true);
    elsif p_rest = 'long' then
      v_choices := jsonb_set(jsonb_set(v_choices, '{sorcerous_restoration_available}', 'false'::jsonb, true),
        '{sorcerous_restoration_used}', 'false'::jsonb, true);
    end if;
  end if;

  -- Declarative state reset: `_turn`-suffixed keys are turn-scoped and never
  -- survive a long rest; a toggle (`<key>_active`: Rage, Innate Sorcery) lasts
  -- at most minutes, so no rest of an hour or more leaves one on; everything
  -- else resets per class_choice_rest_resets.
  select coalesce(jsonb_object_agg(kv.key,
    case when r.reset_action = 'set_false' or kv.key like '%\_active' escape '\'
         then 'false'::jsonb else kv.value end), '{}'::jsonb)
  into v_choices
  from jsonb_each(v_choices) kv
  left join public.class_choice_rest_resets r
    on r.choice_key = kv.key
   and (r.rest = p_rest or (p_rest = 'long' and r.rest = 'short'))
  where coalesce(r.reset_action, '') <> 'remove'
    and not (p_rest = 'long' and kv.key like '%\_turn' escape '\');

  update public.party_members set
    spell_slots_used = v_member.spell_slots_used,
    temporary_spell_slots = v_member.temporary_spell_slots,
    resources_used = v_resources,
    class_choices = v_choices,
    -- A long rest is a sleep, and concentration ends with it (and what it holds on others, by the trigger of #1394).
    concentration = case when p_rest = 'long' then null else concentration end,
    -- What a spell or the DM put on the character and a rest of this length outlasts.
    active_effects = private.effects_without(active_effects, case when p_rest = 'short' then array['short_rest'] else array['short_rest', 'long_rest'] end),
    -- A rest the DM called is taken by this one: a long rest answers either call, a short rest only a short one (#1437).
    rest_called = case when p_rest = 'long' or rest_called = 'short' then null else rest_called end
  where id = p_party_member_id;

  update public.character_spells set uses_remaining = uses_per_day
  where party_member_id = p_party_member_id and source_type <> 'class' and uses_per_day is not null
    and (resets_on = 'short_rest' or (p_rest = 'long' and resets_on = 'long_rest'));

  perform private.tick_trackers(p_party_member_id, p_rest);

  if p_rest = 'long' then
    -- Every rest surface opens the edition-defined preparation window as part
    -- of this transaction; it cannot be skipped by a second client request.
    perform public.open_spell_change_windows(p_party_member_id, 'long_rest');
  end if;

  -- The magic items the character carries get back what the rest gives them (#1403).
  v_items := private.recharge_carried_items(p_party_member_id, p_rest);

  return jsonb_build_object('spell_slots', public.spell_slots(v_member), 'resources_used', v_resources, 'class_choices', v_choices,
                            'items_recharged', v_items);
end;
$$;

revoke all on function public.take_spellcasting_rest(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.take_spellcasting_rest(uuid, text, jsonb, boolean) to authenticated, service_role;

-- A rest called on the original is not called on its copy.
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
            || jsonb_build_object('id', v_new_id, 'created_at', now(), 'updated_at', now(), 'rest_called', null)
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
