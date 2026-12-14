-- #1437 release 1: one fight is live at a time, per campaign.
--
-- One Fact, One Place: this adds no fact and no column. "Which fight is live" already lives in
-- encounter_state.is_running; what was missing is the rule that at most one row of a campaign holds it. Until now
-- only encounter-command's `start` stopped the other fights, in application code and after its own save, so a
-- failed stop or a race left two running rows and get_player_encounter_state silently showed players the newest.
--
-- 1. Fold: where a campaign has several running rows, keep the one get_player_encounter_state would show (newest
--    started_at, nulls last, then newest updated_at, then id) and stop the rest. A no-op where there is one or none.
-- 2. Make one live the only way a row becomes live: a BEFORE trigger stops the campaign's other running rows in the
--    same statement and transaction that sets is_running on this one, so no client has to remember to (encounter-command's
--    `start` and `make_live` just set their own row). The stops are ordinary updates, so the existing ring triggers
--    on encounter_state tell the campaign's clients, once, at commit.
-- 3. Constrain: a partial unique index, the backstop that refuses a second live row whatever writes it.
--
-- SECURITY INVOKER: it only touches rows the writer may already update (the DM's, or the service role's).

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

create function private.stop_other_live_fights()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.is_running then
    update public.encounter_state
       set is_running = false
     where campaign_id = new.campaign_id
       and is_running
       and id <> new.id;
  end if;
  return new;
end;
$$;

revoke execute on function private.stop_other_live_fights() from public, anon, authenticated;

create trigger encounter_state_stop_other_live_fights
  before insert or update of is_running on public.encounter_state
  for each row execute function private.stop_other_live_fights();

create unique index encounter_state_one_live
  on public.encounter_state (campaign_id)
  where is_running;
