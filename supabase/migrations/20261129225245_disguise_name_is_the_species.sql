-- A disguise's name is its species' name (#1292 PR 1, the part #1310 left).
--
-- One Fact, One Place (CLAUDE.md):
--   1. Where the fact lives: `species.name`, reached through `party_members.disguise_species_id`.
--      `party_members.disguise_race` held a copy, written by `set_shapeshifter_appearance` and by the sheet's species
--      picker, and never anything else: there is no way to type a disguise.
--   2. Nothing new is stored.
--   3. It replaces `disguise_race`, dropped here with its three writers and readers moved. A viewer who is shown the
--      disguise already loads the disguise species by id (`getDisplaySpeciesId`), so the name comes from that row.
--
-- `party_members.deity` is not this case and stays: it is the character's own words for their god, and the player may
-- link a campaign deity beside it (`deity_id`). A linked deity the DM later hides could not be read back by the
-- player, so the name cannot come through the link.

-- The species id is text, as `disguise_species_id` is: a disguise may be a library species (`srd_human`,
-- `grimoire_2024_aasimar`), and the uuid parameter refused every one of them, so a player could only disguise as a
-- campaign's own species. An id that names no species in either table is refused.
drop function public.set_shapeshifter_appearance(uuid, uuid);
create function public.set_shapeshifter_appearance(member_id uuid, target_species text)
 returns void
 language plpgsql
 set search_path to 'public'
as $function$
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
  if not exists (select 1 from library_species where id = target_species)
     and not exists (select 1 from species where id::text = target_species) then
    raise exception 'No such species' using errcode = '22023';
  end if;
  update party_members set disguise_species_id = target_species where id = member_id;
end;
$function$;
revoke execute on function public.set_shapeshifter_appearance(uuid, text) from public, anon;
grant execute on function public.set_shapeshifter_appearance(uuid, text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.clear_shapeshifter_appearance(member_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.guard_caretaker_party_member_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
       'spell_slots', 'class_resources', 'class_choices', 'hit_dice_remaining',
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
$function$;

alter table public.party_members drop column disguise_race;

comment on column public.party_members.deity is
  'The character''s own words for their god. Not a copy of deities.name: deity_id is an optional link, and a deity the DM hides cannot be read through it by the player.';
