-- #1292 PR 2c, decision 4: the place path everywhere.
--
-- A player sees an NPC two ways: it is named in the NPC's own audience, or it stands in a place that shares its
-- people with them (`locations.is_npcs_shared`). `private.npc_shown_to` answers both, and the NPC projection, the
-- unread read and the world ties already use it. `private.npc_is_visible_to_caller`, the helper behind the policy
-- that lets a player rate an NPC (`player_npc_ratings`), tested only the NPC's own audience, so a player who
-- met someone through a place could see them and not rate them. It asks `npc_shown_to` now, for the caller's seat.
--
-- Kept as it was: the caller must be a member of the NPC's campaign, and the NPC's author passes (an author who is
-- also a member rates their own NPC through the same policy). No table or column is created.

CREATE OR REPLACE FUNCTION private.npc_is_visible_to_caller(p_npc_id uuid, p_campaign_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  -- Total by construction (CLAUDE.md item 3): `exists` is never null, and the
  -- coalesce keeps it that way if this is ever rewritten as a comparison.
  select coalesce((
    select exists (
      select 1
        from npcs n
       where n.id = p_npc_id
         and n.campaign_id = p_campaign_id
         and exists (select 1 from campaign_members cm
                      where cm.campaign_id = n.campaign_id and cm.user_id = (select auth.uid()))
         and (n.user_id = (select auth.uid())
              or private.npc_shown_to(n.id, private.reader_of(n.campaign_id)))
    )
  ), false);
$function$;
