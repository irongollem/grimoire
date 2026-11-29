-- What a player has discovered: the people and places revealed to their character (#1299).
--
-- One Fact, One Place (CLAUDE.md): no table and no column. The facts live in `npc_reveals` and `location_reveals`
-- (a row per character the DM revealed a person or place to); this reads both in one request, so the player portal's
-- unread dots for People and the Atlas cost one read at boot rather than two. When the player has read a discovery
-- is `player_read_items`, as for every other dot.
--
-- SECURITY INVOKER: both tables' read policies already admit exactly the DM and the player seated at the character,
-- so the function needs no rights of its own and no caller check beyond what row security does.

create function public.get_my_discoveries(p_campaign_id uuid)
returns table (kind text, entity_id uuid, discovered_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with seat as (
    select cm.party_member_id
      from public.campaign_members cm
     where cm.campaign_id = p_campaign_id
       and cm.user_id = (select auth.uid())
       and cm.party_member_id is not null
  )
  select 'npc'::text, r.npc_id, min(r.revealed_at)
    from public.npc_reveals r
   where r.campaign_id = p_campaign_id and r.party_member_id in (select party_member_id from seat)
   group by r.npc_id
  union all
  select 'location'::text, r.location_id, min(r.revealed_at)
    from public.location_reveals r
   where r.campaign_id = p_campaign_id and r.party_member_id in (select party_member_id from seat)
   group by r.location_id;
$$;

revoke execute on function public.get_my_discoveries(uuid) from public, anon;
grant execute on function public.get_my_discoveries(uuid) to authenticated, service_role;
