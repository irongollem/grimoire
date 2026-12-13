-- #1437 release 1: one fight is live at a time, per campaign.
--
-- One Fact, One Place: this adds no fact and no column. "Which fight is live" already lives in
-- encounter_state.is_running; what was missing is the rule that at most one row of a campaign holds it. Until now
-- only encounter-command's `start` stopped the other fights, in application code and after its own save, so a
-- failed stop or a race left two running rows and get_player_encounter_state silently showed players the newest.
--
-- 1. Fold: where a campaign has several running rows, keep the one get_player_encounter_state would show (newest
--    started_at, nulls last, then newest updated_at, then id) and stop the rest. A no-op where there is one or none.
-- 2. Constrain: a partial unique index, so a second live row is refused by the database. `start` and `make_live`
--    (encounter-command) stop the other fights before saving their own row.

update public.encounter_state s
   set is_running = false
 where s.is_running
   and s.id <> (
     select o.id
       from public.encounter_state o
      where o.campaign_id = s.campaign_id
        and o.is_running
      order by o.started_at desc nulls last, o.updated_at desc, o.id
      limit 1
   );

create unique index encounter_state_one_live
  on public.encounter_state (campaign_id)
  where is_running;
