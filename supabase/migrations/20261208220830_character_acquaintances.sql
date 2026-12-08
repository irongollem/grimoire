-- #1419 story 3: who knows the player character's name.
--
-- Seen live (5 Dec 2026): a character the party had never met called the player character by name, because every
-- character's call was handed the name. A character now learns it when someone says it in their hearing at the table
-- (the server reads it from the shown lines, no model), or because the DM marked them as already knowing it in prep.
--
-- 1. Where does this fact live today? Nowhere. Every character was given the name; nothing recorded an introduction.
--    `npc_memories` holds what a character remembers in prose, which a name check cannot read and which a fold may
--    rewrite; whether a name is known must be exact.
-- 2. Why can no existing table hold it? Cardinality: a character knows any number of party members, and a party
--    member is known by any number of characters, so it is a pair. Neither `npcs` nor `party_members` can hold it as a
--    column.
-- 3. What does it replace? The name handed to every character's call (`playerName` threaded into `heardFrom`) and the
--    narrator's rule that the room knows the player by name. Both go in the same change, in code.
--
-- `created_at` is when they learned it ("since"); a row is never edited, only added or removed, but every table keeps
-- the updated_at trigger. Reads: the server (service role) for each character's call, the DM in the AI table's prep
-- dialog. Players never read it.

create table public.character_acquaintances (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  npc_id uuid not null references public.npcs (id) on delete cascade,
  party_member_id uuid not null references public.party_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (npc_id, party_member_id)
);

comment on table public.character_acquaintances is
  'Which characters know a party member''s name (#1419). Learned at the AI table when the name is said in their hearing, or marked by the DM in prep. created_at is when they learned it.';

create index character_acquaintances_campaign_id_idx on public.character_acquaintances (campaign_id);
create index character_acquaintances_party_member_id_idx on public.character_acquaintances (party_member_id);
create index character_acquaintances_user_id_idx on public.character_acquaintances (user_id);

create trigger character_acquaintances_updated_at
  before update on public.character_acquaintances
  for each row execute procedure update_updated_at();

create trigger zz_same_campaign_refs
  before insert or update of npc_id, party_member_id, campaign_id on public.character_acquaintances
  for each row execute function private.enforce_same_campaign_refs(
    'npc_id', 'npcs', 'owned',
    'party_member_id', 'party_members', 'owned');

-- The prep dialog on a second device, and the table screen, hear a change through the doorbell.
create trigger character_acquaintances_signal_insert
  after insert on public.character_acquaintances
  referencing new table as changed
  for each statement execute function public.signal_campaign_change();
create trigger character_acquaintances_signal_update
  after update on public.character_acquaintances
  referencing old table as left_rows new table as changed
  for each statement execute function public.signal_campaign_change();
create trigger character_acquaintances_signal_delete
  after delete on public.character_acquaintances
  referencing old table as changed
  for each statement execute function public.signal_campaign_change();

alter table public.character_acquaintances enable row level security;

create policy character_acquaintances_select on public.character_acquaintances
  for select using (private.is_campaign_dm(campaign_id));
create policy character_acquaintances_insert on public.character_acquaintances
  for insert with check (private.is_campaign_dm(campaign_id) and user_id = (select auth.uid()));
create policy character_acquaintances_update on public.character_acquaintances
  for update using (private.is_campaign_dm(campaign_id)) with check (private.is_campaign_dm(campaign_id));
create policy character_acquaintances_delete on public.character_acquaintances
  for delete using (private.is_campaign_dm(campaign_id));

grant select, insert, update, delete on public.character_acquaintances to authenticated, service_role;

-- Prep data a template's author may set (a pregenerated hero the innkeeper already knows), so a demo copy keeps it.
insert into private.demo_campaign_tables (table_name, tier, parent_column, parent_table, copy, defer_columns, reason)
values ('character_acquaintances', 1, null, null, true, '{}', null);
