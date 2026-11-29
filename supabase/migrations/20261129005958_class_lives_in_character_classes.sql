-- A character's class and subclass live in character_classes, and nowhere else (#1291, wave 1).
--
-- One Fact, One Place (CLAUDE.md):
--   1. Where the fact lives: `character_classes`, one row per class (20261003105148). `party_members.class` and
--      `subclass` were a mirror of the primary row, kept in step by three triggers.
--   2. Nothing new is stored. Two columns, three triggers and three functions go.
--   3. What it replaces: the mirror itself. Every screen that read it showed a multiclass character as its
--      primary class alone (#1284), because the nearer column was the wrong one. The readers move to the rows in
--      the same change.
--
-- Dropping the columns loses nothing: no class can sit in them without a row. 20261003105148 gave every typed
-- class a row, and from then on its triggers cleared whatever an insert sent and recomputed the columns from the
-- rows on every update, so the columns could only ever repeat what the rows already said.
--
-- `party_members.level` stays for now: a character with no class keeps its level there, and wave 2 gives those
-- levels a row of their own before the column goes.
--
-- The one function that read the mirror is `set_character_down`, for the memorial's snapshot of the hero.
-- `character_memorials.class_name` stays, and stays text: a memorial is a snapshot by design, frozen when the
-- character falls. It now records every class ("Fighter 4 / Wizard 3"), not only the first.

comment on column public.character_memorials.class_name is
  'Snapshot: the character''s classes as they stood when it was set down. Never joined back to character_classes.';
comment on column public.character_memorials.level is
  'Snapshot: the character''s level when it was set down.';

-- ── 1. The memorial reads the class rows ─────────────────────────────────────
-- Restated whole from the applied definition (20261006222003) with the one expression changed.
CREATE OR REPLACE FUNCTION public.set_character_down(p_party_member_id uuid, p_kind text, p_game_date text, p_real_date date, p_account text, p_last_blow text, p_last_words text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    v_pm.level,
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
$function$;

-- ── 2. The mirror goes ───────────────────────────────────────────────────────
drop trigger party_members_mirror_class_insert on public.party_members;
drop trigger party_members_mirror_class_update on public.party_members;
drop trigger character_classes_refresh_mirror on public.character_classes;
drop function public.mirror_party_member_class();
drop function public.refresh_party_member_class_mirror();
drop function private.party_member_class_names(uuid);

alter table public.party_members
  drop column class,
  drop column subclass;
