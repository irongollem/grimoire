-- The AI table's meal on the road, taken in one transaction (#1222, story 8; PR #1418 review).
--
-- The narrator's table eats the played character's rations when days on the road pass (`agent-turn/rationsIo.ts`).
-- It reads the pack, plans the meal in code (`planProvisions`, the app's own) and writes the result. Written as
-- separate statements, a ration moved between the read and the write (another player handing two over, locked by
-- `give_inventory_item`) was overwritten by the planned remainder, and rations appeared from nowhere. This takes
-- what was planned from the rows as they stand, under a lock, and charges the hunger in the same transaction; a row
-- or a sheet that changed since the read refuses the whole meal (40001), and the caller reads again and replans.
--
-- One fact, one place: no table or column is added. The quantities live on `party_inventory`, the run without food
-- and the conditions on `party_members`; this only writes them.
--
-- Service role only: the edge function calls it after checking the caller runs this campaign's table, and every
-- statement carries the campaign. Security invoker, so it is no definer for the registry and bypasses nothing the
-- caller could not.

create function public.take_rations(
  p_campaign_id uuid,
  p_takes jsonb,
  p_member_id uuid,
  p_seen_run smallint,
  p_seen_conditions jsonb,
  p_run smallint,
  p_conditions jsonb
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_take record;
  v_left integer;
  v_run smallint;
  v_conditions jsonb;
begin
  -- In id order, so two meals at once lock the rows in the same order and cannot deadlock.
  for v_take in
    select (t->>'id')::uuid as id, (t->>'taken')::integer as taken, (t->>'seen')::integer as seen
    from jsonb_array_elements(p_takes) t
    order by (t->>'id')::uuid
  loop
    select quantity into v_left from public.party_inventory
    where id = v_take.id and campaign_id = p_campaign_id
    for update;
    if v_left is null or v_left <> v_take.seen or v_take.taken < 1 or v_take.taken > v_left then
      raise exception 'The rations moved since they were read' using errcode = '40001';
    end if;
    if v_left = v_take.taken then
      delete from public.party_inventory where id = v_take.id and campaign_id = p_campaign_id;
    else
      update public.party_inventory set quantity = v_left - v_take.taken where id = v_take.id and campaign_id = p_campaign_id;
    end if;
  end loop;

  select days_without_food, conditions into v_run, v_conditions from public.party_members
  where id = p_member_id and campaign_id = p_campaign_id
  for update;
  if not found then
    raise exception 'The character is not of this campaign' using errcode = '22023';
  end if;
  if v_run <> p_seen_run or v_conditions <> p_seen_conditions then
    raise exception 'The character changed since it was read' using errcode = '40001';
  end if;
  if p_run <> v_run or p_conditions <> v_conditions then
    update public.party_members set days_without_food = p_run, conditions = p_conditions
    where id = p_member_id and campaign_id = p_campaign_id;
  end if;
end;
$$;

revoke all on function public.take_rations(uuid, jsonb, uuid, smallint, jsonb, smallint, jsonb) from public, anon, authenticated;
grant execute on function public.take_rations(uuid, jsonb, uuid, smallint, jsonb, smallint, jsonb) to service_role;
