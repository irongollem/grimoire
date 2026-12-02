-- Who sits at the table for a sitting of the AI table (2 Dec 2026). The player chooses, before sitting down, for
-- each of the rest of the party: away (absent), there but only acting (present), or there and speaking for
-- themselves (speaking). The maintainer: "having them there but mute is just weird", and the table is to become
-- multiplayer, where a seat will also be taken by a person; seats are rows so that grows from here.
--
-- One fact, one place:
-- 1. Where does this fact live today? Nowhere. Whether a party member may be voiced is `party_members.ai_speaks`
--    (their player's word), which stays where it is: a seat's presence is this sitting's choice within it, not a
--    copy of it. Who the player plays is `agent_sessions.party_member_id`, and that member has no seat.
-- 2. Why can no existing table hold it? A different cardinality: one row per party member per sitting. A jsonb
--    column on `agent_sessions` would hold it today, but a seat will be read and taken by other people at a
--    multiplayer table, which needs a row each (its own policy, its own ring).
-- 3. What does it replace? Nothing stored: until now every party member was simply there, and spoke only on
--    their player's switch.
--
-- Written by `agent-turn` with the service role when a sitting begins (it checks the choices against the party and
-- the switch); read by the sitting's owner. No ring: like the sitting it belongs to, only its owner reads it, and
-- the page that begins the sitting already holds the choice.

create table public.agent_session_seats (
  session_id uuid not null references public.agent_sessions(id) on delete cascade,
  party_member_id uuid not null references public.party_members(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  presence text not null check (presence in ('absent', 'present', 'speaking')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, party_member_id)
);

comment on table public.agent_session_seats is 'Who of the rest of the party sits at a sitting of the AI table: absent, present (acts only) or speaking. The played character has no seat (agent_sessions.party_member_id).';

create index agent_session_seats_party_member_id_idx on public.agent_session_seats (party_member_id);
create index agent_session_seats_user_id_idx on public.agent_session_seats (user_id);

create trigger agent_session_seats_updated_at
  before update on public.agent_session_seats
  for each row execute procedure update_updated_at();

-- A seat belongs to its sitting's owner and its sitting's campaign: written with the service role, so the database
-- holds both itself rather than trusting the writer.
create function public.agent_session_seats_belong()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_session record;
begin
  select s.user_id, s.campaign_id into v_session from public.agent_sessions s where s.id = new.session_id;
  if new.user_id is distinct from v_session.user_id then
    raise exception 'a seat belongs to its sitting''s owner';
  end if;
  if not exists (select 1 from public.party_members pm where pm.id = new.party_member_id and pm.campaign_id = v_session.campaign_id) then
    raise exception 'a seat''s character must be of its sitting''s campaign';
  end if;
  return new;
end;
$$;

revoke execute on function public.agent_session_seats_belong() from public, anon, authenticated;

create trigger agent_session_seats_belong
  before insert or update on public.agent_session_seats
  for each row execute procedure public.agent_session_seats_belong();

alter table public.agent_session_seats enable row level security;

create policy "agent_session_seats_select" on public.agent_session_seats for select using ((select auth.uid()) = user_id);

grant select on public.agent_session_seats to authenticated;
grant select, insert, update, delete on public.agent_session_seats to service_role;

-- A demo starts with no sittings, so with no seats (`agent_sessions` is tier 1, not copied).
insert into private.demo_campaign_tables (table_name, tier, parent_column, parent_table, copy, reason)
values ('agent_session_seats', 2, 'party_member_id', 'party_members', false, 'play state: who sat at a sitting of the AI table; a demo starts with no sittings');
