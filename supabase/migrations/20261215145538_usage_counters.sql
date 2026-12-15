-- #1437 d1 "Measure the paths": anonymous weekly usage counters.
--
-- One Fact, One Place:
-- 1. Where does this fact live today? Nowhere. Vercel Web Analytics holds page
--    views at a processor and cannot be queried by action or click signal.
--    rate_limit_events, account_activity and feature_interest all carry a
--    user_id, which is the wrong shape for a fact that must not know who.
-- 2. Why can no existing table hold it? Every candidate is keyed on an account.
--    This fact must have NO user, campaign or entity column at all, and no
--    timestamp finer than its week (a last-write time on a low-count row is a
--    timing side channel). Different audience (admin only) and lifetime (26
--    weeks).
-- 3. What does it replace? Nothing in the schema. lib/analytics.ts keeps
--    covering anonymous marketing visitors.
--
-- No updated_at and no trigger, on purpose: see the Sanctioned Exceptions entry
-- in CLAUDE.md (same reasoning as public.reveals). RLS is on with no policy:
-- deny-all, written only by record_usage() and read only by
-- get_usage_counters() (admin) and service_role (scripts/usage-report.ts).

create table public.usage_counters (
  week date not null,
  kind text not null check (kind in ('route', 'action', 'rage_click', 'dead_click')),
  name text not null,
  lens text not null check (lens in ('dm', 'player')),
  n bigint not null check (n > 0),
  primary key (week, kind, name, lens),
  -- An action is one of a fixed list (mirrored in src/lib/usage/usageEvents.ts,
  -- held equal by a vitest); every other kind is a vue-router route name.
  constraint usage_counters_name_shape check (
    (kind = 'action' and name in (
      'fight_setup', 'fight_start', 'fight_end', 'fight_abandon', 'turn_taken',
      'damage', 'heal', 'sheet_damage', 'sheet_heal',
      'rest_short', 'rest_long', 'search_pick', 'search_command', 'quick_create'
    ))
    or (kind <> 'action' and name ~ '^[a-z][a-z0-9-]{0,47}$')
  ),
  constraint usage_counters_week_is_monday check (extract(isodow from week) = 1)
);

alter table public.usage_counters enable row level security;
revoke all on public.usage_counters from public, anon, authenticated;
grant select on public.usage_counters to service_role;

comment on table public.usage_counters is
  'Anonymous weekly counts of screens, named actions and click signals (#1437 d1). No user, campaign or entity column by design.';

-- ── The write: one batched call per flush ─────────────────────────────────
create function public.record_usage(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_week date := date_trunc('week', now() at time zone 'utc')::date;
  v_item jsonb;
  v_new int;
  v_mint boolean := false;
begin
  if v_uid is null then
    raise exception 'Not signed in';
  end if;

  -- A child account sends nothing; the client already knows, this repeats it.
  if private.is_child_account(v_uid) then
    return;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    raise exception 'record_usage: expected an array of at most 60 items';
  end if;

  -- A malformed payload is a bug or an attack: refuse the whole call.
  for v_item in select * from jsonb_array_elements(p_items) loop
    -- Total on purpose: every clause is wrapped so a missing key reads as
    -- "not valid" (false), never NULL, which `if` would treat as passing.
    if not coalesce(
         jsonb_typeof(v_item) = 'object'
         and jsonb_typeof(v_item -> 'n') = 'number'
         and (v_item ->> 'n') ~ '^[0-9]{1,6}$'
         and (v_item ->> 'n')::int >= 1
         and (v_item ->> 'lens') in ('dm', 'player')
         and (v_item ->> 'kind') in ('route', 'action', 'rage_click', 'dead_click')
         and (
           ((v_item ->> 'kind') = 'action' and (v_item ->> 'name') in (
             'fight_setup', 'fight_start', 'fight_end', 'fight_abandon', 'turn_taken',
             'damage', 'heal', 'sheet_damage', 'sheet_heal',
             'rest_short', 'rest_long', 'search_pick', 'search_command', 'quick_create'))
           or ((v_item ->> 'kind') <> 'action' and (v_item ->> 'name') ~ '^[a-z][a-z0-9-]{0,47}$')
         ),
         false) then
      raise exception 'record_usage: malformed item';
    end if;
  end loop;

  -- Over budget is a silent no-op: counting is never worth an error toast.
  if not public.check_rate_limit(v_uid, 'usage_flush', 30, 3600) then
    return;
  end if;

  -- Counting an existing cell is always allowed. Minting a NEW cell is what a
  -- hostile account would use to fill the table and blind the week, because
  -- route and click names are free-form lowercase strings (174 route names would
  -- drift in a list). Two ceilings, both on new cells only:
  --   * the week: past 4,000 cells nobody mints more (a real week holds ~1,200);
  --   * the account: at most 60 new cells per rolling 24 hours. A real account
  --     mints only the cells nobody has visited yet this week, so even the first
  --     visitor on a Monday (every route, 14 actions, 2 lenses, click kinds)
  --     stays under it, while 4,000 cells would take 67 account-days. The window
  --     (86,400 s) is inside the 25 hours rate_limit_events are kept.
  -- Over either, the new cells are dropped and the existing ones still count.
  select count(*) into v_new
    from (select distinct i.kind, i.name, i.lens
            from jsonb_to_recordset(p_items) as i(kind text, name text, lens text, n int)) c
   where not exists (
     select 1 from public.usage_counters u
      where u.week = v_week and u.kind = c.kind and u.name = c.name and u.lens = c.lens);

  if v_new > 0 then
    v_mint := (select count(*) from public.usage_counters where week = v_week) + v_new <= 4000
              and public.check_rate_limit(v_uid, 'usage_new_cell', 60, 86400, v_new);
  end if;

  -- Grouped first: one upsert may not touch a row twice. The clamp is per cell
  -- per call, so repeating one cell sixty times adds no more than 200. Ordered,
  -- so two concurrent flushes lock rows in one order and cannot deadlock.
  insert into public.usage_counters (week, kind, name, lens, n)
  select v_week, c.kind, c.name, c.lens, c.n
    from (select i.kind, i.name, i.lens, least(sum(i.n), 200)::bigint as n
            from jsonb_to_recordset(p_items) as i(kind text, name text, lens text, n int)
           group by i.kind, i.name, i.lens) c
   where v_mint or exists (
     select 1 from public.usage_counters u
      where u.week = v_week and u.kind = c.kind and u.name = c.name and u.lens = c.lens)
   order by c.kind, c.name, c.lens
  on conflict (week, kind, name, lens)
  do update set n = public.usage_counters.n + excluded.n;
end;
$$;

revoke all on function public.record_usage(jsonb) from public, anon;
grant execute on function public.record_usage(jsonb) to authenticated, service_role;

-- ── The read: admin only, cells under 5 are not shown ─────────────────────
create function public.get_usage_counters(p_from date, p_to date)
returns table (week date, kind text, name text, lens text, n bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_app_admin() then
    raise exception 'Not authorized';
  end if;

  return query
    select u.week, u.kind, u.name, u.lens, u.n
      from public.usage_counters u
     where u.week >= p_from and u.week <= p_to and u.n >= 5
     order by u.week desc, u.kind, u.n desc;
end;
$$;

revoke all on function public.get_usage_counters(date, date) from public, anon;
grant execute on function public.get_usage_counters(date, date) to authenticated, service_role;

-- ── Retention: 26 weeks, in the daily purge ───────────────────────────────
create or replace function private.purge_expired_retention()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform set_config('grimoire.retention_purge', 'on', true);

  delete from public.ai_credit_ledger
   where created_at < private.retention_horizon(7);

  delete from public.purchase_consents
   where created_at < private.retention_horizon(7);

  delete from public.admin_audit_log
   where created_at < private.retention_horizon(7);

  -- #643. Measured from received_at rather than created_at: for the email
  -- channel those differ — a request that arrived last month may be recorded
  -- today — and the clock this table evidences starts on receipt.
  delete from public.dsr_requests
   where received_at < private.retention_horizon(7);

  delete from public.abuse_guard_trips
   where created_at < now() - interval '180 days';

  delete from public.image_generation_jobs
   where created_at < now() - interval '90 days'
     and (status <> 'ready' or image_url is null);

  delete from public.ai_generation_jobs
   where created_at < now() - interval '365 days';

  delete from public.app_invites
   where (expires_at is not null and expires_at < now() - interval '90 days')
      or (max_uses is not null and use_count >= max_uses
          and created_at < now() - interval '90 days');

  delete from public.campaign_invites
   where (expires_at is not null and expires_at < now() - interval '90 days')
      or (max_uses is not null and use_count >= max_uses
          and created_at < now() - interval '90 days');

  delete from public.feature_interest
   where created_at < now() - interval '365 days';

  -- #1437 d1. A weekly total has no row age of its own beyond its week.
  delete from public.usage_counters
   where week < (now() at time zone 'utc')::date - 182;
end;
$$;
