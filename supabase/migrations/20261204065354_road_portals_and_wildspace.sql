-- Portals and wildspace on the road table (#1222, stories 14 and 15).
--
-- A portal is two places joined by a fixed time, not a distance: a gate to Sigil is crossed at once, a crossing of
-- the Astral Sea takes the days the DM says. Wildspace is the void between worlds that a spelljamming ship crosses
-- at about 100 million miles a day (Spelljammer: Adventures in Space, Astral Adventurer's Guide), so its
-- distances run to hundreds of millions of miles.
--
-- One fact, one place:
-- 1. Where does this live today? Nowhere: a road has a distance and nothing else says how two places are joined.
-- 2. Why no other table? A portal and a stretch of wildspace are roads in every other respect: two places, read from
--    both ends, a name, an encounter table, walked as one graph with the roads. They are a kind of going
--    (`going`), so they are rows of `location_roads`; `hours` is the one fact a portal has instead of a distance.
-- 3. What does it replace? Nothing. `distance` becomes null exactly for a portal, and `hours` is null for
--    everything else (`location_roads_measure`), so a row holds one measure, never both.

alter table public.location_roads alter column distance type numeric(14, 2);
alter table public.location_roads alter column distance drop not null;
alter table public.location_roads add column hours numeric(9, 2);

comment on column public.location_roads.distance is
  'How far, in `unit`; null for a portal, which has a time instead (`hours`). Up to 100,000 on land and water, up to a trillion in wildspace (going = space).';
comment on column public.location_roads.hours is
  'A portal''s crossing time in hours (0 for one stepped through at once); null for every other kind of going, which has a distance.';

alter table public.location_roads drop constraint location_roads_distance_check;
alter table public.location_roads drop constraint location_roads_going_check;
alter table public.location_roads add constraint location_roads_going_check
  check (going in ('road', 'track', 'river', 'sea', 'portal', 'space'));
alter table public.location_roads add constraint location_roads_measure check (
  case
    when going = 'portal' then distance is null and hours is not null and hours >= 0 and hours <= 8760
    else hours is null and distance is not null and distance > 0
      and distance <= case when going = 'space' then 999999999999 else 100000 end
  end
);

-- A spelljamming ship is its own kind of way (`space`): it alone crosses wildspace, at its `mph` there (about
-- 4.2 million: 100 million miles a day), and flies every other leg at its tactical speed (`speed_feet`). Its
-- wildspace speed is far past what any other way may claim, so the cap on `mph` is the kind's.
alter table public.travel_ways drop constraint travel_ways_kind_check;
alter table public.travel_ways add constraint travel_ways_kind_check
  check (kind in ('foot', 'ride', 'vehicle', 'water', 'air', 'space'));
alter table public.travel_ways alter column mph type numeric(12, 2);
alter table public.travel_ways drop constraint travel_ways_mph_check;
alter table public.travel_ways add constraint travel_ways_mph_check
  check (mph is null or (mph > 0 and mph <= case when kind = 'space' then 100000000 else 10000 end));

-- A player reads a road's time as they read its distance. The return type grows a column, so both are recreated.
drop function public.get_player_roads(uuid, uuid);
drop function private.player_roads(uuid, uuid);

create function private.player_roads(p_campaign_id uuid, p_member uuid)
returns table(id uuid, from_location_id uuid, to_location_id uuid, distance numeric, hours numeric, unit text, name text, going text, terrain text)
language sql stable security definer
set search_path to ''
as $$
  select r.id, r.from_location_id, r.to_location_id, r.distance, r.hours, r.unit, r.name, r.going, r.terrain
  from public.location_roads r
  join public.locations a on a.id = r.from_location_id
  join public.locations b on b.id = r.to_location_id
  where r.campaign_id = p_campaign_id
    and p_member is not null
    and private.in_audience(a.audience, a.audience_members, p_member)
    and private.in_audience(b.audience, b.audience_members, p_member);
$$;
revoke all on function private.player_roads(uuid, uuid) from public;

create function public.get_player_roads(p_campaign_id uuid, p_play_as_member_id uuid default null)
returns table(id uuid, from_location_id uuid, to_location_id uuid, distance numeric, hours numeric, unit text, name text, going text, terrain text)
language plpgsql stable security definer
set search_path to ''
as $$
declare
  v_member uuid;
begin
  -- A stranger is refused (42501) before anything is read; reader_of refuses a character named by a non-DM (42501)
  -- or one of another campaign (22023).
  if not (coalesce(private.is_campaign_dm(p_campaign_id), false) or coalesce(private.is_campaign_member(p_campaign_id), false)) then
    raise exception 'Not a member of this campaign' using errcode = '42501';
  end if;
  v_member := private.reader_of(p_campaign_id, p_play_as_member_id);
  return query select * from private.player_roads(p_campaign_id, v_member);
end;
$$;
revoke all on function public.get_player_roads(uuid, uuid) from public, anon;
grant execute on function public.get_player_roads(uuid, uuid) to authenticated, service_role;
