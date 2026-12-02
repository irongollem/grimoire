-- #1403: a magic item's spent charges come back on the rest its recharge names.
--
-- 1. Where does this fact live today? `items.recharge` / `library_items.recharge` say when and how many (structured since
--    20261202192839); `party_inventory.current_charges` holds what is left (null: full). Nothing ever used the first to
--    change the second: every charge came back only by the inventory panel's manual Recharge button.
-- 2. Why no new column or table: the rest that already gives back slots, uses and hit dice (`take_spellcasting_rest`)
--    now also recharges the items the character carries; nothing new is stored.
-- 3. What does it replace? Nothing; the manual Recharge button stays as the DM's override.
--
-- "At dawn" and "at dusk" come back on a long rest: the app has no dawn, and an adventuring day ends with a long rest
-- (the maintainer, 2 Dec 2026: "once per day" is once per long rest). A short-rest recharge comes back on either rest.
-- Dice are rolled here, on the server, and capped at the item's maximum; reaching the maximum stores null (full).

-- A whole number from dice ("1d6+1", "2d4-1") or a number ("3"). Anything else is 0.
create or replace function private.roll_dice(p text) returns integer
language plpgsql volatile
set search_path to ''
as $$
declare
  m text[];
  total integer := 0;
begin
  if p ~ '^\s*\d+\s*$' then return btrim(p)::integer; end if;
  m := regexp_match(p, '^\s*(\d+)d(\d+)\s*(?:([+-])\s*(\d+))?\s*$');
  if m is null then return 0; end if;
  for i in 1..least(m[1]::integer, 100) loop
    total := total + 1 + floor(random() * m[2]::integer)::integer;
  end loop;
  if m[3] = '+' then total := total + m[4]::integer; elsif m[3] = '-' then total := total - m[4]::integer; end if;
  return greatest(total, 0);
end;
$$;
revoke all on function private.roll_dice(text) from public;

-- What each carried item with spent charges gets back on this rest: [{ "id", "name", "regained", "left", "max" }], and the rows
-- updated. An item the character does not carry, one that is full, or one whose recharge another rest gives, is untouched.
create or replace function private.recharge_carried_items(p_member_id uuid, p_rest text) returns jsonb
language plpgsql volatile
set search_path to ''
as $$
declare
  r record;
  v_back integer;
  v_left integer;
  v_out jsonb := '[]'::jsonb;
begin
  for r in
    select pi.id, coalesce(i.name, li.name, pi.name) as name, pi.current_charges as had,
           coalesce(i.charges, li.charges) as max, coalesce(i.recharge, li.recharge) as recharge
      from public.party_inventory pi
      left join public.items i on i.id = pi.item_id
      left join public.library_items li on li.id = pi.library_item_id
     where pi.carried_by = p_member_id
       and pi.current_charges is not null
     for update of pi
  loop
    continue when r.max is null or jsonb_typeof(r.recharge) is distinct from 'object';
    continue when not (r.recharge ->> 'when' = 'short_rest'
                       or (p_rest = 'long' and r.recharge ->> 'when' in ('dawn', 'dusk', 'long_rest')));
    v_back := case when r.recharge ->> 'regain' = 'all' then r.max - r.had else private.roll_dice(r.recharge ->> 'regain') end;
    v_left := least(r.max, r.had + greatest(v_back, 0));
    update public.party_inventory set current_charges = case when v_left >= r.max then null else v_left end where id = r.id;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.name, 'regained', v_left - r.had, 'left', v_left, 'max', r.max));
  end loop;
  return v_out;
end;
$$;
revoke all on function private.recharge_carried_items(uuid, text) from public;

create or replace function public.take_spellcasting_rest(p_party_member_id uuid, p_rest text, p_hit_dice jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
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
    active_effects = private.effects_without(active_effects, case when p_rest = 'short' then array['short_rest'] else array['short_rest', 'long_rest'] end)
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

revoke all on function public.take_spellcasting_rest(uuid, text, jsonb) from public;
grant all on function public.take_spellcasting_rest(uuid, text, jsonb) to authenticated, service_role;
