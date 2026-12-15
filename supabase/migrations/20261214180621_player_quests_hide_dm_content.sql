-- Players read quests only through get_player_visible_quests (quests_select lets the
-- owner and the DM read the table, nobody else). The projection returned `q.*`, so
-- a quest's `dm_content`, the DM's own notes, reached every player who could see the
-- quest, in the RPC response. The column list is spelled out with `dm_content` as
-- null, so a column added to quests later is not exposed until someone decides it
-- should be (the RPC fails to compile against a changed row type rather than leaking).
--
-- No table or column is added: this narrows an existing projection.

create or replace function public.get_player_visible_quests(
  p_campaign_id uuid default null,
  p_quest_id uuid default null,
  p_play_as_member_id uuid default null
) returns setof public.quests
language plpgsql stable security definer
set search_path to 'public', 'private'
as $$
declare
  v_play_as uuid;
  v_play_campaign uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- A DM plays one character, in that character's campaign (asked for by id, with no campaign named, the character's
  -- own); reader_of refuses a non-DM that names one, and a character of another campaign. Anyone else reads as their
  -- own seat, row by row.
  if p_play_as_member_id is not null then
    v_play_campaign := coalesce(p_campaign_id, (select pm.campaign_id from public.party_members pm where pm.id = p_play_as_member_id));
    v_play_as := private.reader_of(v_play_campaign, p_play_as_member_id);
  end if;

  -- Loot is an event, so it reaches players through the beat that grants it (loot_placements), not through the quest
  -- header (#799, #830). The DM's notes never reach a player: dm_content is returned as null.
  return query select
    q.id, q.user_id, q.campaign_id, q.parent_quest_id, q.title, q.summary, q.status, q.giver_npc_id, q.location_id,
    q.tags, q.started_at, q.resolved_at, q.created_at, q.updated_at, q.ai_provenance, q.entry_beat_id, q.demo_source,
    null::text as dm_content,
    q.xp_reward, q.xp_awarded_at, q.arc_id
  from public.quests q
  where q.campaign_id is not null
    and (p_campaign_id is null or q.campaign_id = p_campaign_id)
    and (p_quest_id is null or q.id = p_quest_id)
    and (v_play_campaign is null or q.campaign_id = v_play_campaign)
    and private.quest_shown_to(q.id, coalesce(v_play_as, private.reader_of(q.campaign_id)));
end;
$$;
