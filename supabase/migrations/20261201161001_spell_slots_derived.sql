-- Spell slots: a character stores what is spent, and the maxima are worked out (#1323 step one, #1292).
--
-- `party_members.spell_slots` held `{level, max, used, pool}`. Only `used` is state: the maximum follows from the class rows, and
-- storing it meant creation, level-up, de-level, a subclass swap and the sheet's own form each had to write it, so it drifted. In
-- production two level 3 casters still held their level 1 slots, and a Warlock's slots sat in the Spellcasting pool, where a short
-- rest does not return them.
--
-- 1. Where does this fact live today? The maxima: in the class and subclass definitions' slot tables and the class rows' levels.
--    What is spent: in the array this drops.
-- 2. Why can no existing table hold it? It stays on `party_members`; the new columns replace the array. `spell_slots_used` is how
--    many are spent, by "pool:level". `temporary_spell_slots` is how many slots were MADE, by level (Flexible Casting), which nothing
--    derives.
-- 3. What does it replace? `party_members.spell_slots`, dropped here. `public.spell_slots(party_members)` answers the same shape as
--    a computed field (as `level` does), so a reader asks for `spell_slots` by name.
--
-- The maxima also follow the book where the browser's copy did not: a class casts with its own table until a SECOND class casts
-- (a 2014 Paladin 5 / Fighter 2 keeps 4 and 2, it had 3), a homebrew class counts in a multiclass, and a class's share is read from
-- its own table instead of its name.

alter table public.party_members
  add column spell_slots_used jsonb not null default '{}'::jsonb,
  add column temporary_spell_slots jsonb not null default '{}'::jsonb;

-- A slot stored as temporary was made; its maximum is how many. Anything else keeps only what is spent.
update public.party_members pm set
  spell_slots_used = coalesce((
    select jsonb_object_agg(coalesce(s ->> 'pool', 'spellcasting') || ':' || (s ->> 'level'), (s ->> 'used')::int)
      from jsonb_array_elements(pm.spell_slots) s
     where coalesce((s ->> 'used')::int, 0) > 0 and coalesce(s ->> 'pool', 'spellcasting') in ('spellcasting', 'pact', 'temporary')), '{}'::jsonb),
  temporary_spell_slots = coalesce((
    select jsonb_object_agg(s ->> 'level', (s ->> 'max')::int)
      from jsonb_array_elements(pm.spell_slots) s
     where s ->> 'pool' = 'temporary' and coalesce((s ->> 'max')::int, 0) > 0), '{}'::jsonb)
 where pm.spell_slots <> '[]'::jsonb;

alter table public.party_members drop column spell_slots;

alter table public.party_members
  add constraint party_members_spell_slots_used_object check (jsonb_typeof(spell_slots_used) = 'object'),
  add constraint party_members_temporary_spell_slots_object check (jsonb_typeof(temporary_spell_slots) = 'object');

comment on column public.party_members.spell_slots_used is 'Spell slots spent, by "pool:level" ("spellcasting:1", "pact:3", "temporary:2"). The maxima are derived: public.spell_slots.';
comment on column public.party_members.temporary_spell_slots is 'Spell slots made until the next long rest (Flexible Casting), by slot level.';

-- A count the owner could have written by hand: anything that is not a number is none, never an error that fails every read.
create function private.slot_count(p_value jsonb) returns integer
    language sql immutable
    set search_path to ''
    as $$
  select case when jsonb_typeof(p_value) = 'number' then greatest(0, least(99, floor((p_value #>> '{}')::numeric)))::integer else 0 end;
$$;

-- A homebrew table is its author's JSON: anything that is not a list has no entries, never an error that fails every read.
create function private.as_array(p_value jsonb) returns jsonb
    language sql immutable
    set search_path to ''
    as $$
  select case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end;
$$;

-- The slots a set of class rows gives: [{class_definition_kind, class_definition_id, subclass_definition_id, levels}].
--
-- A row casts from its class's table, or from its subclass's when the class casts nothing (Eldritch Knight). Pact Magic (a class whose
-- slots come back on a short rest) is its own pool, always its own table. One class with Spellcasting uses its own table; two or more
-- add up their shares and read the multiclass table (PHB 2014 p. 164, PHB 2024 p. 44). A share is the class's own: a table that reaches
-- past level 5 slots is a full caster, one that reaches level 5 a half caster (rounded up when it has a slot at class level 1: the
-- Artificer, and the 2024 Paladin and Ranger; down otherwise), anything lower a third caster.
--
-- A definer because a definition may belong to somebody whose homebrew the reader of the character cannot read. It takes rows, never a
-- character, and lives in `private`: what it may be asked about is decided by its callers, which read the rows under RLS.
create function private.spell_slot_maxima(p_rows jsonb) returns table(pool text, level integer, max integer)
    language sql stable security definer
    set search_path to ''
    as $$
  with held as (
    select least(greatest(r.levels, 1), 20) as lv,
           case when sub.spellcasting is not null then sub.spellcasting -> 'spell_slots' else def.spell_slots end as slots,
           case when sub.spellcasting is null and def.slot_recovery = 'short' then 'pact' else 'spellcasting' end as pool
      from jsonb_to_recordset(p_rows) as r(class_definition_kind text, class_definition_id uuid, subclass_definition_id uuid, levels integer)
      join lateral (
        select c.spell_slots, c.slot_recovery, c.caster_type from public.system_classes c
         where r.class_definition_kind = 'system' and c.id = r.class_definition_id
        union all
        select c.spell_slots, c.slot_recovery, c.caster_type from public.custom_classes c
         where r.class_definition_kind = 'custom' and c.id = r.class_definition_id) def on true
      left join lateral (
        select s.spellcasting from public.custom_subclasses s
         where s.id = r.subclass_definition_id and s.spellcasting is not null and def.caster_type = 'none') sub on true
     where r.levels > 0
  ), cells as (
    select h.lv, h.pool, h.slots, c.ord::integer as level, private.slot_count(c.value) as max
      from held h,
           lateral jsonb_array_elements(private.as_array(h.slots -> (h.lv - 1)))
             with ordinality as c(value, ord)
     where c.ord <= 9
  ), casting as (
    -- Only a row that has a slot at its level casts yet (a 2014 Paladin 1 does not).
    select h.lv, (select max(g.ord) from jsonb_array_elements(private.as_array(h.slots)) line(value), jsonb_array_elements(private.as_array(line.value)) with ordinality g(value, ord)
                   where private.slot_count(g.value) > 0) as reaches,
           exists (select 1 from jsonb_array_elements(private.as_array(h.slots -> 0)) f(value) where private.slot_count(f.value) > 0) as from_first
      from held h
     where h.pool = 'spellcasting'
       and exists (select 1 from jsonb_array_elements(private.as_array(h.slots -> (h.lv - 1))) f(value)
                    where private.slot_count(f.value) > 0)
  ), combined as (
    select least(20, sum(case when c.reaches > 5 then c.lv
                              when c.reaches = 5 and c.from_first then ceil(c.lv / 2.0)
                              when c.reaches = 5 then floor(c.lv / 2.0)
                              else floor(c.lv / 3.0) end))::integer as lv
      from casting c
    having count(*) > 1
  )
  select 'pact', cells.level, sum(cells.max)::integer from cells where cells.pool = 'pact' and cells.max > 0 group by cells.level
  union all
  select 'spellcasting', cells.level, cells.max from cells
   where cells.pool = 'spellcasting' and cells.max > 0 and not exists (select 1 from combined)
  union all
  select 'spellcasting', c.ord::integer, private.slot_count(c.value)
    from combined,
         lateral jsonb_array_elements('[[2],[3],[4,2],[4,3],[4,3,2],[4,3,3],[4,3,3,1],[4,3,3,2],[4,3,3,3,1],[4,3,3,3,2],[4,3,3,3,2,1],[4,3,3,3,2,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]]'::jsonb -> (combined.lv - 1))
           with ordinality as c(value, ord)
   where combined.lv > 0;
$$;

-- The slots a set of class rows gives, as the sheet reads them, with nothing spent.
create function private.spell_slots_of(p_rows jsonb, p_used jsonb, p_temporary jsonb) returns jsonb
    language sql stable
    set search_path to ''
    as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'level', s.level, 'max', s.max, 'pool', s.pool,
           'used', least(s.max, private.slot_count(p_used -> (s.pool || ':' || s.level))),
           'recovery', case s.pool when 'pact' then 'short' when 'temporary' then 'none' else 'long' end)
         order by array_position(array['spellcasting', 'pact', 'temporary'], s.pool), s.level), '[]'::jsonb)
    from (select m.pool, m.level, m.max from private.spell_slot_maxima(p_rows) m
          union all
          select 'temporary', t.key::integer, private.slot_count(t.value)
            from jsonb_each(p_temporary) t where t.key ~ '^[1-9]$' and private.slot_count(t.value) > 0) s;
$$;

-- The character's slots, served by PostgREST as the computed field `spell_slots`, so a query must name it (`select=*,spell_slots`).
create function public.spell_slots(p public.party_members) returns jsonb
    language sql stable
    set search_path to ''
    as $$
  select private.spell_slots_of(
    coalesce((select jsonb_agg(jsonb_build_object('class_definition_kind', cc.class_definition_kind, 'class_definition_id', cc.class_definition_id,
                                                  'subclass_definition_id', cc.subclass_definition_id, 'levels', cc.levels))
                from public.character_classes cc where cc.party_member_id = p.id), '[]'::jsonb),
    p.spell_slots_used, p.temporary_spell_slots);
$$;
comment on function public.spell_slots(public.party_members) is 'A character''s spell slots ({level, max, used, pool, recovery}): maxima from its class rows, what is spent from the row. Served by PostgREST as the computed field `spell_slots`.';

-- What a level-up changes in the slots, for the wizard: the class rows as they are, and with the level taken.
create function public.level_up_spell_slots(p_member_id uuid, p_new_class_level integer, p_definition_kind text, p_definition_id uuid, p_subclass_definition_id uuid default null)
    returns jsonb
    language sql stable
    set search_path to ''
    as $$
  with held as (
    select cc.class_definition_kind, cc.class_definition_id, cc.subclass_definition_id, cc.levels
      from public.character_classes cc where cc.party_member_id = p_member_id
  ), after as (
    select * from held where held.class_definition_id <> p_definition_id
    union all
    select p_definition_kind, p_definition_id, p_subclass_definition_id, p_new_class_level
  )
  select jsonb_build_object(
    'before', private.spell_slots_of(coalesce((select jsonb_agg(to_jsonb(h)) from held h), '[]'::jsonb), '{}'::jsonb, '{}'::jsonb),
    'after', private.spell_slots_of((select jsonb_agg(to_jsonb(a)) from after a), '{}'::jsonb, '{}'::jsonb));
$$;

-- Marks slots spent or unspent on the sheet (a pip). One slot's count, so two people marking different slots never undo each other.
create function public.set_spell_slot_used(p_member_id uuid, p_pool text, p_level integer, p_used integer) returns jsonb
    language plpgsql
    set search_path to ''
    as $$
declare
  v_member public.party_members%rowtype;
  v_max integer;
begin
  -- RLS decides: a caller who may not update the character locks nothing and is refused.
  select * into v_member from public.party_members where id = p_member_id for update;
  if not found then raise exception 'Not authorized' using errcode = '42501'; end if;
  select (s ->> 'max')::integer into v_max from jsonb_array_elements(public.spell_slots(v_member)) s
   where s ->> 'pool' = p_pool and (s ->> 'level')::integer = p_level;
  if v_max is null or p_used is null then
    raise exception 'No level-% spell slot pool exists', p_level using errcode = '22023';
  end if;
  update public.party_members
     set spell_slots_used = private.slots_marked(spell_slots_used, p_pool, p_level, least(v_max, p_used))
   where id = p_member_id returning * into v_member;
  if not found then raise exception 'Not authorized' using errcode = '42501'; end if;
  return public.spell_slots(v_member);
end;
$$;

create function private.slots_marked(p_used jsonb, p_pool text, p_level integer, p_count integer) returns jsonb
    language sql immutable
    set search_path to ''
    as $$
  select case when p_count > 0 then p_used || jsonb_build_object(p_pool || ':' || p_level, p_count) else p_used - (p_pool || ':' || p_level) end;
$$;

revoke execute on function private.slot_count(jsonb), private.as_array(jsonb), private.slots_marked(jsonb, text, integer, integer), private.spell_slot_maxima(jsonb),
  private.spell_slots_of(jsonb, jsonb, jsonb) from public, anon;
grant execute on function private.slot_count(jsonb), private.as_array(jsonb), private.slots_marked(jsonb, text, integer, integer), private.spell_slot_maxima(jsonb),
  private.spell_slots_of(jsonb, jsonb, jsonb) to authenticated, service_role;
revoke execute on function public.spell_slots(public.party_members), public.level_up_spell_slots(uuid, integer, text, uuid, uuid),
  public.set_spell_slot_used(uuid, text, integer, integer) from public, anon;
grant execute on function public.spell_slots(public.party_members), public.level_up_spell_slots(uuid, integer, text, uuid, uuid),
  public.set_spell_slot_used(uuid, text, integer, integer) to authenticated, service_role;

-- Every function that spent from the stored array.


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
       'spell_slots_used', 'temporary_spell_slots', 'class_resources', 'class_choices', 'hit_dice_remaining',
       'concentration', 'wildshape_state', 'wildshapes_used', 'wildshape_reset',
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

-- No slot template any more: the slots are the character's own.
drop function public.spend_spell_slot(uuid, integer, text, jsonb);
create function public.spend_spell_slot(p_party_member_id uuid, p_slot_level integer, p_slot_pool text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_member public.party_members%rowtype;
  v_slot jsonb;
begin
  if p_slot_level < 1 or p_slot_level > 9 then
    raise exception 'Spell slot level must be between 1 and 9';
  end if;
  if p_slot_pool not in ('spellcasting', 'pact', 'temporary') then
    raise exception 'Invalid spell slot pool';
  end if;

  select * into v_member from public.party_members
  where id = p_party_member_id for update;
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

  select s into v_slot from jsonb_array_elements(public.spell_slots(v_member)) s
   where (s ->> 'level')::integer = p_slot_level and s ->> 'pool' = p_slot_pool;
  if v_slot is null then
    raise exception 'No level-% spell slot pool exists', p_slot_level;
  end if;
  if (v_slot ->> 'used')::integer >= (v_slot ->> 'max')::integer then
    raise exception 'No level-% spell slots remaining', p_slot_level;
  end if;
  update public.party_members
     set spell_slots_used = private.slots_marked(spell_slots_used, p_slot_pool, p_slot_level, (v_slot ->> 'used')::integer + 1)
   where id = p_party_member_id returning * into v_member;
  return public.spell_slots(v_member);
end;
$$;
revoke execute on function public.spend_spell_slot(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.spend_spell_slot(uuid, integer, text) to service_role;

create or replace function public.spend_feature_spell_slot(p_party_member_id uuid, p_slot_level integer, p_slot_pool text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if p_slot_pool not in ('spellcasting', 'pact') then
    raise exception 'A feature spends a spellcasting or pact slot';
  end if;
  return public.spend_spell_slot(p_party_member_id, p_slot_level, p_slot_pool);
end;
$$;

create or replace function public.apply_de_level(p_member_id uuid, p_expected_spent integer, p_caches jsonb DEFAULT '{}'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_spent integer;
begin
  -- The character's owner, its creator while nobody owns it, or the DM of its table. Locked while its level comes off.
  perform 1 from public.party_members
   where id = p_member_id
     and (owner_user_id = v_uid
          or (owner_user_id is null and user_id = v_uid)
          or (campaign_id is not null and coalesce(private.is_campaign_dm(campaign_id), false)))
   for update;
  if not found then
    raise exception 'apply_de_level: not authorized for member %', p_member_id using errcode = '42501';
  end if;

  if p_caches ? 'class_resources' and jsonb_typeof(p_caches -> 'class_resources') <> 'object' then
    raise exception 'apply_de_level: class_resources must be an object' using errcode = '22023';
  end if;
  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  if v_spent is distinct from p_expected_spent then
    raise exception 'This character changed since the page was opened. Reload it and try again.' using errcode = '40001';
  end if;
  if v_spent <= 1 then
    raise exception 'apply_de_level: a character''s last class level is not taken back here' using errcode = '22023';
  end if;

  if not private.undo_top_level(p_member_id, false) then
    raise exception 'apply_de_level: level % has no record to take back', v_spent using errcode = '22023';
  end if;

  update public.party_members set
    class_resources = case when p_caches ? 'class_resources' then p_caches -> 'class_resources' else class_resources end
  where id = p_member_id;
end;
$$;

create or replace function public.apply_level_up(p_member_id uuid, p_member_update jsonb, p_class_op jsonb DEFAULT NULL::jsonb, p_spell_rows jsonb DEFAULT '[]'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_source_class_id uuid;
  v_class_name text;
  v_old_class_level integer;
  v_new_class_level integer;
  v_spent integer;
  v_required_spells integer;
  v_required_cantrips integer;
  v_submitted_spells integer;
  v_submitted_cantrips integer;
  v_definition_id uuid;
  v_definition_kind text;
  v_member public.party_members%rowtype;
  v_bad_feat text;
begin
  select * into v_member from public.party_members
  where id = p_member_id
    and (owner_user_id = v_uid or (owner_user_id is null and user_id = v_uid) or private.is_campaign_dm(campaign_id))
  for update;
  if not found then
    raise exception 'apply_level_up: not authorized for member %', p_member_id using errcode = '42501';
  end if;
  -- The level is not the client's to say. A level the character holds unspent is
  -- spent here; with none, a level is added (level at will, until #1298 has the
  -- DM hand levels out). Either way one class gains exactly one level below.
  if p_member_update is null then
    raise exception 'apply_level_up: a member update is required';
  end if;
  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  -- Judged on the level after this pass, held or not: spending a held level leaves the total where it was, adding one
  -- raises it by one. So a row already past 20 (which guard_level_cap refuses, but older data may hold) is stopped
  -- here with this error instead of passing to the commit-time cap.
  if v_spent + greatest(v_member.unspent_levels, 1) > 20 then
    raise exception 'apply_level_up: a character cannot pass level 20';
  end if;
  if p_class_op is null then
    raise exception 'apply_level_up: a source class operation is required';
  end if;

  -- Every feat the level adds must be a feat of the character's edition that
  -- its owner or its table may use. Which ones were added is the new list
  -- minus the old, counted, so a repeatable feat taken again is checked too.
  -- This keeps the level-up honest; it is not the access boundary (whoever may
  -- call this may also write class_choices directly). The approval review is:
  -- it benches a character holding a feat its table has not approved.
  if p_member_update ? 'class_choices' then
    select added.id into v_bad_feat
      from (
        select n.id from jsonb_array_elements_text(
          case when jsonb_typeof(p_member_update -> 'class_choices' -> 'feats') = 'array'
               then p_member_update -> 'class_choices' -> 'feats' else '[]'::jsonb end) with ordinality n(id, ord)
        except all
        select o.id from jsonb_array_elements_text(
          case when jsonb_typeof(v_member.class_choices -> 'feats') = 'array'
               then v_member.class_choices -> 'feats' else '[]'::jsonb end) with ordinality o(id, ord)
      ) added
     where not exists (
       select 1 from public.class_features f
        where f.id = private.try_uuid(added.id)
          and f.kind = 'feat'
          and (f.ruleset is null or f.ruleset = v_member.ruleset)
          and (f.user_id is null
               or f.user_id = coalesce(v_member.owner_user_id, v_member.user_id)
               or (v_member.campaign_id is not null and private.is_table_dm(v_member.campaign_id, f.user_id)
                   and (f.campaign_id is null or f.campaign_id = v_member.campaign_id))))
     limit 1;
    if v_bad_feat is not null then
      raise exception 'apply_level_up: % is not a feat this character can take', v_bad_feat using errcode = '22023';
    end if;
  end if;

  if p_class_op->>'op' = 'add' then
    v_class_name := nullif(p_class_op->>'class_name', '');
    v_definition_id := nullif(p_class_op->>'class_definition_id', '')::uuid;
    v_definition_kind := nullif(p_class_op->>'class_definition_kind', '');
    v_new_class_level := (p_class_op->>'levels')::integer;
    -- Every class starts at one, the first included: a classless character spends
    -- the levels it holds one at a time (Fighter 1, then 2), each with its choices.
    if v_new_class_level <> 1 then
      raise exception 'apply_level_up: a new class starts at level one';
    end if;
  elsif p_class_op->>'op' = 'update' then
    v_source_class_id := (p_class_op->>'id')::uuid;
    select class_name, levels, class_definition_id, class_definition_kind
      into v_class_name, v_old_class_level, v_definition_id, v_definition_kind
    from public.character_classes where id = v_source_class_id and party_member_id = p_member_id;
    if not found then raise exception 'apply_level_up: source class not found'; end if;
    v_new_class_level := (p_class_op->>'levels')::integer;
    if v_new_class_level <> v_old_class_level + 1 then
      raise exception 'apply_level_up: class level must increase by exactly one';
    end if;
  else
    raise exception 'apply_level_up: invalid class operation';
  end if;
  if v_class_name is null then raise exception 'apply_level_up: class name is required'; end if;

  select spell_count, cantrip_count into v_required_spells, v_required_cantrips
  from public.required_level_up_spell_choices(
    p_member_id, v_class_name, v_new_class_level, v_definition_kind, v_definition_id,
    -- The subclass this level leaves the row with: one chosen now counts already
    -- (an Eldritch Knight learns its first spells at the level it is chosen).
    case when p_class_op ? 'subclass_name'
      then nullif(p_class_op->>'subclass_definition_id', '')::uuid
      else (select cc.subclass_definition_id from public.character_classes cc
             where cc.id = v_source_class_id and cc.party_member_id = p_member_id) end
  );
  select
    count(distinct r->>'spell_id') filter (where public.character_spell_level(r->>'spell_id') > 0),
    count(distinct r->>'spell_id') filter (where public.character_spell_level(r->>'spell_id') = 0)
  into v_submitted_spells, v_submitted_cantrips
  from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
  where coalesce(r->>'source_type', 'class') = 'class'
    and not coalesce((r->>'always_prepared')::boolean, false);
  if v_submitted_spells <> v_required_spells or v_submitted_cantrips <> v_required_cantrips then
    raise exception 'apply_level_up: % level % requires % spell and % cantrip choices (received % and %)',
      v_class_name, v_new_class_level, v_required_spells, v_required_cantrips,
      v_submitted_spells, v_submitted_cantrips;
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
    where coalesce(r->>'source_type', 'class') = 'class'
      and nullif(r->>'source_class_id', '') is not null
      and (v_source_class_id is null or (r->>'source_class_id')::uuid <> v_source_class_id)
  ) then
    raise exception 'apply_level_up: spell choices must use the class being leveled';
  end if;
  if v_source_class_id is not null and exists (
    select 1 from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
    join public.character_spells existing
      on existing.party_member_id = p_member_id
      and existing.source_class_id = v_source_class_id
      and existing.source_type = 'class'
      and existing.spell_id = r->>'spell_id'
    where coalesce(r->>'source_type', 'class') = 'class'
      and not coalesce((r->>'always_prepared')::boolean, false)
  ) then
    raise exception 'apply_level_up: a required choice must be new for the source class';
  end if;

  update public.party_members set
    unspent_levels = greatest(unspent_levels - 1, 0),
    max_hp = case when p_member_update ? 'max_hp' then (p_member_update->>'max_hp')::int else max_hp end,
    current_hp = case when p_member_update ? 'current_hp' then (p_member_update->>'current_hp')::int else current_hp end,
    hit_dice_remaining = case when p_member_update ? 'hit_dice_remaining' then (p_member_update->>'hit_dice_remaining')::int else hit_dice_remaining end,
    str = case when p_member_update ? 'str' then (p_member_update->>'str')::int else str end,
    dex = case when p_member_update ? 'dex' then (p_member_update->>'dex')::int else dex end,
    con = case when p_member_update ? 'con' then (p_member_update->>'con')::int else con end,
    "int" = case when p_member_update ? 'int' then (p_member_update->>'int')::int else "int" end,
    wis = case when p_member_update ? 'wis' then (p_member_update->>'wis')::int else wis end,
    cha = case when p_member_update ? 'cha' then (p_member_update->>'cha')::int else cha end,
    class_resources = case when p_member_update ? 'class_resources' then p_member_update->'class_resources' else class_resources end,
    class_choices = case when p_member_update ? 'class_choices' then p_member_update->'class_choices' else class_choices end,
    level_choices = case when p_member_update ? 'level_choices' then p_member_update->'level_choices' else level_choices end,
    skill_proficiencies = case when p_member_update ? 'skill_proficiencies' then p_member_update->'skill_proficiencies' else skill_proficiencies end,
    saving_throw_proficiencies = case when p_member_update ? 'saving_throw_proficiencies'
      then array(select jsonb_array_elements_text(p_member_update->'saving_throw_proficiencies')) else saving_throw_proficiencies end,
    weapon_masteries = case when p_member_update ? 'weapon_masteries'
      then array(select jsonb_array_elements_text(p_member_update->'weapon_masteries')) else weapon_masteries end,
    tool_proficiencies = case when p_member_update ? 'tool_proficiencies'
      then array(select jsonb_array_elements_text(p_member_update->'tool_proficiencies')) else tool_proficiencies end,
    languages = case when p_member_update ? 'languages'
      then array(select jsonb_array_elements_text(p_member_update->'languages')) else languages end
  where id = p_member_id;

  if p_class_op->>'op' = 'add' then
    insert into public.character_classes
      (party_member_id, class_name, class_definition_id, class_definition_kind,
       subclass_name, subclass_definition_id, subclass_variant, levels, is_primary, hit_dice_used, sort_order)
    values (p_member_id, v_class_name, v_definition_id, v_definition_kind,
      p_class_op->>'subclass_name', nullif(p_class_op->>'subclass_definition_id', '')::uuid,
      nullif(p_class_op->>'subclass_variant', ''), v_new_class_level,
      coalesce((p_class_op->>'is_primary')::boolean, false),
      coalesce((p_class_op->>'hit_dice_used')::int, 0), coalesce((p_class_op->>'sort_order')::int, 0))
    returning id into v_source_class_id;
  else
    update public.character_classes set levels = v_new_class_level,
      subclass_name = case when p_class_op ? 'subclass_name' then p_class_op->>'subclass_name' else subclass_name end,
      subclass_definition_id = case when p_class_op ? 'subclass_name'
        then nullif(p_class_op->>'subclass_definition_id', '')::uuid else subclass_definition_id end,
      subclass_variant = case when p_class_op ? 'subclass_variant'
        then nullif(p_class_op->>'subclass_variant', '') else subclass_variant end
    where id = v_source_class_id;
  end if;

  insert into public.character_spells
    (party_member_id, spell_id, is_known, is_prepared, always_prepared,
     source_class_id, source_type, source_label, uses_per_day, uses_remaining, resets_on, casting_ability)
  select p_member_id, r->>'spell_id', coalesce((r->>'is_known')::boolean, true),
    coalesce((r->>'is_prepared')::boolean, false), coalesce((r->>'always_prepared')::boolean, false),
    case when coalesce(r->>'source_type', 'class') = 'class'
      then coalesce(nullif(r->>'source_class_id', '')::uuid, v_source_class_id) else null end,
    coalesce(r->>'source_type', 'class'), r->>'source_label',
    nullif(r->>'uses_per_day', '')::int, nullif(r->>'uses_remaining', '')::int, nullif(r->>'resets_on', ''), nullif(r->>'casting_ability', '')
  from jsonb_array_elements(coalesce(p_spell_rows, '[]'::jsonb)) r
  on conflict do nothing;
end;
$$;

create or replace function public.take_spellcasting_rest(p_party_member_id uuid, p_rest text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_member public.party_members%rowtype;
  v_resources jsonb := '{}'::jsonb;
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

  -- A short rest refills a short-rest pool, and gives a long-rest pool back
  -- its `short_rest_regain` uses (2024 Rage, Channel Divinity, Second Wind).
  select coalesce(jsonb_object_agg(key,
    case
      when (p_rest = 'long' and coalesce(value ->> 'rest', 'long') <> 'none')
        or (p_rest = 'short' and value ->> 'rest' = 'short')
        then jsonb_set(value, '{current}', coalesce(value -> 'max', value -> 'current', '0'::jsonb), true)
      -- The owner writes class_resources freely, so a value that is not a whole
      -- number is skipped rather than allowed to fail every rest of the character.
      when p_rest = 'short' and value ->> 'rest' = 'long'
           and coalesce(value ->> 'short_rest_regain', '') ~ '^[0-9]+$'
           and coalesce(value ->> 'current', '') ~ '^[0-9]+$'
           and coalesce(value ->> 'max', '') ~ '^[0-9]+$'
        then jsonb_set(value, '{current}', to_jsonb(least(
          (value ->> 'max')::int,
          (value ->> 'current')::int + (value ->> 'short_rest_regain')::int)), true)
      else value
    end
  ), '{}'::jsonb) into v_resources
  from jsonb_each(coalesce(v_member.class_resources, '{}'::jsonb));

  v_choices := coalesce(v_member.class_choices, '{}'::jsonb);
  v_ruleset := private.party_member_ruleset(v_member.id);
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
    class_resources = v_resources,
    class_choices = v_choices
  where id = p_party_member_id;

  update public.character_spells set uses_remaining = uses_per_day
  where party_member_id = p_party_member_id and source_type <> 'class' and uses_per_day is not null
    and (resets_on = 'short_rest' or (p_rest = 'long' and resets_on = 'long_rest'));

  if p_rest = 'long' then
    -- Every rest surface opens the edition-defined preparation window as part
    -- of this transaction; it cannot be skipped by a second client request.
    perform public.open_spell_change_windows(p_party_member_id, 'long_rest');
  end if;

  return jsonb_build_object('spell_slots', public.spell_slots(v_member), 'class_resources', v_resources, 'class_choices', v_choices);
end;
$_$;

drop function public.cast_character_spell_v4(uuid, integer, text, jsonb, jsonb, text[], uuid, jsonb, uuid);
create function public.cast_character_spell_v4(p_party_member_id uuid, p_slot_level integer, p_slot_pool text, p_concentration_state jsonb DEFAULT NULL::jsonb, p_metamagic_names text[] DEFAULT '{}'::text[], p_character_spell_id uuid DEFAULT NULL::uuid, p_metamagic_choices jsonb DEFAULT '{}'::jsonb, p_parent_cast_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_member public.party_members%rowtype;
  v_grant public.character_spells%rowtype;
  v_class public.character_classes%rowtype;
  v_parent public.spell_cast_records%rowtype;
  v_option public.metamagic_options%rowtype;
  v_spell record;
  v_ruleset text;
  v_turn_key text;
  v_class_name text;
  v_caster_type text;
  v_ritual_style text;
  v_ready boolean;
  v_method text;
  v_cast_id uuid;
  v_choices jsonb;
  v_resources jsonb;
  v_slots jsonb;
  v_concentration jsonb;
  v_sorcerer_level integer;
  v_innate_active boolean := false;
  v_metamagic_count integer;
  v_eff_slot_level integer;
  v_reactive boolean := false;
  v_quickened boolean := false;
  v_known boolean;
  v_cost integer;
  v_sp_total integer := 0;
  v_sp_current integer;
  v_limit integer := 1;
  v_free_used boolean := false;
  v_name text;
  v_damage_type text;
  v_original_type boolean;
  v_result jsonb;
begin
  if p_slot_level < 0 or p_slot_level > 9 then raise exception 'Invalid cast level'; end if;
  select * into v_member from public.party_members where id = p_party_member_id for update;
  if not found then raise exception 'Party member not found'; end if;
  if not coalesce((v_member.owner_user_id = (select auth.uid()) or (v_member.owner_user_id is null and v_member.user_id = (select auth.uid()))
    or private.is_campaign_dm(v_member.campaign_id)
    or exists (select 1 from public.campaign_members cm
      where cm.user_id = (select auth.uid()) and cm.party_member_id = v_member.id)), false)
  then raise exception 'Access denied'; end if;
  if p_character_spell_id is null then raise exception 'Casting requires an exact character spell'; end if;
  if jsonb_typeof(coalesce(p_metamagic_choices, '{}'::jsonb)) <> 'object' then
    raise exception 'Invalid Metamagic choices';
  end if;

  select * into v_grant from public.character_spells
    where id = p_character_spell_id and party_member_id = p_party_member_id for update;
  if not found then raise exception 'Character spell not found'; end if;
  select * into v_spell from (
    select id::text as id, name, level, ritual, attack_type, range, duration, casting_time,
      damage_rolls, higher_levels, target_description
    from public.spells where id::text = v_grant.spell_id
    union all
    select id, name, level, ritual, attack_type, range, duration, casting_time,
      damage_rolls, higher_levels, target_description
    from public.library_spells where id = v_grant.spell_id
  ) resolved_spell limit 1;
  if not found then raise exception 'Spell content version not found'; end if;

  v_ruleset := private.party_member_ruleset(v_member.id);
  v_turn_key := private.active_turn_key(v_member.campaign_id);
  v_sorcerer_level := public.sorcerer_level(v_member);
  v_choices := coalesce(v_member.class_choices, '{}'::jsonb);
  v_resources := coalesce(v_member.class_resources, '{}'::jsonb);
  v_metamagic_count := coalesce(array_length(p_metamagic_names, 1), 0);

  if v_grant.source_type = 'class' then
    select cc.* into v_class from public.character_classes cc
      where cc.id = v_grant.source_class_id and cc.party_member_id = p_party_member_id;
    v_class_name := v_class.class_name;
    if v_class_name is null then raise exception 'Class casting requires an exact source class'; end if;
    if v_ruleset = '2024' and v_class.class_definition_kind = 'system' then
      select caster_type into v_caster_type from public.class_spellcasting_policies
        where ruleset = v_ruleset and class_name = v_class_name;
    end if;
    if v_caster_type is null then
      select caster_type into v_caster_type from public.system_classes
        where class_name = v_class_name
          and id = v_class.class_definition_id
          and v_class.class_definition_kind = 'system' limit 1;
      if v_caster_type is null then
        select caster_type into v_caster_type from public.custom_classes where class_name = v_class_name
          and id = v_class.class_definition_id
          and v_class.class_definition_kind = 'custom'
          and (campaign_id = v_member.campaign_id or campaign_id is null) order by (campaign_id is not null) desc limit 1;
      end if;
    end if;
    -- A class that does not cast takes its subclass's casting (a third caster).
    if coalesce(v_caster_type, 'none') = 'none' then
      v_caster_type := coalesce(private.subclass_casting(v_class.party_member_id, v_class.class_name, v_class.class_definition_kind,
        v_class.class_definition_id, v_class.subclass_definition_id) ->> 'caster_type', v_caster_type);
    end if;
    -- A ritual cast (p_slot_level = 0 on a Ritual-tagged spell) is validated by
    -- its own eligibility branch below, which deliberately allows some
    -- unprepared spellbook rituals (e.g. a Wizard's). Only gate non-ritual casts.
    if v_spell.level > 0 and not v_grant.always_prepared
      and coalesce(v_caster_type, 'prepared') <> 'known' and not v_grant.is_prepared
      and not (p_slot_level = 0 and v_spell.ritual) then
      raise exception '% must be prepared before it can be cast', v_spell.name;
    end if;
  elsif p_slot_level <> 0 then
    raise exception 'Feature-granted spells do not spend class spell slots';
  end if;

  if p_parent_cast_id is not null then
    -- Post-roll path: a single post-roll option modifies a cast that already
    -- happened. It never spends a slot and never touches turn state.
    if v_metamagic_count = 1 then
      select * into v_option from public.metamagic_options
        where ruleset = v_ruleset and name = p_metamagic_names[1];
    end if;
    if v_metamagic_count <> 1 or not coalesce(v_option.post_roll, false) then
      raise exception 'Only one post-roll Metamagic option can modify an existing cast';
    end if;
    select * into v_parent from public.spell_cast_records
      where id = p_parent_cast_id and party_member_id = p_party_member_id
        and character_spell_id = p_character_spell_id for update;
    if not found then raise exception 'Original spell cast not found'; end if;
    if v_parent.turn_key is not null and v_parent.turn_key is distinct from v_turn_key then
      raise exception 'Original spell cast is no longer in the active turn';
    elsif v_parent.turn_key is null and v_parent.created_at < now() - interval '5 minutes' then
      raise exception 'Original spell cast is too old to modify';
    end if;
    if p_metamagic_names[1] = any(v_parent.metamagic_names) then
      raise exception '% was already used on this cast', p_metamagic_names[1];
    end if;
    if coalesce(array_length(v_parent.metamagic_names, 1), 0) >= 2 then
      raise exception 'A spell cannot have more than two Metamagic options';
    end if;
    v_reactive := true;
    v_eff_slot_level := 0;
  else
    if exists (select 1 from unnest(coalesce(p_metamagic_names, '{}'::text[])) mm(option_name)
      join public.metamagic_options mo on mo.ruleset = v_ruleset and mo.name = mm.option_name
      where mo.post_roll) then
      raise exception 'Empowered Spell and Seeking Spell must be applied after their roll';
    end if;
    v_eff_slot_level := p_slot_level;

    if v_grant.source_type <> 'class' and p_slot_level = 0 then
      v_method := 'feature';
    elsif v_spell.level = 0 then
      if p_slot_level <> 0 then raise exception 'Cantrips do not spend spell slots'; end if;
      v_method := 'at_will';
    elsif p_slot_level = 0 then
      if not v_spell.ritual then raise exception 'This spell does not have the Ritual tag'; end if;
      if v_class.class_definition_kind = 'system' then
        select ritual_style into v_ritual_style from public.class_ritual_policies
          where ruleset = v_ruleset and class_name = v_class_name;
      end if;
      -- Unlisted (and custom) classes fall back to the edition default:
      -- 2024 rituals ride on preparation, 2014 rituals need a class feature.
      v_ritual_style := coalesce(v_ritual_style, case when v_ruleset = '2024' then 'prepared' else 'none' end);
      v_ready := v_grant.is_prepared or v_grant.always_prepared;
      case v_ritual_style
        when 'known' then null;
        when 'spellbook' then
          if not v_grant.is_known then raise exception '% ritual must be in the spellbook', v_class_name; end if;
        when 'spellbook_or_prepared' then
          if not (v_grant.is_known or v_ready) then
            raise exception 'Ritual casting requires % to be prepared or in the spellbook', v_spell.name;
          end if;
        when 'prepared' then
          if not v_ready then raise exception 'Ritual casting requires % to be prepared', v_spell.name; end if;
        else
          raise exception '% cannot ritual-cast this spell under % rules', v_class_name, v_ruleset;
      end case;
      v_method := 'ritual';
    else
      if p_slot_level < v_spell.level then raise exception 'Cast slot cannot be below the spell level'; end if;
      v_method := 'slot';
    end if;
  end if;

  if v_metamagic_count > 0 then
    if v_sorcerer_level < 2 then raise exception 'Metamagic requires an eligible Sorcerer'; end if;
    v_innate_active := coalesce((v_choices ->> 'innate_sorcery_active')::boolean, false)
      and coalesce((v_choices ->> 'innate_sorcery_expires_at')::timestamptz, '-infinity') > now();
    if v_ruleset = '2024' and v_sorcerer_level >= 7 and v_innate_active then v_limit := 2; end if;
    if v_metamagic_count > v_limit then raise exception 'Too many Metamagic options for this casting'; end if;
    if v_metamagic_count <> coalesce(array_length(array(select distinct unnest(p_metamagic_names)), 1), 0) then
      raise exception 'A Metamagic option cannot be applied twice';
    end if;

    foreach v_name in array p_metamagic_names loop
      if jsonb_typeof(v_choices -> 'metamagic_options') = 'array' then
        select exists(select 1 from jsonb_array_elements_text(v_choices -> 'metamagic_options') x where x = v_name) into v_known;
      else
        v_known := v_choices ->> 'metamagic_options' = v_name;
      end if;
      if not v_known then raise exception 'Character does not know %', v_name; end if;
      select * into v_option from public.metamagic_options where ruleset = v_ruleset and name = v_name;
      if not found then raise exception 'Unsupported Metamagic option'; end if;

      -- Eligibility against the exact spell version being cast.
      case v_name
        when 'Careful Spell', 'Heightened Spell' then
          if v_spell.attack_type is distinct from 'save' then raise exception '% requires a saving-throw spell', v_name; end if;
        when 'Distant Spell' then
          if not (coalesce(v_spell.range, '') = 'Touch' or coalesce(v_spell.range, '') ~* '(feet|ft\.|mile|^[0-9]+)') then raise exception 'Distant Spell requires a ranged or Touch spell'; end if;
        when 'Extended Spell' then
          if not (coalesce(v_spell.duration, '') ~* '(minute|hour|day|until dispelled)') or coalesce(v_spell.duration, '') ~* '^1 round$' then raise exception 'Extended Spell requires a duration of at least 1 minute'; end if;
        when 'Quickened Spell' then
          if v_spell.casting_time is distinct from 'Action' then raise exception 'Quickened Spell requires an Action casting time'; end if;
          v_quickened := true;
        when 'Transmuted Spell' then
          select exists(select 1 from jsonb_array_elements(coalesce(v_spell.damage_rolls, '[]'::jsonb)) roll
            where lower(roll ->> 'type') in ('acid','cold','fire','lightning','poison','thunder')) into v_original_type;
          if not v_original_type then raise exception 'Transmuted Spell requires eligible elemental damage'; end if;
          v_damage_type := lower(p_metamagic_choices ->> 'transmuted_damage_type');
          if coalesce(v_damage_type, '') not in ('acid','cold','fire','lightning','poison','thunder') then raise exception 'Choose a valid Transmuted Spell damage type'; end if;
          if exists(select 1 from jsonb_array_elements(coalesce(v_spell.damage_rolls, '[]'::jsonb)) roll where lower(roll ->> 'type') = v_damage_type) then
            raise exception 'Transmuted Spell must change the damage type';
          end if;
        when 'Twinned Spell' then
          if v_ruleset = '2024' then
            if coalesce(v_spell.higher_levels, '') !~* 'additional (creature|target)' then raise exception 'This spell is not eligible for revised Twinned Spell'; end if;
          elsif v_spell.range ~* '^self$' or coalesce(v_spell.target_description, '') !~* '^1\M' then
            raise exception 'This spell is not eligible for original Twinned Spell';
          end if;
        when 'Empowered Spell' then
          if jsonb_array_length(coalesce(v_spell.damage_rolls, '[]'::jsonb)) = 0 then raise exception 'Empowered Spell requires spell damage'; end if;
        when 'Seeking Spell' then
          if coalesce(v_spell.attack_type, '') not in ('ranged_spell', 'melee_spell') then raise exception 'Seeking Spell requires a spell attack'; end if;
        else null;
      end case;

      v_cost := case when v_option.cost_scaling = 'spell_level'
        then greatest(v_eff_slot_level, v_option.sp_cost)
        else v_option.sp_cost end;
      -- Arcane Apotheosis makes one option free each encounter turn while
      -- Innate Sorcery is active; without a trusted turn boundary it charges.
      if v_ruleset = '2024' and v_sorcerer_level >= 18 and v_innate_active and not v_free_used
         and v_turn_key is not null
         and v_choices ->> 'arcane_apotheosis_turn' is distinct from v_turn_key then
        v_free_used := true;
        v_choices := jsonb_set(v_choices, '{arcane_apotheosis_turn}', to_jsonb(v_turn_key), true);
      else
        v_sp_total := v_sp_total + v_cost;
      end if;
    end loop;

    v_sp_current := coalesce((v_resources #>> '{sorcery_points,current}')::integer, 0);
    if v_sp_current < v_sp_total then raise exception 'Not enough Sorcery Points'; end if;
    if v_sp_total > 0 then
      v_resources := jsonb_set(v_resources, '{sorcery_points,current}', to_jsonb(v_sp_current - v_sp_total), false);
    end if;
  end if;

  -- Turn-scoped action economy (skipped for post-roll modifications, which
  -- belong to the original cast's action).
  if not v_reactive and v_turn_key is not null then
    if v_ruleset = '2024' and p_slot_level > 0 then
      if v_choices ->> 'spell_slot_cast_turn' = v_turn_key then
        raise exception '2024 rules allow only one spell-slot expenditure per turn';
      end if;
      v_choices := jsonb_set(v_choices, '{spell_slot_cast_turn}', to_jsonb(v_turn_key), true);
    elsif v_ruleset = '2014' then
      -- The Bonus Action restriction applies both to Quickened Spell and to
      -- spells whose printed casting time is already a Bonus Action.
      if (v_quickened or v_spell.casting_time = 'Bonus Action')
         and v_choices ->> 'noncantrip_spell_turn' = v_turn_key then
        raise exception 'A leveled spell was already cast this turn';
      end if;
      if not v_quickened
         and v_choices ->> 'bonus_action_spell_turn' = v_turn_key
         and not (v_spell.casting_time = 'Action' and v_spell.level = 0) then
        raise exception 'Only an Action cantrip can follow a Bonus Action spell this turn';
      end if;
      if v_spell.level > 0 then
        v_choices := jsonb_set(v_choices, '{noncantrip_spell_turn}', to_jsonb(v_turn_key), true);
      end if;
      if v_quickened or v_spell.casting_time = 'Bonus Action' then
        v_choices := jsonb_set(v_choices, '{bonus_action_spell_turn}', to_jsonb(v_turn_key), true);
      end if;
    end if;
  end if;

  -- Limited-use feature/innate grants spend a use in the same transaction.
  if v_grant.source_type <> 'class' and v_grant.uses_per_day is not null then
    if coalesce(v_grant.uses_remaining, 0) <= 0 then raise exception 'No innate spell uses remaining'; end if;
    update public.character_spells set uses_remaining = uses_remaining - 1 where id = v_grant.id;
  end if;

  if not v_reactive and p_slot_level > 0 then
    v_slots := public.spend_spell_slot(p_party_member_id, p_slot_level, p_slot_pool);
  else
    v_slots := public.spell_slots(v_member);
  end if;

  if v_reactive or p_concentration_state is null then
    v_concentration := v_member.concentration;
  else
    if jsonb_typeof(p_concentration_state) <> 'object'
       or nullif(p_concentration_state ->> 'spellName', '') is null then
      raise exception 'Invalid concentration state';
    end if;
    v_concentration := p_concentration_state;
  end if;

  update public.party_members
    set class_resources = v_resources,
        class_choices = v_choices,
        concentration = v_concentration
    where id = p_party_member_id;

  v_result := jsonb_build_object(
    'spell_slots', v_slots,
    'class_resources', v_resources,
    'concentration', v_concentration,
    'metamagic_cost', v_sp_total,
    'arcane_apotheosis_free', v_free_used,
    'metamagic_choices', coalesce(p_metamagic_choices, '{}'::jsonb)
  );
  if v_grant.source_type <> 'class' and v_grant.uses_per_day is not null then
    v_result := v_result || jsonb_build_object('uses_remaining', v_grant.uses_remaining - 1);
  end if;

  if v_reactive then
    update public.spell_cast_records set
      metamagic_names = array_append(metamagic_names, p_metamagic_names[1]),
      metamagic_choices = metamagic_choices || coalesce(p_metamagic_choices, '{}'::jsonb)
    where id = v_parent.id;
    return v_result || jsonb_build_object('cast_id', v_parent.id, 'reactive', true);
  end if;

  insert into public.spell_cast_records (
    party_member_id, character_spell_id, spell_id, spell_name, cast_level, slot_pool,
    cast_method, metamagic_names, metamagic_choices, concentration_state, turn_key
  ) values (
    p_party_member_id, p_character_spell_id, v_spell.id, v_spell.name,
    case when v_method in ('feature', 'ritual') then v_spell.level else p_slot_level end, p_slot_pool,
    v_method, coalesce(p_metamagic_names, '{}'::text[]), coalesce(p_metamagic_choices, '{}'::jsonb),
    p_concentration_state, v_turn_key
  ) returning id into v_cast_id;
  if v_method = 'slot' then
    -- The preparation "period" ends once a character starts casting
    -- non-cantrip spells from slots; the next long rest (take_spellcasting_rest)
    -- reopens it. Level-up windows are untouched here.
    delete from public.spell_change_windows
    where party_member_id = p_party_member_id and change_timing = 'long_rest';
  end if;
  return v_result || jsonb_build_object(
    'cast_id', v_cast_id,
    'cast_method', v_method,
    'cast_level', case when v_method in ('feature', 'ritual') then v_spell.level else p_slot_level end
  );
end;
$_$;
revoke execute on function public.cast_character_spell_v4(uuid, integer, text, jsonb, text[], uuid, jsonb, uuid) from public, anon;
grant execute on function public.cast_character_spell_v4(uuid, integer, text, jsonb, text[], uuid, jsonb, uuid) to authenticated, service_role;

create or replace function public.convert_sorcery_points_before_class_guard(p_party_member_id uuid, p_direction text, p_slot_level integer, p_slot_pool text DEFAULT 'spellcasting'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_member public.party_members%rowtype;
  v_resources jsonb;
  v_resource jsonb;
  v_current integer;
  v_max integer;
  v_cost integer;
  v_slot jsonb;
begin
  if p_direction not in ('points_to_slot', 'slot_to_points') then raise exception 'Invalid Flexible Casting direction'; end if;
  if p_slot_level < 1 or p_slot_level > (case when p_direction = 'points_to_slot' then 5 else 9 end) then
    raise exception 'Invalid slot level for Flexible Casting';
  end if;
  if p_slot_pool not in ('spellcasting', 'pact', 'temporary') then raise exception 'Invalid spell slot pool'; end if;

  select * into v_member from public.party_members where id = p_party_member_id for update;
  if not found then raise exception 'Party member not found'; end if;
  if not coalesce((
    v_member.owner_user_id = (select auth.uid()) or (v_member.owner_user_id is null and v_member.user_id = (select auth.uid()))
    or private.is_campaign_dm(v_member.campaign_id)
    or exists (select 1 from public.campaign_members cm
      where cm.user_id = (select auth.uid()) and cm.party_member_id = v_member.id)
  ), false) then raise exception 'Access denied'; end if;

  v_resources := coalesce(v_member.class_resources, '{}'::jsonb);
  v_resource := v_resources -> 'sorcery_points';
  if v_resource is null then raise exception 'Character has no Sorcery Points resource'; end if;
  v_current := coalesce((v_resource ->> 'current')::integer, 0);
  v_max := coalesce((v_resource ->> 'max')::integer, 0);
  if p_direction = 'points_to_slot' then
    v_cost := (array[2,3,5,6,7])[p_slot_level];
    if v_current < v_cost then raise exception 'Not enough Sorcery Points'; end if;
    v_current := v_current - v_cost;
    v_member.temporary_spell_slots := v_member.temporary_spell_slots || jsonb_build_object(
      p_slot_level::text, private.slot_count(v_member.temporary_spell_slots -> p_slot_level::text) + 1);
  else
    if v_current + p_slot_level > v_max then raise exception 'Sorcery Points cannot exceed their maximum'; end if;
    select s into v_slot from jsonb_array_elements(public.spell_slots(v_member)) s
     where (s ->> 'level')::integer = p_slot_level and s ->> 'pool' = p_slot_pool;
    if v_slot is null then raise exception 'Selected spell slot pool does not exist'; end if;
    if (v_slot ->> 'used')::integer >= (v_slot ->> 'max')::integer then raise exception 'No selected spell slot remains'; end if;
    v_member.spell_slots_used := private.slots_marked(v_member.spell_slots_used, p_slot_pool, p_slot_level, (v_slot ->> 'used')::integer + 1);
    v_current := v_current + p_slot_level;
  end if;

  v_resources := jsonb_set(v_resources, '{sorcery_points,current}', to_jsonb(v_current), false);
  update public.party_members set spell_slots_used = v_member.spell_slots_used, temporary_spell_slots = v_member.temporary_spell_slots, class_resources = v_resources
  where id = p_party_member_id;
  return jsonb_build_object('spell_slots', public.spell_slots(v_member), 'class_resources', v_resources);
end;
$$;

drop function public.exchange_wild_shape(uuid, text, integer, text, jsonb, integer);
create function public.exchange_wild_shape(p_party_member_id uuid, p_action text, p_slot_level integer, p_slot_pool text DEFAULT 'spellcasting'::text, p_healing integer DEFAULT NULL::integer) RETURNS jsonb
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

  -- The same test as the client's `druidProfile`: a druid class row. The class
  -- rows are the only record of a character's classes.
  if not exists (
    select 1 from public.character_classes cc
    where cc.party_member_id = v_member.id and cc.class_name ilike '%druid%'
  ) then raise exception 'Wild Shape requires a Druid'; end if;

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
revoke execute on function public.exchange_wild_shape(uuid, text, integer, text, integer) from public, anon;
grant execute on function public.exchange_wild_shape(uuid, text, integer, text, integer) to authenticated, service_role;

create or replace function public.remove_missing_character_content(p_review_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_uid uuid := (select auth.uid());
  v_review public.character_content_reviews%rowtype;
  v_pm public.party_members%rowtype;
  v_a record;
  v_pending integer;
  v_floor integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  -- The character is locked with the authorization inside the lock's own predicate, so a caller who may not act
  -- locks nothing and the decision is made on the row as it is locked. A missing review and one the caller may not
  -- act on are refused alike, so the answer says nothing about which ids exist.
  select * into v_review from public.character_content_reviews where id = p_review_id;
  if found then
    select * into v_pm from public.party_members pm
     where pm.id = v_review.party_member_id
       and coalesce(private.is_campaign_dm(v_review.campaign_id)
                    or pm.owner_user_id = v_uid
                    or (pm.owner_user_id is null and pm.user_id = v_uid), false)
       for update;
  end if;
  if v_review.id is null or v_pm.id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select * into v_review from public.character_content_reviews where id = p_review_id for update;
  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_a := private.assess_content(v_review.kind, v_review.ref, v_review.campaign_id, v_pm.owner_user_id);
  if v_a.approved or v_a.reason <> 'missing' then
    raise exception 'Only a choice that no longer exists can be removed this way';
  end if;

  case v_review.kind
    when 'species' then
      update public.party_members set species_id = null
       where id = v_review.party_member_id and species_id = v_review.ref;
    when 'spell' then
      delete from public.character_spells
       where party_member_id = v_review.party_member_id and spell_id = v_review.ref;
    when 'class' then
      -- Its levels come off from the top, down to and including this class's first level, each from its record and
      -- each refunded (private.undo_levels_down_to). The floor is the level that opened the class.
      v_floor := (select min(e.key::integer) from jsonb_each(v_pm.level_choices) e
                   where e.key ~ '^[0-9]+$'
                     and e.value ->> 'class_definition_id' = v_review.ref
                     and coalesce((e.value ->> 'is_new_class')::boolean, false));
      if v_floor is not null then
        perform private.undo_levels_down_to(v_review.party_member_id, v_floor);
      end if;
      -- What the records could not account for (an old character, a level with no record): the class's remaining
      -- levels are refunded and its row goes, with nothing else touched. Its class spells go first: a spell learned
      -- through a class that no longer exists has no source, and the spell triggers would raise on a class they
      -- cannot read. Capped at 20 for a character whose rows drifted.
      update public.party_members pm
         set unspent_levels = least(20, pm.unspent_levels + coalesce((
               select sum(cc.levels) from public.character_classes cc
                where cc.party_member_id = pm.id
                  and cc.class_definition_id = private.try_uuid(v_review.ref)), 0))
       where pm.id = v_review.party_member_id;
      delete from public.character_spells
       where party_member_id = v_review.party_member_id
         and source_class_id in (
           select cc.id from public.character_classes cc
            where cc.party_member_id = v_review.party_member_id
              and cc.class_definition_id = private.try_uuid(v_review.ref));
      delete from public.character_classes
       where party_member_id = v_review.party_member_id
         and class_definition_id = private.try_uuid(v_review.ref);
      -- With no class left there is nothing to have spent from.
      if not exists (select 1 from public.character_classes where party_member_id = v_review.party_member_id) then
        update public.party_members set spell_slots_used = '{}'::jsonb, temporary_spell_slots = '{}'::jsonb, class_resources = '{}'::jsonb
         where id = v_review.party_member_id;
      end if;
    when 'subclass' then
      -- The levels from the one that chose this subclass come off the same way, so what its levels gave goes too.
      v_floor := (select min(e.key::integer) from jsonb_each(v_pm.level_choices) e
                   where e.key ~ '^[0-9]+$'
                     and e.value ? 'subclass'
                     and e.value ->> 'class_definition_id' in (
                       select cc.class_definition_id::text from public.character_classes cc
                        where cc.party_member_id = v_review.party_member_id
                          and cc.subclass_definition_id = private.try_uuid(v_review.ref)));
      if v_floor is not null then
        perform private.undo_levels_down_to(v_review.party_member_id, v_floor);
      end if;
      -- Whatever the records could not account for keeps its levels; the subclass itself goes.
      update public.character_classes
         set subclass_definition_id = null, subclass_name = null, subclass_variant = null
       where party_member_id = v_review.party_member_id
         and subclass_definition_id = private.try_uuid(v_review.ref);
    when 'feat' then
      update public.party_members pm set
        class_choices = private.class_choices_feat_mapped(pm.class_choices, v_review.ref, null),
        level_choices = private.level_choices_feat_mapped(pm.level_choices, v_review.ref, null)
       where pm.id = v_review.party_member_id;
    else
      -- A background is never missing: one somebody owns is cleared from the
      -- character by cleanup_background_references when its row goes, and a
      -- library background is not deleted in normal operation.
      raise exception 'Nothing to remove for this kind';
  end case;

  v_pending := private.review_party_member_content(v_review.party_member_id);
  perform private.seat_cleared_party_member(v_review.party_member_id);
  return v_pending;
end;
$_$;

create or replace function public.spend_from_sheet(p_campaign_id uuid, p_member_id uuid, p_batch_id text, p_slots jsonb, p_resources jsonb, p_innate jsonb) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_member public.party_members%rowtype;
  v_resources jsonb;
  v_slot record;
  v_resource record;
  v_use record;
  v_at record;
  v_entry jsonb;
  v_inserted int;
begin
  if p_batch_id is null or length(p_batch_id) = 0 then
    raise exception 'spend_from_sheet: a batch id is required';
  end if;
  if jsonb_typeof(p_slots) is distinct from 'array' or jsonb_typeof(p_resources) is distinct from 'array' or jsonb_typeof(p_innate) is distinct from 'array' then
    raise exception 'spend_from_sheet: slots, resources and innate must be arrays';
  end if;

  -- The row is locked first, so a player's own write to it waits for this one, or this one for theirs: neither is lost.
  select pm.* into v_member
    from public.party_members pm
   where pm.id = p_member_id and pm.campaign_id = p_campaign_id
     for update;
  if not found then
    raise exception 'spend_from_sheet: no such member in this campaign';
  end if;
  v_resources := v_member.class_resources;

  insert into public.fight_sheet_spends (campaign_id, party_member_id, batch_id)
  values (p_campaign_id, p_member_id, p_batch_id)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  -- A slot spent at a level is the first unspent slot there in the pool it was cast from, else in any pool (as `allySlotSpend` picks).
  -- A level the sheet no longer has an unspent slot at takes nothing: the player already marked it.
  for v_slot in select * from jsonb_to_recordset(p_slots) as s(level int, pool text, count int) loop
    if v_slot.count is null or v_slot.count < 1 or v_slot.level is null then
      raise exception 'spend_from_sheet: a slot spend needs a level and a positive count';
    end if;
    for i in 1..v_slot.count loop
      select s ->> 'pool' as pool, (s ->> 'used')::int as used into v_at
        from jsonb_array_elements(public.spell_slots(v_member)) with ordinality as e(s, ord)
       where (s ->> 'level')::int = v_slot.level and (s ->> 'used')::int < (s ->> 'max')::int
       order by (s ->> 'pool' = coalesce(v_slot.pool, 'spellcasting')) desc, e.ord
       limit 1;
      exit when not found;
      v_member.spell_slots_used := private.slots_marked(v_member.spell_slots_used, v_at.pool, v_slot.level, v_at.used + 1);
    end loop;
  end loop;

  -- Uses come off the pool as it stands, never below none; a pool never stored starts full.
  for v_resource in select * from jsonb_to_recordset(p_resources) as r(key text, count int, fresh jsonb) loop
    if v_resource.key is null or v_resource.count is null or v_resource.count < 1 or jsonb_typeof(v_resource.fresh) is distinct from 'object' then
      raise exception 'spend_from_sheet: a resource spend needs a key, a positive count and a fresh entry';
    end if;
    v_entry := coalesce(v_resources -> v_resource.key, v_resource.fresh);
    v_resources := jsonb_set(
      v_resources,
      array[v_resource.key],
      jsonb_set(v_entry, '{current}', to_jsonb(greatest(coalesce((v_entry ->> 'current')::int, 0) - v_resource.count, 0)))
    );
  end loop;

  update public.party_members
     set spell_slots_used = v_member.spell_slots_used, class_resources = v_resources
   where id = p_member_id and campaign_id = p_campaign_id
     and (spell_slots_used is distinct from v_member.spell_slots_used or class_resources is distinct from v_resources);

  -- A daily grant of this member's: its uses as they stand, never below none.
  for v_use in select * from jsonb_to_recordset(p_innate) as u("spellRowId" uuid, count int) loop
    if v_use."spellRowId" is null or v_use.count is null or v_use.count < 1 then
      raise exception 'spend_from_sheet: an innate spend needs a spell row and a positive count';
    end if;
    update public.character_spells
       set uses_remaining = greatest(uses_remaining - v_use.count, 0)
     where id = v_use."spellRowId" and party_member_id = p_member_id and uses_remaining is not null;
  end loop;

  -- A retry comes within seconds, and an owed record is settled by the fight's next batch: a month is far past either.
  delete from public.fight_sheet_spends where created_at < now() - interval '30 days';

  return true;
end;
$$;
