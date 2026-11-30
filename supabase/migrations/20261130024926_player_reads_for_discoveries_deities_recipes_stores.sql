-- #1292 PR 2d: four player reads that went through the table's own policy now go through a projection.
--
-- Where does this fact live today? Unchanged: `discovered_monsters.visible_to`, `deities.player_visible_to`,
-- `crafting_recipes.player_visible_to` and `locations.player_visible_to` + `is_inventory_shared` (store stock). No
-- table or column is created, and nothing is copied: each function below only reads those and asks
-- `private.in_audience` about the reader.
--
-- Why a projection? The policies on those tables read the caller's own seat (`reader_of(campaign)` takes no play-as),
-- and the DM branch of each short-circuits first. So a DM playing a character at the AI table read every row, and the
-- player screens kept a client-side membership test to narrow it, a second copy of the rule that could disagree with
-- the server (the Codex tested the DM's own, absent, seat and so showed a DM at the table no deities at all). Every
-- other player read already takes `p_play_as_member_id` and resolves the reader through `private.reader_of`; these four
-- do the same, so the screen renders what the server returns and tests nothing itself.
--
-- A member of the campaign only: anyone else is refused (42501), as is a non-DM naming a character (by `reader_of`).
-- A reader with no character reads nothing (`in_audience` is false for no member). The columns are the base table's:
-- its policy hid rows, never columns. Deities carry their pantheon's id and name as `pantheon`, null when the
-- pantheon itself is not shown to the reader, which is what the old embed gave under the pantheons policy.

create function public.get_player_discoveries(p_campaign_id uuid, p_play_as_member_id uuid default null)
returns setof public.discovered_monsters
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reader uuid;
begin
  if not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  return query
    select dm.*
      from public.discovered_monsters dm
     where dm.campaign_id = p_campaign_id
       and private.in_audience(dm.visible_to is null, dm.visible_to, v_reader)
     order by dm.discovered_at desc;
end;
$$;

create function public.get_player_deities(p_campaign_id uuid, p_play_as_member_id uuid default null)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reader uuid;
begin
  if not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  return query
    select to_jsonb(d) || jsonb_build_object('pantheon', (
             select jsonb_build_object('id', p.id, 'name', p.name)
               from public.pantheons p
              where p.id = d.pantheon_id
                and private.in_audience(false, p.player_visible_to, v_reader)
           ))
      from public.deities d
     where d.campaign_id = p_campaign_id
       and private.in_audience(false, d.player_visible_to, v_reader)
     order by d.name;
end;
$$;

create function public.get_player_recipes(p_campaign_id uuid, p_play_as_member_id uuid default null)
returns setof public.crafting_recipes
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reader uuid;
begin
  if not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  return query
    select r.*
      from public.crafting_recipes r
     where r.campaign_id = p_campaign_id
       and private.in_audience(false, r.player_visible_to, v_reader)
     order by r.name;
end;
$$;

-- The visible wares of every store in the campaign that the reader may see and whose stock is shared; the caller picks
-- its store by location_id.
create function public.get_player_store_items(p_campaign_id uuid, p_play_as_member_id uuid default null)
returns setof public.store_items
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_reader uuid;
begin
  if not coalesce(private.is_campaign_member(p_campaign_id), false) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_reader := private.reader_of(p_campaign_id, p_play_as_member_id);
  return query
    select s.*
      from public.store_items s
      join public.locations l on l.id = s.location_id
     where l.campaign_id = p_campaign_id
       and s.visible = true
       and l.is_inventory_shared = true
       and private.in_audience(false, l.player_visible_to, v_reader)
     order by s.sort_order;
end;
$$;

revoke execute on function public.get_player_discoveries(uuid, uuid) from public, anon;
revoke execute on function public.get_player_deities(uuid, uuid) from public, anon;
revoke execute on function public.get_player_recipes(uuid, uuid) from public, anon;
revoke execute on function public.get_player_store_items(uuid, uuid) from public, anon;
grant execute on function public.get_player_discoveries(uuid, uuid) to authenticated, service_role;
grant execute on function public.get_player_deities(uuid, uuid) to authenticated, service_role;
grant execute on function public.get_player_recipes(uuid, uuid) to authenticated, service_role;
grant execute on function public.get_player_store_items(uuid, uuid) to authenticated, service_role;
