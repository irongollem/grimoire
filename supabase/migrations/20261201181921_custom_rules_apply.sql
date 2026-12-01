-- Custom rules apply (#911 wave 7).
--
-- A tracker's level held `TrackerEffect`s: words on the sheet that changed no number. They are the engine's own effects now
-- (`PassiveEffect`), and every surface that rolls reads them off the character, so a level's disadvantage, speed or exhaustion acts.
-- A rest ticks a tracker by what its `triggers` say; nothing did.
--
-- 1. Where does this fact live today? The levels and their effects on `rules.tracker`; a character's value in
--    `party_member_tracker_state`. Both stay. What applies to a character now is derived from the two, never stored.
-- 2. Why can no existing table hold it? Nothing new is stored.
-- 3. What does it replace? The display-only effect vocabulary, `triggers.itemTags` (read by nothing), and
--    `party_member_tracker_state.rule_key` (a built-in rule with a tracker, which there has never been: no row has one).

-- ── The levels' effects, in the engine's words ──────────────────────────────

create function pg_temp.abilities(p_scope text) returns jsonb language sql as $$
  select case when count(*) > 0 then jsonb_build_object('abilities', jsonb_agg(a)) else '{}'::jsonb end
    from (select lower(trim(s)) as a from regexp_split_to_table(coalesce(p_scope, ''), '[,;/ ]+') s) x
   where a in ('str', 'dex', 'con', 'int', 'wis', 'cha')
$$;
-- A number typed into the old editor, which took any: fractions, or nothing.
create function pg_temp.num(p jsonb) returns numeric language sql as $$
  select case when jsonb_typeof(p) = 'number' then (p #>> '{}')::numeric end
$$;
create function pg_temp.effect(e jsonb) returns jsonb language sql as $$
  select case e ->> 'type'
    when 'speed' then case when coalesce(pg_temp.num(e -> 'value'), 0) <> 0 then jsonb_build_object('kind', 'speed', 'mode', 'all', 'op', 'add',
      'value', jsonb_build_array(jsonb_build_object('kind', 'flat', 'value', -abs(pg_temp.num(e -> 'value'))))) end
    when 'disadvantage_checks' then jsonb_build_object('kind', 'd20_mode', 'mode', 'disadvantage', 'test', jsonb_build_object('roll', 'check') || pg_temp.abilities(e ->> 'scope'))
    when 'disadvantage_saves' then jsonb_build_object('kind', 'd20_mode', 'mode', 'disadvantage', 'test', jsonb_build_object('roll', 'save') || pg_temp.abilities(e ->> 'scope'))
    when 'exhaustion' then case when pg_temp.num(e -> 'value') between 1 and 6 then jsonb_build_object('kind', 'condition', 'name', 'Exhaustion', 'level', round(pg_temp.num(e -> 'value'))::int) end
    -- A save named no moment to roll it; a long rest is when a tracker of this kind is checked.
    when 'save' then case when lower(trim(e ->> 'ability')) in ('str', 'dex', 'con', 'int', 'wis', 'cha') then jsonb_build_object('kind', 'prompt_save', 'trigger', 'long_rest',
      'ability', lower(trim(e ->> 'ability')), 'on_fail', '[]'::jsonb,
      'dc', jsonb_build_array(jsonb_build_object('kind', 'flat', 'value', coalesce(round(pg_temp.num(e -> 'dcBase'))::int, 10)))
            || case when e -> 'dcAddTracker' = 'true'::jsonb then '[{"kind": "tracker"}]'::jsonb else '[]'::jsonb end) end
    when 'note' then case when nullif(trim(e ->> 'label'), '') is not null then jsonb_build_object('kind', 'note', 'text', e ->> 'label') end
  end
$$;
-- An effect with no number of its own, or one whose words said more than its kind, keeps the words as a note beside it.
create function pg_temp.effects(p jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(x.fx order by x.ord, x.sub), '[]'::jsonb) from (
    select e.ord, 0 as sub, pg_temp.effect(e.value) as fx from jsonb_array_elements(p) with ordinality e(value, ord)
    union all
    select e.ord, 1, jsonb_build_object('kind', 'note', 'text', e.value ->> 'label') from jsonb_array_elements(p) with ordinality e(value, ord)
     where e.value ->> 'type' <> 'note' and nullif(trim(e.value ->> 'label'), '') is not null) x
  where x.fx is not null
$$;

update public.rules r set tracker = jsonb_set(r.tracker, '{levels}', (
    select jsonb_agg(case when jsonb_typeof(l.value -> 'effects') = 'array' then jsonb_set(l.value, '{effects}', pg_temp.effects(l.value -> 'effects')) else l.value end order by l.ord)
      from jsonb_array_elements(r.tracker -> 'levels') with ordinality l(value, ord)))
 where jsonb_typeof(r.tracker -> 'levels') = 'array' and jsonb_array_length(r.tracker -> 'levels') > 0;
update public.rules r set tracker = r.tracker #- '{triggers,itemTags}' where r.tracker -> 'triggers' ? 'itemTags';

alter table public.party_member_tracker_state
  drop constraint tracker_state_source_check,
  drop constraint party_member_tracker_state_party_member_id_rule_key_key;
delete from public.party_member_tracker_state where rule_id is null;
alter table public.party_member_tracker_state drop column rule_key, alter column rule_id set not null;

-- The policies without the branch for a row that belongs to no rule.
drop policy party_member_tracker_state_select on public.party_member_tracker_state;
create policy party_member_tracker_state_select on public.party_member_tracker_state for select using (
  private.is_campaign_dm(campaign_id)
  or exists (select 1 from public.campaigns c where c.id = party_member_tracker_state.campaign_id and c.user_id = (select auth.uid()))
  or (exists (select 1 from public.campaign_members cm where cm.campaign_id = party_member_tracker_state.campaign_id and cm.user_id = (select auth.uid()))
      and exists (select 1 from public.rules r where r.id = party_member_tracker_state.rule_id and r.is_player_visible)));
drop policy party_member_tracker_state_insert on public.party_member_tracker_state;
create policy party_member_tracker_state_insert on public.party_member_tracker_state for insert with check (
  private.is_campaign_dm(campaign_id)
  or (exists (select 1 from public.campaign_members cm where cm.campaign_id = party_member_tracker_state.campaign_id
                 and cm.user_id = (select auth.uid()) and cm.party_member_id = party_member_tracker_state.party_member_id)
      and exists (select 1 from public.rules r where r.id = party_member_tracker_state.rule_id and r.is_player_visible)));
drop policy party_member_tracker_state_update on public.party_member_tracker_state;
create policy party_member_tracker_state_update on public.party_member_tracker_state for update using (
  private.is_campaign_dm(campaign_id)
  or (exists (select 1 from public.campaign_members cm where cm.campaign_id = party_member_tracker_state.campaign_id
                 and cm.user_id = (select auth.uid()) and cm.party_member_id = party_member_tracker_state.party_member_id)
      and exists (select 1 from public.rules r where r.id = party_member_tracker_state.rule_id and r.is_player_visible)))
  with check (
  private.is_campaign_dm(campaign_id)
  or (exists (select 1 from public.campaign_members cm where cm.campaign_id = party_member_tracker_state.campaign_id
                 and cm.user_id = (select auth.uid()) and cm.party_member_id = party_member_tracker_state.party_member_id)
      and exists (select 1 from public.rules r where r.id = party_member_tracker_state.rule_id and r.is_player_visible)));

-- ── What applies to a character ─────────────────────────────────────────────

-- A whole number out of a rule's JSON, which is the DM's to write: anything else is the given number, never an error that fails every read.
create function private.json_int(p_value jsonb, p_else integer) returns integer
    language sql immutable
    set search_path to ''
    as $$
  select case when jsonb_typeof(p_value) = 'number' then greatest(-100000, least(100000, trunc((p_value #>> '{}')::numeric)))::integer else p_else end;
$$;

-- A value kept between a tracker's ends; an end that is not a number holds nothing back.
create function private.tracker_clamp(p_tracker jsonb, p_value integer) returns integer
    language sql immutable
    set search_path to ''
    as $$
  select greatest(private.json_int(p_tracker -> 'min', null), least(private.json_int(p_tracker -> 'max', null), p_value));
$$;

-- A tracker's value for a character with no saved state: where it starts, else its lowest (the browser's trackerInitialValue).
create function private.tracker_start(p_tracker jsonb) returns integer
    language sql immutable
    set search_path to ''
    as $$
  select private.tracker_clamp(p_tracker, private.json_int(p_tracker -> 'start', private.json_int(p_tracker -> 'min', 0)));
$$;

-- The level a value stands at: the highest threshold it reaches. A threshold is a number, or an ability whose modifier is it.
create function private.tracker_level(p_tracker jsonb, p_value integer, p_member public.party_members) returns jsonb
    language sql stable
    set search_path to ''
    as $$
  select l.value
    from jsonb_array_elements(private.as_array(p_tracker -> 'levels')) l(value),
         lateral (select case
             when jsonb_typeof(l.value -> 'value') = 'number' then (l.value ->> 'value')::numeric
             else floor((case l.value ->> 'value' when 'STR' then p_member.str when 'DEX' then p_member.dex when 'CON' then p_member.con
                           when 'INT' then p_member."int" when 'WIS' then p_member.wis when 'CHA' then p_member.cha end - 10) / 2.0) end as threshold) t
   where t.threshold <= p_value
   order by t.threshold desc limit 1;
$$;

-- The effects without the words a DM wrote about them, inside a save's failure too.
create function private.without_notes(p_effects jsonb) returns jsonb
    language plpgsql immutable
    set search_path to ''
    as $$
begin
  return coalesce((
    select jsonb_agg(case when jsonb_typeof(e.value -> 'on_fail') = 'array'
                          then jsonb_set(e.value, '{on_fail}', private.without_notes(e.value -> 'on_fail')) else e.value end order by e.ord)
      from jsonb_array_elements(private.as_array(p_effects)) with ordinality e(value, ord)
     where e.value ->> 'kind' is distinct from 'note'), '[]'::jsonb);
end;
$$;

-- The effects of every tracker of the character's table, at the value the character has. A definer, because a rule the DM keeps hidden
-- applies to the player's rolls all the same: without its name and its notes, and without its value unless a number is made from it. Asked only about a character the caller can read (below).
create function private.member_rule_effects(p_member_id uuid) returns jsonb
    language sql stable security definer
    set search_path to ''
    as $$
  select coalesce(jsonb_agg(jsonb_build_object('rule_id', r.id,
           'value', case when r.is_player_visible or fx.effects::text like '%"tracker"%' then v.value end,
           'label', case when r.is_player_visible then r.title || ': ' || (lv.level ->> 'label') end, 'effects', fx.effects)
         order by r.title, r.id), '[]'::jsonb)
    from public.party_members pm
    join public.rules r on r.campaign_id = pm.campaign_id and r.tracker ->> 'type' = 'level'
    left join public.party_member_tracker_state s on s.party_member_id = pm.id and s.rule_id = r.id
    cross join lateral (select coalesce(s.value, private.tracker_start(r.tracker)) as value) v
    cross join lateral (select private.tracker_level(r.tracker, v.value, pm) as level) lv
    cross join lateral (select nullif(case when r.is_player_visible then private.as_array(lv.level -> 'effects')
                                           else private.without_notes(lv.level -> 'effects') end, '[]'::jsonb) as effects) fx
   where pm.id = p_member_id and fx.effects is not null;
$$;

create function public.rule_effects(p public.party_members) returns jsonb
    language sql stable
    set search_path to ''
    as $$
  select private.member_rule_effects(pm.id) from public.party_members pm where pm.id = p.id;
$$;
comment on function public.rule_effects(public.party_members) is 'What the custom rules of its table do to a character now: [{rule_id, label (null when the DM keeps the rule hidden), value, effects}]. Served by PostgREST as the computed field `rule_effects`.';

revoke execute on function private.json_int(jsonb, integer), private.tracker_clamp(jsonb, integer), private.without_notes(jsonb), private.tracker_start(jsonb), private.tracker_level(jsonb, integer, public.party_members), private.member_rule_effects(uuid) from public, anon;
grant execute on function private.member_rule_effects(uuid) to authenticated, service_role;
revoke execute on function public.rule_effects(public.party_members) from public, anon;
grant execute on function public.rule_effects(public.party_members) to authenticated, service_role;

-- ── A rest ticks ────────────────────────────────────────────────────────────

create function private.tick_trackers(p_member_id uuid, p_rest text) returns void
    language sql
    set search_path to ''
    as $$
  insert into public.party_member_tracker_state (party_member_id, campaign_id, rule_id, value)
  select pm.id, pm.campaign_id, r.id, private.tracker_clamp(r.tracker, private.tracker_start(r.tracker) + t.delta)
    from public.party_members pm
    join public.rules r on r.campaign_id = pm.campaign_id
    cross join lateral (select private.json_int(r.tracker -> 'triggers' -> k.key, 0) as delta
                          from (select case p_rest when 'long' then 'onLongRest' else 'onShortRest' end as key) k) t
   where pm.id = p_member_id and t.delta <> 0
  on conflict (party_member_id, rule_id) do update set value = (
    select private.tracker_clamp(r.tracker, party_member_tracker_state.value
             + private.json_int(r.tracker -> 'triggers' -> (case p_rest when 'long' then 'onLongRest' else 'onShortRest' end), 0))
      from public.rules r where r.id = excluded.rule_id);
$$;
revoke execute on function private.tick_trackers(uuid, text) from public, anon, authenticated;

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
  if p_rest = 'short' then
    -- The dice rolled, by class row: {"<class row id>": 2}.
    if jsonb_typeof(p_hit_dice) is distinct from 'object' or exists (
      select 1 from jsonb_each(p_hit_dice) d
       where not exists (select 1 from public.character_classes cc
                          where cc.party_member_id = p_party_member_id and cc.id::text = d.key
                            and jsonb_typeof(d.value) = 'number' and (d.value #>> '{}')::numeric between 0 and cc.levels - cc.hit_dice_used)
    ) then raise exception 'Not that many hit dice left' using errcode = '22023'; end if;
    update public.character_classes cc set hit_dice_used = cc.hit_dice_used + private.slot_count(p_hit_dice -> cc.id::text)
     where cc.party_member_id = p_party_member_id and p_hit_dice ? cc.id::text;
  elsif v_ruleset = '2024' then
    update public.character_classes set hit_dice_used = 0 where party_member_id = p_party_member_id and hit_dice_used > 0;
  else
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
    class_choices = v_choices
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

  return jsonb_build_object('spell_slots', public.spell_slots(v_member), 'resources_used', v_resources, 'class_choices', v_choices);
end;
$$;
