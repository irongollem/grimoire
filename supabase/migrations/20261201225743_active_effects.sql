-- #911 wave 10: what lasts on a character: a spell cast on it, or something its DM put there.
--
--   Where does this fact live today? Nowhere that acts. A spell cast outside a fight changed no number, a disguise by a
--   spell or an item could not be taken at all, and Innate Sorcery hand-rolled its own expiry.
--   Why no table: it is state of one character that its own row already holds the kin of (conditions, concentration,
--   wildshape_state), read and written with it, and gone with it. What a spell does while it lasts is the spell's own
--   (`while_active`), copied onto the character when it is cast: a snapshot, so a later edit of the spell does not change
--   what is already on somebody.
--   What it replaces: nothing is stored twice. It is served through rule_effects, the one list every roll already reads.
--
-- It ends by itself where the app can know: with the caster's concentration, at a rest long enough to outlast it, or when
-- somebody ends it. No clock: an hour at the table is not an hour on the wall.

-- ── What a spell does while it lasts ──────────────────────────────────────────

alter table public.spells add column while_active jsonb not null default '[]'::jsonb
  constraint spells_while_active_array check (jsonb_typeof(while_active) = 'array');
alter table public.library_spells add column while_active jsonb not null default '[]'::jsonb
  constraint library_spells_while_active_array check (jsonb_typeof(while_active) = 'array');
comment on column public.spells.while_active is 'PassiveEffect[] the spell puts on its target for as long as it lasts. Empty: nothing the rules can do.';
comment on column public.library_spells.while_active is 'PassiveEffect[] the spell puts on its target for as long as it lasts. Empty: nothing the rules can do.';

-- The first ones, exact in both editions' words; #1305 reads the rest.
update public.library_spells set while_active = v.fx::jsonb
  from (values
    ('srd_srd_longstrider', '[{"kind":"speed","mode":"walk","op":"add","value":[{"kind":"flat","value":10}]}]'),
    ('srd_srd_2024_longstrider', '[{"kind":"speed","mode":"all","op":"add","value":[{"kind":"flat","value":10}]}]'),
    ('srd_srd_darkvision', '[{"kind":"sense","sense":"darkvision","feet":60}]'),
    ('srd_srd_2024_darkvision', '[{"kind":"sense","sense":"darkvision","feet":150}]'),
    ('srd_srd_barkskin', '[{"kind":"ac_floor","value":16}]'),
    ('srd_srd_2024_barkskin', '[{"kind":"ac_floor","value":17}]'),
    ('srd_srd_fly', '[{"kind":"speed","mode":"fly","op":"add","value":[{"kind":"flat","value":60}]}]'),
    ('srd_srd_2024_fly', '[{"kind":"speed","mode":"fly","op":"add","value":[{"kind":"flat","value":60}]}]'),
    ('srd_srd_spider_climb', '[{"kind":"speed","mode":"climb","op":"as_walk","value":[]}]'),
    ('srd_srd_2024_spider_climb', '[{"kind":"speed","mode":"climb","op":"as_walk","value":[]}]'),
    ('srd_srd_protection_from_poison', '[{"kind":"defense","level":"resistance","damage_types":["poison"]}]'),
    ('srd_srd_2024_protection_from_poison', '[{"kind":"defense","level":"resistance","damage_types":["poison"]}]'),
    ('srd_srd_disguise_self', '[{"kind":"unlocks","system":"disguise"}]'),
    ('srd_srd_2024_disguise_self', '[{"kind":"unlocks","system":"disguise"}]'),
    ('srd_srd_alter_self', '[{"kind":"unlocks","system":"disguise"}]'),
    ('srd_srd_2024_alter_self', '[{"kind":"unlocks","system":"disguise"}]')
  ) as v(id, fx)
 where library_spells.id = v.id;

-- ── What lasts on a character ─────────────────────────────────────────────────

create function private.is_active_effects(p jsonb) returns boolean
language sql immutable set search_path to '' as $$
  select coalesce(jsonb_typeof(p) = 'array' and jsonb_array_length(p) <= 40 and not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) e
     where not coalesce(jsonb_typeof(e) = 'object'
       and e ->> 'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       and length(btrim(e ->> 'label')) between 1 and 200
       and jsonb_typeof(e -> 'effects') = 'array'
       and e ->> 'ends' in ('concentration', 'short_rest', 'long_rest', 'dismissed'), false)), false);
$$;
revoke all on function private.is_active_effects(jsonb) from public;
grant execute on function private.is_active_effects(jsonb) to authenticated, anon, service_role;

alter table public.party_members add column active_effects jsonb not null default '[]'::jsonb
  constraint party_members_active_effects_shape check (private.is_active_effects(active_effects));
comment on column public.party_members.active_effects is
  'What lasts on the character now: [{id, label, spell_id, by_member, ends: concentration | short_rest | long_rest | dismissed, effects: PassiveEffect[]}]. `effects` is the spell''s while_active as it was when cast. Served to every roll through rule_effects.';

create function private.effects_without(p jsonb, p_ends text[]) returns jsonb
language sql immutable set search_path to '' as $$
  select coalesce(jsonb_agg(e.entry order by e.n), '[]'::jsonb)
    from jsonb_array_elements(p) with ordinality as e(entry, n)
   where not (e.entry ->> 'ends' = any (p_ends));
$$;
revoke all on function private.effects_without(jsonb, text[]) from public;

-- A character that has just been made, copied or restored has nothing on it.
create function private.new_member_holds_no_effects() returns trigger
language plpgsql set search_path to '' as $$
begin
  new.active_effects := '[]'::jsonb;
  return new;
end;
$$;
revoke all on function private.new_member_holds_no_effects() from public;
create trigger party_members_start_without_effects before insert on public.party_members
  for each row execute procedure private.new_member_holds_no_effects();

-- ── Putting one on, and ending it ─────────────────────────────────────────────

-- Whether the caller plays this character now (its owner, its caretaker, its seat) or runs its table. Total.
create function private.plays_or_runs(p_member_id uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((
    select pm.owner_user_id = (select auth.uid())
        or (pm.owner_user_id is null and pm.user_id = (select auth.uid()))
        or private.is_campaign_dm(pm.campaign_id)
        or exists (select 1 from public.campaign_members cm where cm.user_id = (select auth.uid()) and cm.party_member_id = pm.id)
      from public.party_members pm where pm.id = p_member_id), false);
$$;
revoke all on function private.plays_or_runs(uuid) from public;
grant execute on function private.plays_or_runs(uuid) to authenticated, service_role;

-- A spell a character has cast, put on a character of its table. One of a spell at a time: casting it again replaces it.
create function public.put_spell_effect(p_caster_id uuid, p_spell_id text, p_target_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  v_caster public.party_members%rowtype;
  v_target public.party_members%rowtype;
  v_name text;
  v_duration text;
  v_concentration boolean;
  v_effects jsonb;
  v_hours integer;
  v_entry jsonb;
begin
  if not private.plays_or_runs(p_caster_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select * into v_caster from public.party_members where id = p_caster_id;
  select * into v_target from public.party_members where id = p_target_id for update;
  -- At its table, or, for a character in no campaign, one the caller plays too: two characters in no campaign are not at one table.
  if not found or v_target.campaign_id is distinct from v_caster.campaign_id
     or (v_caster.campaign_id is null and not private.plays_or_runs(p_target_id)) then
    raise exception 'That character is not at this table' using errcode = '42501';
  end if;
  -- What a spell's duration says is its custom text where it has one ("Special" with the words beside it).
  select s.name, coalesce(nullif(btrim(s.duration_custom), ''), s.duration), s.concentration, s.while_active into v_name, v_duration, v_concentration, v_effects
    from public.library_spells s where s.id = p_spell_id;
  if not found then
    select s.name, coalesce(nullif(btrim(s.duration_custom), ''), s.duration), s.concentration, s.while_active into v_name, v_duration, v_concentration, v_effects
      from public.spells s
     where s.id = private.try_uuid(p_spell_id)
       and (s.user_id in (v_caster.user_id, v_caster.owner_user_id) or s.campaign_id = v_caster.campaign_id);
  end if;
  if v_name is null or coalesce(v_effects, '[]'::jsonb) = '[]'::jsonb then
    raise exception 'This spell puts nothing on anybody that the rules can apply' using errcode = '22023';
  end if;
  if v_concentration and (v_caster.concentration ->> 'spellId') is distinct from p_spell_id then
    raise exception 'This spell lasts while its caster concentrates on it' using errcode = '22023';
  end if;
  v_hours := (regexp_match(v_duration, '([0-9]+)\s*hour', 'i'))[1]::integer;
  v_entry := jsonb_build_object(
    'id', gen_random_uuid(), 'label', v_name, 'spell_id', p_spell_id, 'by_member', p_caster_id,
    'ends', case when v_concentration then 'concentration'
                 when v_duration ~* '(day|dispelled|permanent)' then 'dismissed'
                 when v_hours > 8 then 'dismissed'
                 when v_hours > 1 then 'long_rest' else 'short_rest' end,
    'effects', v_effects);
  update public.party_members pm
     set active_effects = coalesce((select jsonb_agg(e.entry order by e.n)
                                      from jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
                                     where e.entry ->> 'spell_id' is distinct from p_spell_id), '[]'::jsonb) || v_entry
   where pm.id = p_target_id;
  return v_entry;
end;
$$;
revoke all on function public.put_spell_effect(uuid, text, uuid) from public, anon;
grant execute on function public.put_spell_effect(uuid, text, uuid) to authenticated, service_role;

-- Ended by whoever plays the character it is on, whoever plays the one that cast it, or the DM.
create function public.end_active_effect(p_member_id uuid, p_effect_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare
  v_entry jsonb;
begin
  select e.entry into v_entry
    from public.party_members pm, jsonb_array_elements(pm.active_effects) as e(entry)
   where pm.id = p_member_id and e.entry ->> 'id' = p_effect_id::text;
  if not private.plays_or_runs(p_member_id) and not private.plays_or_runs(private.try_uuid(v_entry ->> 'by_member')) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  update public.party_members pm
     set active_effects = coalesce((select jsonb_agg(e.entry order by e.n)
                                      from jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
                                     where e.entry ->> 'id' <> p_effect_id::text), '[]'::jsonb)
   where pm.id = p_member_id;
end;
$$;
revoke all on function public.end_active_effect(uuid, uuid) from public, anon;
grant execute on function public.end_active_effect(uuid, uuid) to authenticated, service_role;

-- A caster who stops concentrating, turns to another spell or casts the same one again ends what the old cast put on anybody.
create function private.concentration_ends_effects() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  update public.party_members pm
     set active_effects = coalesce((select jsonb_agg(e.entry order by e.n)
                                      from jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
                                     where not (e.entry ->> 'ends' = 'concentration' and e.entry ->> 'by_member' = new.id::text
                                                and e.entry ->> 'spell_id' = old.concentration ->> 'spellId')), '[]'::jsonb)
   where pm.campaign_id is not distinct from new.campaign_id
     and pm.active_effects @> jsonb_build_array(jsonb_build_object('ends', 'concentration', 'by_member', new.id::text));
  return null;
end;
$$;
revoke all on function private.concentration_ends_effects() from public;
create trigger party_members_concentration_ends_effects after update of concentration on public.party_members
  for each row when ((old.concentration ->> 'spellId') is not null
                     and ((old.concentration ->> 'spellId') is distinct from (new.concentration ->> 'spellId')
                          or (old.concentration ->> 'castAt') is distinct from (new.concentration ->> 'castAt')))
  execute procedure private.concentration_ends_effects();

-- ── The readers ───────────────────────────────────────────────────────────────

create function private.table_rule_effects(p_member_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
revoke all on function private.table_rule_effects(uuid) from public;

create or replace function private.member_rule_effects(p_member_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  -- The custom rules first, then what lasts on the character (a spell, its DM): one list, so every roll that reads the rules reads both.
  select private.table_rule_effects(p_member_id) || coalesce((
    select jsonb_agg(jsonb_build_object('rule_id', e.entry ->> 'id', 'value', null, 'label', e.entry ->> 'label', 'effects', e.entry -> 'effects') order by e.n)
      from public.party_members pm, jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
     where pm.id = p_member_id and private.as_array(e.entry -> 'effects') <> '[]'::jsonb), '[]'::jsonb);
$$;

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
    class_choices = v_choices,
    -- A long rest is a sleep, and concentration ends with it (and what it holds on others, by the trigger above).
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

  return jsonb_build_object('spell_slots', public.spell_slots(v_member), 'resources_used', v_resources, 'class_choices', v_choices);
end;
$$;

create or replace function private.guard_caretaker_party_member_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
declare
  v_new     jsonb;
  v_old     jsonb;
  v_changed text[];
begin
  if current_user not in ('authenticated', 'anon') or not private.plays_for_another(old.id) then
    return new;
  end if;

  v_new := to_jsonb(new);
  v_old := to_jsonb(old);
  select array_agg(k order by k) into v_changed
    from jsonb_object_keys(v_new) k
   where v_new -> k is distinct from v_old -> k
     and k <> all (array[
       'current_hp', 'temp_hp', 'current_initiative', 'conditions', 'inspiration',
       'death_save_successes', 'death_save_failures', 'coins',
       'spell_slots_used', 'temporary_spell_slots', 'resources_used', 'class_choices',
       'concentration', 'wildshape_state', 'wildshapes_used', 'active_effects',
       'disguise_species_id', 'disguise_subrace', 'updated_at'
     ]);
  if v_changed is not null then
    raise exception 'A character you are looking after stays as its player built it (%)',
      array_to_string(v_changed, ', ')
      using errcode = '42501';
  end if;

  if new.class_choices is distinct from old.class_choices and exists (
    select 1
      from (select jsonb_object_keys(coalesce(new.class_choices, '{}'::jsonb)) as k
            union
            select jsonb_object_keys(coalesce(old.class_choices, '{}'::jsonb))) keys
     where new.class_choices -> keys.k is distinct from old.class_choices -> keys.k
       and keys.k !~ '_active$'
       and keys.k <> 'innate_sorcery_expires_at'
  ) then
    raise exception 'A character you are looking after keeps the choices its player made'
      using errcode = '42501';
  end if;

  return new;
end;
$_$;

-- Whether anything a character holds unlocks `p_system`: a feature, what lasts on it, or an item it wears (and is attuned to,
-- where the effect asks for that). Total: false, never NULL.
create or replace function private.holds_unlock(p_member_id uuid, p_system text) returns boolean
language sql stable security definer set search_path to '' as $$
  with wanted as (select jsonb_build_array(jsonb_build_object('kind', 'unlocks', 'system', p_system)) as fx)
  select coalesce(
    exists (select 1 from private.character_features(p_member_id) held
              join public.class_features f on f.id = held.feature_id, wanted
             where f.mechanics -> 'passive' @> wanted.fx)
    or exists (select 1 from public.party_members pm, jsonb_array_elements(pm.active_effects) as e(entry), wanted
                where pm.id = p_member_id and e.entry -> 'effects' @> wanted.fx)
    or exists (select 1 from public.party_inventory inv
                 left join public.items i on i.id = inv.item_id
                 left join public.library_items li on li.id = inv.library_item_id
                 cross join lateral jsonb_array_elements(private.as_array(coalesce(i.mechanics, li.mechanics) -> 'passive')) as p(effect)
                where inv.carried_by = p_member_id and inv.is_equipped
                  and p.effect ->> 'kind' = 'unlocks' and p.effect ->> 'system' = p_system
                  and (inv.is_attuned or not coalesce((p.effect #>> '{when,attuned}')::boolean, false))),
    false);
$$;

-- ── A disguise lasts as long as what gives it ─────────────────────────────────

create function private.drop_unheld_disguise(p_member_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  update public.party_members set disguise_species_id = null, disguise_subrace = null
   where id = p_member_id and disguise_species_id is not null and not private.holds_unlock(p_member_id, 'disguise');
end;
$$;
revoke all on function private.drop_unheld_disguise(uuid) from public;

create function private.member_drops_unheld_disguise() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform private.drop_unheld_disguise(new.id);
  return null;
end;
$$;
revoke all on function private.member_drops_unheld_disguise() from public;
create trigger party_members_drop_unheld_disguise after update of active_effects, species_id, subrace, class_choices on public.party_members
  for each row when (new.disguise_species_id is not null)
  execute procedure private.member_drops_unheld_disguise();

create function private.worn_item_drops_unheld_disguise() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform private.drop_unheld_disguise(old.carried_by);
  return null;
end;
$$;
revoke all on function private.worn_item_drops_unheld_disguise() from public;
create trigger party_inventory_drop_unheld_disguise after delete or update of is_equipped, is_attuned, carried_by on public.party_inventory
  for each row when (old.carried_by is not null and old.is_equipped)
  execute procedure private.worn_item_drops_unheld_disguise();

-- The Hat of Disguise is worn and attuned.
update public.library_items li
   set mechanics = jsonb_set(li.mechanics, '{passive}', private.as_array(li.mechanics -> 'passive')
         || '[{"kind":"unlocks","system":"disguise","when":{"attuned":true}}]'::jsonb)
 where li.name = 'Hat of Disguise' and not coalesce(li.mechanics -> 'passive' @> '[{"kind":"unlocks","system":"disguise"}]', false);
