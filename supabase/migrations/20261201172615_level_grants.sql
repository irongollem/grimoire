-- A level is a grant: handed out by the DM, spent by the player (#1298, #1292 family C).
--
-- 1. Where does this fact live today? Split over two columns of `party_members`: `unspent_levels`, a counter anybody who may update the
--    character could raise, and `level_choices`, an object keyed by the ordinal of each spent level.
-- 2. Why can no existing table hold it? A level is many per character and has a life of its own: who handed it out and when, whether it
--    was taken back, and, once spent, what it gave. No table holds rows of that shape.
-- 3. What does it replace? Both columns, dropped here. `public.unspent_levels` and `public.level_choices` answer them as computed
--    fields (as `level` does), so a reader asks for them by name.
--
-- The rules (the maintainer's decisions on #1298): the DM hands out levels, to one character or to everyone; experience and milestones
-- are reasons to, never a level by themselves; a level not yet spent can be taken back; a character that joins a campaign arrives holding
-- levels up to `campaigns.party_level`. A character in no campaign has no DM, so its owner gives it levels. Undoing a spent level gives
-- it back unspent, to spend again.

create table public.level_grants (
  id uuid primary key default gen_random_uuid(),
  party_member_id uuid not null references public.party_members(id) on delete cascade,
  source text not null check (source in ('start', 'table', 'dm', 'owner')),
  granted_by uuid references auth.users(id) on delete set null,
  taken_back_at timestamptz,
  level smallint check (level between 1 and 20),
  record jsonb check (jsonb_typeof(record) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint level_grants_one_per_level unique (party_member_id, level),
  constraint level_grants_taken_back_is_unspent check (taken_back_at is null or level is null),
  constraint level_grants_record_is_spent check (record is null or level is not null)
);
create index level_grants_granted_by_idx on public.level_grants (granted_by);

comment on table public.level_grants is 'The levels a character has been given. Unspent while `level` is null and it was not taken back; once spent, `level` is which level it became and `record` what that level gave.';
comment on column public.level_grants.source is 'start: the level a character is made with. table: levels given on joining a campaign, up to its party level. dm: handed out. owner: taken by the owner of a character in no campaign.';
comment on column public.level_grants.granted_by is 'Who gave it; null when no person did (start, table) or the account is gone.';
comment on column public.level_grants.level is 'The spent level it became (the ordinal among the levels spent on classes); null while unspent.';
comment on column public.level_grants.record is 'What the level gave (a LevelChoiceEntry), which undoing it reads; null when the level was spent before levels were recorded.';

create trigger level_grants_updated_at
  before update on public.level_grants
  for each row execute procedure update_updated_at();

-- Read with the character; written only by the functions below.
alter table public.level_grants enable row level security;
create policy level_grants_select on public.level_grants for select
  using (exists (select 1 from public.party_members pm where pm.id = level_grants.party_member_id));
create policy level_grants_insert on public.level_grants for insert with check (false);
create policy level_grants_update on public.level_grants for update using (false);
create policy level_grants_delete on public.level_grants for delete using (false);
grant select on public.level_grants to authenticated;
grant select, insert, update, delete on public.level_grants to service_role;

-- Every level a character has today: the spent ones with their record, then the unspent.
insert into public.level_grants (party_member_id, source, level, record, created_at)
select pm.id, 'start', n, case when jsonb_typeof(pm.level_choices -> n::text) = 'object' then pm.level_choices -> n::text end, pm.created_at
  from public.party_members pm,
       lateral generate_series(1, least(20, (select coalesce(sum(cc.levels), 0)::integer from public.character_classes cc where cc.party_member_id = pm.id))) n;
insert into public.level_grants (party_member_id, source, created_at)
select pm.id, 'start', pm.created_at from public.party_members pm, lateral generate_series(1, pm.unspent_levels);

drop trigger party_members_level_cap on public.party_members;
drop trigger party_members_review_content_update on public.party_members;
alter table public.party_members drop column unspent_levels, drop column level_choices;
create trigger party_members_review_content_update after update on public.party_members
  for each row when (new.campaign_id is distinct from old.campaign_id or new.owner_user_id is distinct from old.owner_user_id
    or new.species_id is distinct from old.species_id or new.background_id is distinct from old.background_id
    or (new.class_choices -> 'feats') is distinct from (old.class_choices -> 'feats')
    or (new.class_choices -> 'granted_features') is distinct from (old.class_choices -> 'granted_features'))
  execute function public.review_content_of_party_member();

-- ── Reading ─────────────────────────────────────────────────────────────────

create function public.unspent_levels(p public.party_members) returns integer
    language sql stable
    set search_path to ''
    as $$
  select count(*)::integer from public.level_grants g where g.party_member_id = p.id and g.level is null and g.taken_back_at is null;
$$;
comment on function public.unspent_levels(public.party_members) is 'The levels a character holds and has not spent. Served by PostgREST as the computed field `unspent_levels`.';

create function public.level_choices(p public.party_members) returns jsonb
    language sql stable
    set search_path to ''
    as $$
  select coalesce(jsonb_object_agg(g.level::text, g.record), '{}'::jsonb) from public.level_grants g
   where g.party_member_id = p.id and g.record is not null;
$$;
comment on function public.level_choices(public.party_members) is 'What each spent level gave, by level ("4": LevelChoiceEntry). Served by PostgREST as the computed field `level_choices`.';

create or replace function public.level(p public.party_members) returns integer
    language sql stable
    set search_path to ''
    as $$
  select public.unspent_levels(p) + coalesce((select sum(cc.levels) from public.character_classes cc where cc.party_member_id = p.id), 0)::integer;
$$;

revoke execute on function public.unspent_levels(public.party_members), public.level_choices(public.party_members) from public, anon;
grant execute on function public.unspent_levels(public.party_members), public.level_choices(public.party_members) to authenticated, service_role;

-- ── Giving ──────────────────────────────────────────────────────────────────

create function private.add_levels(p_member_id uuid, p_count integer, p_source text, p_by uuid) returns void
    language sql
    set search_path to ''
    as $$
  insert into public.level_grants (party_member_id, source, granted_by, created_at)
  select p_member_id, p_source, p_by, clock_timestamp() from generate_series(1, p_count);
$$;

-- Levels spent above `p_spent` are unspent again: their class rows are gone.
create function private.free_levels_above(p_member_id uuid, p_spent integer) returns integer
    language plpgsql
    set search_path to ''
    as $$
declare
  v_freed integer;
begin
  update public.level_grants set level = null, record = null where party_member_id = p_member_id and level > p_spent;
  get diagnostics v_freed = row_count;
  return v_freed;
end;
$$;

-- A new character starts with a level, and one that joins a campaign holds levels up to the party's. At commit, so a copy or a restore
-- that brings the character's own levels in the same transaction is not given more, below the party's level or not.
create function private.settle_arrival_levels() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_member public.party_members%rowtype;
  v_level integer;
  v_party integer;
begin
  select * into v_member from public.party_members where id = new.id for update;
  if not found then return null; end if;
  v_level := public.level(v_member);
  if v_level = 0 then
    perform private.add_levels(v_member.id, 1, 'start', null);
    v_level := 1;
  elsif tg_op = 'INSERT' then
    return null;
  end if;
  select c.party_level into v_party from public.campaigns c where c.id = v_member.campaign_id;
  if v_party > v_level then
    perform private.add_levels(v_member.id, v_party - v_level, 'table', null);
  end if;
  return null;
end;
$$;
create constraint trigger party_members_arrival_levels_insert after insert on public.party_members
  deferrable initially deferred for each row execute function private.settle_arrival_levels();
create constraint trigger party_members_arrival_levels_move after update of campaign_id on public.party_members
  deferrable initially deferred for each row when (new.campaign_id is not null and new.campaign_id is distinct from old.campaign_id)
  execute function private.settle_arrival_levels();

-- Who may hand a character levels, and take one back: the DM of its table, or, in no campaign, whoever it belongs to. Total: true or false.
create function private.may_grant_levels(p_member public.party_members) returns boolean
    language sql stable
    set search_path to ''
    as $$
  select coalesce(case when p_member.campaign_id is not null then private.is_campaign_dm(p_member.campaign_id)
                       else p_member.owner_user_id = (select auth.uid())
                            or (p_member.owner_user_id is null and p_member.user_id = (select auth.uid())) end, false);
$$;

create function public.grant_levels(p_member_id uuid, p_count integer default 1) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_member public.party_members%rowtype;
begin
  -- The decision is made on the row as it is locked; a character the caller may not act on and one that is not there are refused alike.
  select * into v_member from public.party_members where id = p_member_id for update;
  if not found or not private.may_grant_levels(v_member) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_count is null or p_count < 1 then
    raise exception 'grant_levels: a positive count is required' using errcode = '22023';
  end if;
  if public.level(v_member) + p_count > 20 then
    raise exception 'A character cannot pass level 20' using errcode = '22023';
  end if;
  perform private.add_levels(p_member_id, p_count, case when v_member.campaign_id is null then 'owner' else 'dm' end, (select auth.uid()));
end;
$$;

-- One level for everybody at the table who is not fallen and not level 20. Where the table levels by milestone, the party's level follows
-- the lowest character, so a newcomer arrives beside them.
create function public.grant_level_to_party(p_campaign_id uuid) returns integer
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_member public.party_members%rowtype;
  v_given integer := 0;
begin
  if not coalesce(private.is_campaign_dm(p_campaign_id), false) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  for v_member in
    select pm.* from public.party_members pm
     where pm.campaign_id = p_campaign_id
       and not exists (select 1 from public.character_memorials m where m.party_member_id = pm.id and m.restored_at is null)
     order by pm.id for update
  loop
    if public.level(v_member) < 20 then
      perform private.add_levels(v_member.id, 1, 'dm', (select auth.uid()));
      v_given := v_given + 1;
    end if;
  end loop;
  if v_given > 0 and not exists (
    select 1 from public.campaign_rules r where r.campaign_id = p_campaign_id and r.rule_key = 'xp_levelling' and r.enabled
  ) then
    update public.campaigns c set party_level = l.lowest
      from (select min(public.level(pm)) as lowest from public.party_members pm
             where pm.campaign_id = p_campaign_id
               and not exists (select 1 from public.character_memorials m where m.party_member_id = pm.id and m.restored_at is null)) l
     where c.id = p_campaign_id and l.lowest between coalesce(c.party_level, 1) + 1 and 20;
  end if;
  return v_given;
end;
$$;

-- Takes back the newest level not spent. A spent level stays.
create function public.take_back_level(p_member_id uuid) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_member public.party_members%rowtype;
begin
  select * into v_member from public.party_members where id = p_member_id for update;
  if not found or not private.may_grant_levels(v_member) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if public.level(v_member) <= 1 then
    raise exception 'A character keeps its first level' using errcode = '22023';
  end if;
  update public.level_grants set taken_back_at = now()
   where id = (select g.id from public.level_grants g
                where g.party_member_id = p_member_id and g.level is null and g.taken_back_at is null
                order by g.created_at desc, g.id desc limit 1);
  if not found then
    raise exception 'Every level this character has is already spent' using errcode = '22023';
  end if;
end;
$$;

-- A restored backup or bundle brings the character's own levels in place of the ones its arrival gave.
create function public.restore_level_grants(p_member_id uuid, p_grants jsonb) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_member public.party_members%rowtype;
begin
  select * into v_member from public.party_members where id = p_member_id for update;
  if not found or not private.may_grant_levels(v_member) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if jsonb_typeof(p_grants) is distinct from 'array' then
    raise exception 'restore_level_grants: a list is required' using errcode = '22023';
  end if;
  delete from public.level_grants where party_member_id = p_member_id;
  insert into public.level_grants (party_member_id, source, taken_back_at, level, record, created_at)
  select p_member_id, coalesce(g.source, 'start'), g.taken_back_at, g.level, g.record, coalesce(g.created_at, now())
    from jsonb_to_recordset(p_grants) as g(source text, taken_back_at timestamptz, level smallint, record jsonb, created_at timestamptz);
end;
$$;

revoke execute on function private.add_levels(uuid, integer, text, uuid), private.free_levels_above(uuid, integer), private.settle_arrival_levels(),
  private.may_grant_levels(public.party_members) from public, anon;
revoke execute on function public.grant_levels(uuid, integer), public.grant_level_to_party(uuid), public.take_back_level(uuid), public.restore_level_grants(uuid, jsonb) from public, anon;
grant execute on function public.grant_levels(uuid, integer), public.grant_level_to_party(uuid), public.take_back_level(uuid), public.restore_level_grants(uuid, jsonb) to authenticated, service_role;

-- ── The cap, the ring, the demo ─────────────────────────────────────────────

create or replace function private.guard_level_cap() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_level integer;
begin
  select public.level(pm) into v_level from public.party_members pm where pm.id = new.party_member_id;
  if v_level > 20 then
    raise exception 'A character cannot pass level 20 (this one would be level %)', v_level using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger level_grants_level_cap after insert or update of party_member_id, level, taken_back_at on public.level_grants
  deferrable initially deferred for each row execute function private.guard_level_cap();

create trigger level_grants_signal_insert after insert on public.level_grants referencing new table as changed
  for each statement execute function public.signal_parent_change('party_members', 'party_member_id');
create trigger level_grants_signal_update after update on public.level_grants referencing old table as left_rows new table as changed
  for each statement execute function public.signal_parent_change('party_members', 'party_member_id');
create trigger level_grants_signal_delete after delete on public.level_grants referencing old table as changed
  for each statement execute function public.signal_parent_change('party_members', 'party_member_id');

insert into private.demo_campaign_tables (table_name, tier, parent_column, parent_table, copy, reason)
values ('level_grants', 2, 'party_member_id', 'party_members', true, null);

-- ── Spending, undoing, copying ──────────────────────────────────────────────

drop function private.level_choices_feat_mapped(jsonb, text, text);
-- One level's record with a feat's id replaced (or removed, when p_new is null).
create function private.level_record_feat_mapped(p_record jsonb, p_old text, p_new text) returns jsonb
    language sql immutable
    set search_path to ''
    as $$
  select case when jsonb_typeof(p_record -> 'record') = 'object' then
    jsonb_set(
      jsonb_set(p_record, '{record,feats}', private.text_array_mapped(p_record -> 'record' -> 'feats', p_old, p_new)),
      '{record,choices}', coalesce((
        select jsonb_object_agg(c.key,
                 case when jsonb_typeof(c.value) = 'object'
                      then jsonb_set(c.value, '{added}', private.text_array_mapped(c.value -> 'added', p_old, p_new))
                      else c.value end)
          from jsonb_each(case when jsonb_typeof(p_record -> 'record' -> 'choices') = 'object'
                               then p_record -> 'record' -> 'choices' else '{}'::jsonb end) as c), '{}'::jsonb))
  else p_record end;
$$;
revoke execute on function private.level_record_feat_mapped(jsonb, text, text) from public, anon, authenticated;


create or replace function private.repoint_party_member_content(p_party_member_id uuid, p_kind text, p_old text, p_new text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_prev_limits text := current_setting('grimoire.spell_limits', true);
  v_moved integer;
begin
  if p_old = p_new then
    return;
  end if;
  case p_kind
    when 'species' then
      update public.party_members set species_id = p_new
       where id = p_party_member_id and species_id = p_old;
      get diagnostics v_moved = row_count;
    when 'background' then
      update public.party_members set background_id = p_new
       where id = p_party_member_id and background_id = p_old;
      get diagnostics v_moved = row_count;
    when 'class' then
      update public.character_classes set class_definition_id = p_new::uuid, class_definition_kind = 'custom'
       where party_member_id = p_party_member_id and class_definition_id = p_old::uuid;
      get diagnostics v_moved = row_count;
    when 'subclass' then
      update public.character_classes set subclass_definition_id = p_new::uuid
       where party_member_id = p_party_member_id and subclass_definition_id = p_old::uuid;
      get diagnostics v_moved = row_count;
    when 'spell' then
      perform set_config('grimoire.spell_limits', 'suspended', true);
      update public.character_spells set spell_id = p_new
       where party_member_id = p_party_member_id and spell_id = p_old;
      get diagnostics v_moved = row_count;
      perform set_config('grimoire.spell_limits', coalesce(v_prev_limits, ''), true);
    when 'feat' then
      update public.party_members pm set
        class_choices = private.class_choices_feat_mapped(pm.class_choices, p_old, p_new)
       where pm.id = p_party_member_id;
      get diagnostics v_moved = row_count;
      update public.level_grants g set record = private.level_record_feat_mapped(g.record, p_old, p_new)
       where g.party_member_id = p_party_member_id and g.record is not null;
    else
      raise exception 'Unknown content kind %', p_kind;
  end case;
  -- Its callers go on to treat the character as pointing at p_new. If nothing
  -- moved (a trigger that returned NULL would do it) that would leave the
  -- character on the original with nobody asked about it.
  if v_moved = 0 then
    raise exception 'Nothing on this character points at that';
  end if;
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
  v_grant uuid;
begin
  select * into v_member from public.party_members
  where id = p_member_id
    and (owner_user_id = v_uid or (owner_user_id is null and user_id = v_uid) or private.is_campaign_dm(campaign_id))
  for update;
  if not found then
    raise exception 'apply_level_up: not authorized for member %', p_member_id using errcode = '42501';
  end if;
  -- The level is one the character was given and has not spent; the client says what it becomes, never that there is one.
  if p_member_update is null then
    raise exception 'apply_level_up: a member update is required';
  end if;
  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  if v_spent >= 20 then
    raise exception 'apply_level_up: a character cannot pass level 20';
  end if;
  perform private.free_levels_above(p_member_id, v_spent);
  select g.id into v_grant from public.level_grants g
   where g.party_member_id = p_member_id and g.level is null and g.taken_back_at is null
   order by g.created_at, g.id limit 1 for update;
  if not found then
    raise exception 'This character has no level to spend' using errcode = '22023';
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
    max_hp = case when p_member_update ? 'max_hp' then (p_member_update->>'max_hp')::int else max_hp end,
    current_hp = case when p_member_update ? 'current_hp' then (p_member_update->>'current_hp')::int else current_hp end,
    str = case when p_member_update ? 'str' then (p_member_update->>'str')::int else str end,
    dex = case when p_member_update ? 'dex' then (p_member_update->>'dex')::int else dex end,
    con = case when p_member_update ? 'con' then (p_member_update->>'con')::int else con end,
    "int" = case when p_member_update ? 'int' then (p_member_update->>'int')::int else "int" end,
    wis = case when p_member_update ? 'wis' then (p_member_update->>'wis')::int else wis end,
    cha = case when p_member_update ? 'cha' then (p_member_update->>'cha')::int else cha end,
    class_choices = case when p_member_update ? 'class_choices' then p_member_update->'class_choices' else class_choices end,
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

  update public.level_grants set level = v_spent + 1, record = case when jsonb_typeof(p_member_update -> 'level_record') = 'object' then p_member_update -> 'level_record' end
   where id = v_grant;

  if p_class_op->>'op' = 'add' then
    insert into public.character_classes
      (party_member_id, class_name, class_definition_id, class_definition_kind,
       subclass_name, subclass_definition_id, subclass_variant, levels, is_primary, sort_order)
    values (p_member_id, v_class_name, v_definition_id, v_definition_kind,
      p_class_op->>'subclass_name', nullif(p_class_op->>'subclass_definition_id', '')::uuid,
      nullif(p_class_op->>'subclass_variant', ''), v_new_class_level,
      coalesce((p_class_op->>'is_primary')::boolean, false),
      coalesce((p_class_op->>'sort_order')::int, 0))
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

drop function private.undo_top_level(uuid, boolean);
create function private.undo_top_level(p_member_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $_$
declare
  v_pm public.party_members%rowtype;
  v_spent integer;
  v_entry jsonb;
  v_record jsonb;
  v_row public.character_classes%rowtype;
  v_choices jsonb;
  v_skills jsonb;
  v_key text;
  v_change jsonb;
  v_masteries text[];
  v_tools text[];
  v_languages text[];
  v_saves text[];
  v_new_max integer;
  v_learned text[];
  v_kept text[];
  v_next_primary uuid;
begin
  select * into v_pm from public.party_members where id = p_member_id;
  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  if v_spent = 0 then return false; end if;
  select g.record into v_entry from public.level_grants g where g.party_member_id = p_member_id and g.level = v_spent;
  if v_entry is null then return false; end if;
  select * into v_row from public.character_classes
   where party_member_id = p_member_id and class_definition_id = private.try_uuid(v_entry ->> 'class_definition_id')
   limit 1;
  if not found then return false; end if;
  v_record := coalesce(v_entry -> 'record', '{}');

  -- What the level picked.
  v_choices := private.revert_level_choices(v_pm.class_choices, v_record);

  -- Its skill changes go back to what they were.
  v_skills := coalesce(v_pm.skill_proficiencies, '{}');
  for v_key, v_change in select key, value from jsonb_each(coalesce(v_entry -> 'skills', '{}')) loop
    if v_change -> 'from' is null or jsonb_typeof(v_change -> 'from') = 'null' then v_skills := v_skills - v_key;
    else v_skills := jsonb_set(v_skills, array[v_key], v_change -> 'from'); end if;
  end loop;

  -- Weapon masteries: what it added goes, what it removed comes back.
  v_masteries := array(select m from unnest(coalesce(v_pm.weapon_masteries, '{}')) m
                         where m <> all (private.json_text_array(v_entry -> 'masteries' -> 'added')));
  v_masteries := v_masteries || array(select m from unnest(private.json_text_array(v_entry -> 'masteries' -> 'removed')) m
                                        where m <> all (v_masteries));

  -- Tools, languages and saving throws it granted.
  v_tools := array(select t from unnest(coalesce(v_pm.tool_proficiencies, '{}')) t
                    where t <> all (private.json_text_array(v_entry -> 'new_class_profs')
                                    || private.json_text_array(v_entry -> 'granted_profs' -> 'tools')));
  v_languages := array(select l from unnest(coalesce(v_pm.languages, '{}')) l
                        where l <> all (private.json_text_array(v_entry -> 'granted_profs' -> 'languages')));
  v_saves := array(select s from unnest(coalesce(v_pm.saving_throw_proficiencies, '{}')) s
                    where s <> all (private.json_text_array(v_entry -> 'saves')));

  v_new_max := greatest(1, v_pm.max_hp - coalesce((v_entry ->> 'hp_gained')::integer, 0));

  -- Spells the level learned or its features added, unless an earlier level also lists them. Only the copies a level
  -- writes: this class's own, or a feat's taken at a level. A species', an item's or another source's copy of the same
  -- spell is a separate row (the key is member, spell and source) and is never a level's to take.
  v_learned := private.json_text_array(v_entry -> 'spells_learned') || private.json_text_array(v_entry -> 'cantrips_learned')
            || private.json_text_array(v_entry -> 'feature_spells');
  select coalesce(array_agg(s), '{}') into v_kept
    from public.level_grants e,
         unnest(private.json_text_array(e.record -> 'spells_learned') || private.json_text_array(e.record -> 'cantrips_learned')
                || private.json_text_array(e.record -> 'feature_spells')) s
   where e.party_member_id = p_member_id and e.level < v_spent;
  delete from public.character_spells
   where party_member_id = p_member_id and spell_id = any (v_learned) and spell_id <> all (v_kept)
     and (source_type = 'feat' or (source_type = 'class' and source_class_id = v_row.id));

  update public.party_members set
    str = str - coalesce((v_record -> 'abilityIncreases' ->> 'str')::integer, 0),
    dex = dex - coalesce((v_record -> 'abilityIncreases' ->> 'dex')::integer, 0),
    con = con - coalesce((v_record -> 'abilityIncreases' ->> 'con')::integer, 0),
    "int" = "int" - coalesce((v_record -> 'abilityIncreases' ->> 'int')::integer, 0),
    wis = wis - coalesce((v_record -> 'abilityIncreases' ->> 'wis')::integer, 0),
    cha = cha - coalesce((v_record -> 'abilityIncreases' ->> 'cha')::integer, 0),
    max_hp = v_new_max,
    -- What its rules give (Dwarven Toughness) stands above the stored maximum: that part is not the undone level's to take.
    current_hp = least(current_hp, v_new_max + greatest(current_hp - v_pm.max_hp, 0)),
    class_choices = v_choices,
    skill_proficiencies = v_skills,
    weapon_masteries = v_masteries,
    tool_proficiencies = v_tools,
    languages = v_languages,
    saving_throw_proficiencies = v_saves
  where id = p_member_id;

  -- The level is the character's still, to spend again.
  perform private.free_levels_above(p_member_id, v_spent - 1);

  -- The class row loses the level; an emptied class goes, and a new primary is named if it was the primary.
  if v_row.levels <= 1 then
    if v_row.is_primary then
      select id into v_next_primary from public.character_classes
       where party_member_id = p_member_id and id <> v_row.id order by sort_order, created_at limit 1;
    end if;
    delete from public.character_spells where party_member_id = p_member_id and source_class_id = v_row.id;
    delete from public.character_classes where id = v_row.id;
    if v_next_primary is not null then
      update public.character_classes set is_primary = true where id = v_next_primary;
    end if;
  else
    update public.character_classes set
      levels = levels - 1,
      hit_dice_used = least(hit_dice_used, levels - 1),
      subclass_name = case when v_entry ? 'subclass' then null else subclass_name end,
      subclass_definition_id = case when v_entry ? 'subclass' then null else subclass_definition_id end,
      subclass_variant = case when v_entry ? 'subclass' or v_entry ? 'subclass_variant' then null else subclass_variant end
    where id = v_row.id;
  end if;
  return true;
end;
$_$;
revoke execute on function private.undo_top_level(uuid) from public, anon, authenticated;

create or replace function private.undo_levels_down_to(p_member_id uuid, p_floor integer) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_spent integer;
begin
  loop
    select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
    exit when v_spent < p_floor;
    exit when not private.undo_top_level(p_member_id);
  end loop;
  return v_spent;
end;
$$;

create or replace function public.apply_de_level(p_member_id uuid, p_expected_spent integer) RETURNS void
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

  select coalesce(sum(levels), 0) into v_spent from public.character_classes where party_member_id = p_member_id;
  if v_spent is distinct from p_expected_spent then
    raise exception 'This character changed since the page was opened. Reload it and try again.' using errcode = '40001';
  end if;
  if v_spent <= 1 then
    raise exception 'apply_de_level: a character''s last class level is not taken back here' using errcode = '22023';
  end if;

  if not private.undo_top_level(p_member_id) then
    raise exception 'apply_de_level: level % has no record to take back', v_spent using errcode = '22023';
  end if;
end;
$$;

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
  v_lost integer;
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
      v_floor := (select min(e.level) from public.level_grants e
                   where e.party_member_id = v_review.party_member_id
                     and e.record ->> 'class_definition_id' = v_review.ref
                     and coalesce((e.record ->> 'is_new_class')::boolean, false));
      if v_floor is not null then
        perform private.undo_levels_down_to(v_review.party_member_id, v_floor);
      end if;
      -- What the records could not account for (an old character, a level with no record): the class's remaining
      -- levels are refunded and its row goes, with nothing else touched. Its class spells go first: a spell learned
      -- through a class that no longer exists has no source, and the spell triggers would raise on a class they
      -- cannot read.
      select coalesce(sum(cc.levels), 0) into v_lost from public.character_classes cc
       where cc.party_member_id = v_review.party_member_id and cc.class_definition_id = private.try_uuid(v_review.ref);
      delete from public.character_spells
       where party_member_id = v_review.party_member_id
         and source_class_id in (
           select cc.id from public.character_classes cc
            where cc.party_member_id = v_review.party_member_id
              and cc.class_definition_id = private.try_uuid(v_review.ref));
      delete from public.character_classes
       where party_member_id = v_review.party_member_id
         and class_definition_id = private.try_uuid(v_review.ref);
      v_lost := v_lost - private.free_levels_above(v_review.party_member_id,
        (select coalesce(sum(cc.levels), 0)::integer from public.character_classes cc where cc.party_member_id = v_review.party_member_id));
      if v_lost > 0 then
        perform private.add_levels(v_review.party_member_id, v_lost, 'start', null);
      end if;
      -- With no class left there is nothing to have spent from.
      if not exists (select 1 from public.character_classes where party_member_id = v_review.party_member_id) then
        update public.party_members set spell_slots_used = '{}'::jsonb, temporary_spell_slots = '{}'::jsonb, resources_used = '{}'::jsonb
         where id = v_review.party_member_id;
      end if;
    when 'subclass' then
      -- The levels from the one that chose this subclass come off the same way, so what its levels gave goes too.
      v_floor := (select min(e.level) from public.level_grants e
                   where e.party_member_id = v_review.party_member_id
                     and e.record ? 'subclass'
                     and e.record ->> 'class_definition_id' in (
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
        class_choices = private.class_choices_feat_mapped(pm.class_choices, v_review.ref, null)
       where pm.id = v_review.party_member_id;
      update public.level_grants g set record = private.level_record_feat_mapped(g.record, v_review.ref, null)
       where g.party_member_id = v_review.party_member_id and g.record is not null;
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

create or replace function public.set_character_down(p_party_member_id uuid, p_kind text, p_game_date text DEFAULT NULL::text, p_real_date date DEFAULT NULL::date, p_account text DEFAULT NULL::text, p_last_blow text DEFAULT NULL::text, p_last_words text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid      uuid := auth.uid();
  v_pm       public.party_members%rowtype;
  v_is_dm    boolean;
  v_is_owner boolean;
  v_prior    public.character_memorials%rowtype;
  v_has      boolean;
  v_id       uuid;
begin
  select * into v_pm from public.party_members where id = p_party_member_id;
  if v_uid is null or not found or v_pm.campaign_id is null then
    raise exception 'Access denied';
  end if;
  v_is_dm := coalesce(private.is_campaign_dm(v_pm.campaign_id), false);
  v_is_owner := coalesce(v_pm.owner_user_id = v_uid, false);
  if not (v_is_dm or v_is_owner) then
    raise exception 'Access denied';
  end if;
  -- NULL-safe: "p_kind not in (...)" answers NULL for a NULL kind and would let it through.
  if p_kind is null or p_kind not in ('fallen', 'retired') then
    raise exception 'Unknown kind';
  end if;
  if p_kind = 'fallen' and not v_is_dm then
    raise exception 'Only the DM marks a character fallen';
  end if;
  if (p_account is not null or p_last_blow is not null) and not v_is_dm then
    raise exception 'Only the DM writes the account';
  end if;
  if p_last_words is not null and not v_is_owner then
    raise exception 'Only the player writes the last words';
  end if;

  select * into v_prior from public.character_memorials
   where party_member_id = p_party_member_id for update;
  v_has := found;
  if v_has and v_prior.restored_at is null then
    raise exception 'Already in the Hall of the Fallen';
  end if;

  insert into public.character_memorials as m (
    party_member_id, campaign_id, owner_user_id, marked_by, kind, restored_at,
    game_date, real_date, account, last_blow, last_words, survived_by,
    player_name, character_name, portrait_url, portrait_focal_point,
    species_name, class_name, level, campaign_name
  )
  select
    v_pm.id, v_pm.campaign_id, v_pm.owner_user_id, v_uid, p_kind, null,
    nullif(btrim(p_game_date), ''), coalesce(p_real_date, current_date),
    nullif(btrim(p_account), ''), nullif(btrim(p_last_blow), ''), nullif(btrim(p_last_words), ''),
    case when p_kind = 'fallen' then array(
      select o.name from public.party_members o
       where o.campaign_id = v_pm.campaign_id and o.id <> v_pm.id
         and not exists (select 1 from public.character_memorials x
                          where x.party_member_id = o.id and x.restored_at is null)
       order by o.sort_order, o.name)
    else '{}'::text[] end,
    -- The player as the table knew them at this moment: their seat name, else
    -- their username, else the name a DM typed for a DM-run character.
    coalesce(
      (select nullif(btrim(cm.display_name), '') from public.campaign_members cm
        where cm.campaign_id = v_pm.campaign_id and cm.user_id = v_pm.owner_user_id),
      (select nullif(btrim(p.username), '') from public.profiles p where p.user_id = v_pm.owner_user_id),
      nullif(btrim(v_pm.player_name), '')),
    v_pm.name, v_pm.portrait_url, v_pm.portrait_focal_point,
    coalesce(
      (select s.name from public.species s where s.id::text = v_pm.species_id),
      (select ls.name from public.library_species ls where ls.id::text = v_pm.species_id)),
    -- The class as the table knew it: every class the character held, the first-chosen one first. Read from the
    -- class rows, the only place a class lives (#1291).
    (select case
              when count(*) = 0 then null
              when count(*) = 1 then min(cc.class_name)
              else string_agg(cc.class_name || ' ' || cc.levels, ' / '
                              order by cc.is_primary desc, cc.sort_order, cc.created_at, cc.id)
            end
       from public.character_classes cc where cc.party_member_id = v_pm.id),
    public.level(v_pm),
    (select c.name from public.campaigns c where c.id = v_pm.campaign_id)
  on conflict (party_member_id) do update set
    campaign_id          = excluded.campaign_id,
    owner_user_id        = excluded.owner_user_id,
    marked_by            = excluded.marked_by,
    kind                 = excluded.kind,
    restored_at          = null,
    game_date            = excluded.game_date,
    real_date            = excluded.real_date,
    -- A field the caller did not send keeps what was written before the undo.
    account              = case when p_account is null then m.account else excluded.account end,
    last_blow            = case when p_last_blow is null then m.last_blow else excluded.last_blow end,
    last_words           = case when p_last_words is null then m.last_words else excluded.last_words end,
    survived_by          = excluded.survived_by,
    player_name          = excluded.player_name,
    character_name       = excluded.character_name,
    portrait_url         = excluded.portrait_url,
    portrait_focal_point = excluded.portrait_focal_point,
    species_name         = excluded.species_name,
    class_name           = excluded.class_name,
    level                = excluded.level,
    campaign_name        = excluded.campaign_name
  returning id into v_id;

  -- A character that fell before in another campaign: those mourners' rows
  -- belong to the old table.
  delete from public.memorial_mourners
   where memorial_id = v_id and campaign_id <> v_pm.campaign_id;

  -- Everyone at the table now is a mourner; the owner too, whatever their seat.
  insert into public.memorial_mourners (memorial_id, user_id, campaign_id)
  select v_id, u.user_id, v_pm.campaign_id
    from (select cm.user_id from public.campaign_members cm where cm.campaign_id = v_pm.campaign_id
          union
          select v_pm.owner_user_id where v_pm.owner_user_id is not null) u
  on conflict (memorial_id, user_id) do nothing;

  -- Each fall is announced afresh (the death notice reads tolled_at); the one
  -- who recorded it has already seen it.
  update public.memorial_mourners
     set tolled_at = case when user_id = v_uid then now() else null end
   where memorial_id = v_id;
end;
$$;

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
  -- Inserting the class rows ran the subclass sync, which wrote the grants
  -- afresh. The source's own rows say more (a grant that took over a pick
  -- remembers the pick), so they replace the fresh ones rather than doubling them.
  delete from public.character_spells
   where party_member_id = v_new_id and granted_by_subclass;
  insert into public.character_spells
    (party_member_id, spell_id, is_known, is_prepared, source_class_id,
     source_type, uses_per_day, uses_remaining, resets_on, source_label,
     always_prepared, casting_ability, granted_by_subclass,
     pick_was_prepared, pick_was_always_prepared)
  select v_new_id, cs.spell_id, cs.is_known, cs.is_prepared,
         (v_class_map ->> cs.source_class_id::text)::uuid,
         cs.source_type, cs.uses_per_day, cs.uses_remaining, cs.resets_on,
         cs.source_label, cs.always_prepared, cs.casting_ability, cs.granted_by_subclass,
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
