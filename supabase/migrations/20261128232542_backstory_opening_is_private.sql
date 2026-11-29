-- A backstory's opening is private (#1290).
--
-- One Fact, One Place (CLAUDE.md):
--   1. Where the fact lives today: `party_members.player_description`. The column was added as a public blurb
--      ("so players can describe themselves to others", 20260429000001) and became the backstory's "Before play"
--      passage on 20 Nov 2026 (20261120033038), without its audience changing. `party_members_select` gives a
--      seated character's whole row to every member of the campaign, so every player could read every other
--      player's opening.
--   2. Why no existing table can hold it: row security is per row. A field only some readers of a row may see
--      cannot live on that row, and a column privilege would break every `select *` on party_members. The canon
--      (`canon_entries`, part 'backstory') belongs to one campaign, while the opening travels with the character
--      between campaigns and exists for a character in none. So it gets a row of its own, keyed to the character.
--   3. What it replaces: nothing is kept twice. Every existing `player_description` moves here and the column is
--      emptied; it goes back to being what it was added as, the public About.
--
-- Read and written by the character's owner (its creator while nobody owns it), the player seated at it, and the
-- campaign's DM. Nobody else, which is the point.

-- ── 1. The table ────────────────────────────────────────────────────────────
create table public.party_member_backstories (
  id uuid primary key default gen_random_uuid(),
  party_member_id uuid not null unique references public.party_members(id) on delete cascade,
  opening text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.party_member_backstories is
  'The private opening of a character''s backstory ("Before play"). One row per character; owner, seated player and DM only.';

create trigger party_member_backstories_updated_at
  before update on public.party_member_backstories
  for each row execute procedure update_updated_at();

-- ── 2. Who may read and write it ────────────────────────────────────────────
-- Total by construction: `exists` is true or false, never null, and each branch inside compares to auth.uid(),
-- which matches nothing when it is null.
create function private.can_read_backstory_opening(p_party_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.party_members pm
     where pm.id = p_party_member_id
       and (pm.owner_user_id = (select auth.uid())
            or (pm.owner_user_id is null and pm.user_id = (select auth.uid()))
            or (pm.campaign_id is not null and private.is_campaign_dm(pm.campaign_id))
            or exists (select 1 from public.campaign_members cm
                        where cm.party_member_id = pm.id and cm.user_id = (select auth.uid()))));
$$;

alter table public.party_member_backstories enable row level security;

create policy party_member_backstories_select on public.party_member_backstories
  for select using (private.can_read_backstory_opening(party_member_id));
create policy party_member_backstories_insert on public.party_member_backstories
  for insert with check (private.can_read_backstory_opening(party_member_id));
create policy party_member_backstories_update on public.party_member_backstories
  for update using (private.can_read_backstory_opening(party_member_id))
  with check (private.can_read_backstory_opening(party_member_id));
create policy party_member_backstories_delete on public.party_member_backstories
  for delete using (private.can_read_backstory_opening(party_member_id));

grant select, insert, update, delete on public.party_member_backstories to authenticated, service_role;

-- ── 3. Live: it rings its character's campaign ──────────────────────────────
create trigger party_member_backstories_signal_insert after insert on public.party_member_backstories
  referencing new table as changed for each statement
  execute procedure public.signal_parent_change('party_members', 'party_member_id');
create trigger party_member_backstories_signal_update after update on public.party_member_backstories
  referencing old table as left_rows new table as changed for each statement
  execute procedure public.signal_parent_change('party_members', 'party_member_id');
create trigger party_member_backstories_signal_delete after delete on public.party_member_backstories
  referencing old table as changed for each statement
  execute procedure public.signal_parent_change('party_members', 'party_member_id');

-- ── 4. The demo campaign copies it with its character ───────────────────────
insert into private.demo_campaign_tables (table_name, tier, parent_column, parent_table, copy, reason) values
  ('party_member_backstories', 2, 'party_member_id', 'party_members', true, null);

-- ── 5. Move what is there ───────────────────────────────────────────────────
insert into public.party_member_backstories (party_member_id, opening)
select pm.id, pm.player_description
  from public.party_members pm
 where pm.player_description is not null and btrim(pm.player_description) <> '';

update public.party_members set player_description = null where player_description is not null;

comment on column public.party_members.player_description is
  'The public About: how the character presents to the party. Every campaign member reads it. The private backstory opening is party_member_backstories.opening (#1290).';

-- ── 6. A copied character keeps its opening ─────────────────────────────────
-- Restated whole from 20261008225424 with the one insert before the return. "Play this character", the Hall of
-- Heroes and every other copy go through here; the column used to ride along in the row itself.
CREATE OR REPLACE FUNCTION private.copy_party_member(p_source_id uuid, p_overrides jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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

  -- The private opening of the backstory goes with the character (#1290).
  insert into public.party_member_backstories (party_member_id, opening)
  select v_new_id, b.opening
    from public.party_member_backstories b
   where b.party_member_id = p_source_id;

  return v_new_id;
end;
$function$;
