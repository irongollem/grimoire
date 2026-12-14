-- #1437 t11: a DM's ruling on a character's rolls ("advantage on your next roll, you have high ground").
--
-- One Fact, One Place:
--   1. Where does this fact live today? Nowhere. The DM's mode in the fight runner is an unpersisted per-roll toggle
--      (the roll being made now); a standing or next-roll ruling is a different fact and is stored nowhere.
--   2. Why can no existing table hold it? One already does: `party_members.active_effects` is "what lasts on the
--      character", it is already served to every roll through `rule_effects`, and a ruling is exactly that (a d20_mode
--      effect with an end). No table and no column; the entry carries `source: 'dm'`, an optional `reason` and ends
--      'next_roll' (used up by the roll) or 'dismissed' (until the DM removes it).
--   3. What does it replace? Nothing.
--
-- Because the player's row was directly writable (nothing stopped a PATCH of active_effects), a DM-only ruling would
-- be a ruling the player could rewrite or delete. So this migration also makes the definers the only writers of the
-- column: a BEFORE UPDATE trigger keeps the old value for the Data API roles, exactly as `guard_server_rolled` keeps
-- `server_rolled` false. The definers (put_spell_effect, end_active_effect, take_spellcasting_rest, the concentration
-- trigger, the two below) run as their owner, so current_user is not 'authenticated' inside them.

-- The entry shape: `next_roll` joins the ends; `source` is absent or 'dm'; `reason` is absent, null or short text.
create or replace function private.is_active_effects(p jsonb) returns boolean
  language sql immutable
  set search_path = ''
as $$
  select coalesce(jsonb_typeof(p) = 'array' and jsonb_array_length(p) <= 40 and not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) e
     where not coalesce(jsonb_typeof(e) = 'object'
       and e ->> 'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       and length(btrim(e ->> 'label')) between 1 and 200
       and jsonb_typeof(e -> 'effects') = 'array'
       and e ->> 'ends' in ('concentration', 'short_rest', 'long_rest', 'dismissed', 'next_roll')
       and (e ->> 'source' is null or e ->> 'source' = 'dm')
       and (jsonb_typeof(e -> 'reason') is null
            or jsonb_typeof(e -> 'reason') = 'null'
            or (jsonb_typeof(e -> 'reason') = 'string' and length(e ->> 'reason') <= 120)), false)), false);
$$;

-- Every roll that reads the rules reads what lasts too; a ruling says who gave it, why, and (for a next-roll grant)
-- whose claim a roll must win before it counts (`once_for` is the member the entry sits on).
create or replace function private.member_rule_effects(p_member_id uuid) returns jsonb
  language sql stable security definer
  set search_path = ''
as $$
  -- The custom rules first, then what lasts on the character (a spell, its DM): one list, so every roll that reads the rules reads both.
  select private.table_rule_effects(p_member_id) || coalesce((
    select jsonb_agg(jsonb_build_object(
             'rule_id', e.entry ->> 'id', 'value', null, 'label', e.entry ->> 'label', 'effects', e.entry -> 'effects',
             'source', e.entry ->> 'source', 'reason', e.entry ->> 'reason',
             'once_for', case when e.entry ->> 'ends' = 'next_roll' then pm.id::text else null end) order by e.n)
      from public.party_members pm, jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
     where pm.id = p_member_id and private.as_array(e.entry -> 'effects') <> '[]'::jsonb), '[]'::jsonb);
$$;

-- Only the DM of the character's campaign rules on a roll. A character in no campaign has no DM, so it is refused.
create or replace function public.grant_roll_ruling(p_member_id uuid, p_mode text, p_until text, p_reason text default null)
  returns jsonb
  language plpgsql security definer
  set search_path = ''
as $$
declare
  v_campaign uuid;
  v_reason text;
  v_entry jsonb;
begin
  select pm.campaign_id into v_campaign from public.party_members pm where pm.id = p_member_id;
  -- Not found and not the DM answer alike, so a stranger learns nothing about which characters exist.
  if not coalesce(private.is_campaign_dm(v_campaign), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('advantage', 'disadvantage') then
    raise exception 'A ruling gives advantage or disadvantage' using errcode = '22023';
  end if;
  if p_until is null or p_until not in ('next_roll', 'dismissed') then
    raise exception 'A ruling lasts for the next roll or until it is removed' using errcode = '22023';
  end if;
  v_reason := nullif(btrim(p_reason), '');
  if length(v_reason) > 120 then
    raise exception 'The reason is at most 120 characters' using errcode = '22023';
  end if;

  perform 1 from public.party_members pm where pm.id = p_member_id for update;
  v_entry := jsonb_build_object(
    'id', gen_random_uuid(), 'label', 'DM''s ruling', 'spell_id', null, 'by_member', null, 'source', 'dm',
    'reason', v_reason, 'ends', p_until,
    'effects', jsonb_build_array(jsonb_build_object('kind', 'd20_mode', 'test', jsonb_build_object('roll', 'any'), 'mode', p_mode)));
  -- One ruling per character: a new grant replaces the old.
  update public.party_members pm
     set active_effects = coalesce((select jsonb_agg(e.entry order by e.n)
                                      from jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
                                     where e.entry ->> 'source' is distinct from 'dm'), '[]'::jsonb) || v_entry
   where pm.id = p_member_id;
  return v_entry;
end;
$$;

-- A roll spends the next-roll grants it counted. A player can spend their own next-roll ruling without rolling: accepted.
-- This door is the player's (and the DM's) client, which scores its own rolls, and we do not police cheating at the table; a DM who sees it can grant again. Returns the ids that were still there, so a roll that lost the claim
-- (a second tab got there first) knows to be scored without them.
create or replace function public.take_next_roll_effects(p_member_id uuid, p_effect_ids uuid[])
  returns uuid[]
  language plpgsql security definer
  set search_path = ''
as $$
begin
  if not private.plays_or_runs(p_member_id) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return private.take_next_roll_effects_core(p_member_id, p_effect_ids);
end;
$$;

-- The spending itself, shared by the player's claim above and the fight server's below. In private, so nothing reaches it
-- except through one of the two doors.
create or replace function private.take_next_roll_effects_core(p_member_id uuid, p_effect_ids uuid[])
  returns uuid[]
  language plpgsql
  set search_path = ''
as $$
declare
  v_taken uuid[];
begin
  perform 1 from public.party_members pm where pm.id = p_member_id for update;
  select coalesce(array_agg((e.entry ->> 'id')::uuid), '{}') into v_taken
    from public.party_members pm, jsonb_array_elements(pm.active_effects) as e(entry)
   where pm.id = p_member_id and e.entry ->> 'ends' = 'next_roll'
     and (e.entry ->> 'id')::uuid = any (coalesce(p_effect_ids, '{}'));
  if cardinality(v_taken) > 0 then
    update public.party_members pm
       set active_effects = coalesce((select jsonb_agg(e.entry order by e.n)
                                        from jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
                                       where not ((e.entry ->> 'id')::uuid = any (v_taken))), '[]'::jsonb)
     where pm.id = p_member_id;
  end if;
  return v_taken;
end;
$$;

-- The fight server's door (encounter-command, service role): a roll Grimoire made on the server for a character spends the
-- next-roll rulings it counted, after the fight is saved. Invoker and granted to service_role only, like spend_from_sheet: the
-- edge function has no auth.uid() for plays_or_runs to judge, and it has already checked the caller is the fight's DM. Spending
-- an id that is gone is a no-op, so a retried write spends nothing twice. The spend comes after the roll is posted, so a
-- player's own claim in that window counts the same ruling once more (the server's spend then returns '{}'): accepted, as above.
create or replace function public.spend_next_roll_effects(p_member_id uuid, p_effect_ids uuid[])
  returns uuid[]
  language sql security invoker
  set search_path = ''
as $$ select private.take_next_roll_effects_core(p_member_id, p_effect_ids) $$;

-- As before, plus: a ruling is the DM's, so its player cannot end it.
create or replace function public.end_active_effect(p_member_id uuid, p_effect_id uuid) returns void
  language plpgsql security definer
  set search_path = ''
as $$
declare
  v_entry jsonb;
begin
  select e.entry into v_entry
    from public.party_members pm, jsonb_array_elements(pm.active_effects) as e(entry)
   where pm.id = p_member_id and e.entry ->> 'id' = p_effect_id::text;
  if not private.plays_or_runs(p_member_id) and not private.plays_or_runs(private.try_uuid(v_entry ->> 'by_member')) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if v_entry ->> 'source' = 'dm'
     and not coalesce(private.is_campaign_dm((select pm.campaign_id from public.party_members pm where pm.id = p_member_id)), false) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  update public.party_members pm
     set active_effects = coalesce((select jsonb_agg(e.entry order by e.n)
                                      from jsonb_array_elements(pm.active_effects) with ordinality as e(entry, n)
                                     where e.entry ->> 'id' <> p_effect_id::text), '[]'::jsonb)
   where pm.id = p_member_id;
end;
$$;

-- Two guards on what lasts on a character, in one trigger so their order is written down rather than alphabetical:
-- 1. The definers are the only writers. Not security definer, so current_user is the caller's role; the definers' own updates
--    run as their owner and pass. A signed-in role's write to the column is put back.
-- 2. A standing ruling is the DM's word at one table: it does not follow a character out of the campaign (a move, or the
--    campaign's deletion, whose ON DELETE SET NULL is an update of campaign_id and fires this too). It runs after 1, so a
--    signed-in PATCH of campaign_id and active_effects together cannot put back the ruling this drops.
create or replace function private.party_members_guard_active_effects() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.active_effects := old.active_effects;
  end if;
  if new.campaign_id is distinct from old.campaign_id then
    new.active_effects := coalesce((select jsonb_agg(e.entry order by e.n)
                                      from jsonb_array_elements(new.active_effects) with ordinality as e(entry, n)
                                     where e.entry ->> 'source' is distinct from 'dm'), '[]'::jsonb);
  end if;
  return new;
end;
$$;

drop trigger if exists party_members_guard_active_effects on public.party_members;
create trigger party_members_guard_active_effects
  before update of active_effects, campaign_id on public.party_members
  for each row execute function private.party_members_guard_active_effects();

revoke execute on function private.party_members_guard_active_effects() from public, anon, authenticated;
revoke execute on function private.take_next_roll_effects_core(uuid, uuid[]) from public, anon, authenticated;
grant execute on function private.take_next_roll_effects_core(uuid, uuid[]) to service_role;

revoke execute on function public.grant_roll_ruling(uuid, text, text, text) from public, anon;
grant execute on function public.grant_roll_ruling(uuid, text, text, text) to authenticated, service_role;
revoke execute on function public.take_next_roll_effects(uuid, uuid[]) from public, anon;
grant execute on function public.take_next_roll_effects(uuid, uuid[]) to authenticated;
revoke execute on function public.spend_next_roll_effects(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.spend_next_roll_effects(uuid, uuid[]) to service_role;

comment on column public.party_members.active_effects is 'What lasts on the character now: [{id, label, spell_id, by_member, source, reason, ends: concentration | short_rest | long_rest | dismissed | next_roll, effects: PassiveEffect[]}]. `effects` is the spell''s while_active as it was when cast. `source` is absent for a spell and ''dm'' for a DM''s ruling (`reason` is the DM''s words, at most 120 characters; a next_roll entry is spent by the roll that counts it). Served to every roll through rule_effects. Written only by definers (put_spell_effect, end_active_effect, grant_roll_ruling, take_next_roll_effects, take_spellcasting_rest, the concentration trigger) and the fight server (spend_next_roll_effects): a direct update from a signed-in role is ignored by party_members_guard_active_effects, which also drops the DM''s rulings when the character leaves the campaign.';
