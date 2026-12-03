-- What a character keeps, and for how long (#1021; maintainer, 3 Dec 2026: "3 memory writes, only 12 newest memories
-- makes them goldfish. Please redesign that memory system", "key-stone memories and memory summaries").
--
-- A character's call read its 12 newest memories, so an old promise, a believed lie or an old wrong slid out of reach
-- after a few busy turns. Measured on 3 Dec 2026 (gpt-6-luna, 2 characters x 6 old-memory questions x 3 runs): the
-- newest 12 answered 11 of 36, pinned memories with the newest 12 22 of 36, pinned with a summary and the newest 12
-- 36 of 36 (every memory sent: 34). So a call now carries three layers: the character's summary of the story so far,
-- every keystone, and what is newer than the summary.
--
-- 1. Where do these facts live today? Nowhere: which memories must never age out, and what a character remembers of
--    what has aged out, are both new.
-- 2. Why can no existing table hold them? They are about the memory rows, so they sit on them:
--    - `keystone` is a property of one memory (always sent). It is the DM's to set and clear, so it is stored and not
--      derived, though writers default it: a memory written by hand, a promise, a believed lie, and one that
--      discloses a campaign secret start as keystones.
--    - The summary is one more memory row, of kind `summary`, in the same ledger: one per character (a unique
--      index), with `covers_until` saying up to when it has folded the ledger in. Not a column on `npcs`: players read
--      revealed NPC rows, and a summary folds in memories the DM never shared, so it must stay behind
--      `npc_memories_select` (DM only). It is held to audience `nobody`, so `get_player_npc_memories` never returns it.
-- 3. What does it replace? Nothing is dropped: the newest-12 window was a read rule in code, now replaced there.
--    Folded memories stay in the ledger for the DM and the players they were shared with; the calls stop sending
--    them once the summary covers them.

alter table public.npc_memories
  add column keystone boolean not null default false,
  add column covers_until timestamptz;

alter table public.party_member_memories
  add column keystone boolean not null default false,
  add column covers_until timestamptz;

comment on column public.npc_memories.keystone is
  'Always sent to the character''s call, however old (#1021). Writers default it on for a memory written by hand, a promise, a believed lie and one that discloses a secret; the DM may clear or set it.';
comment on column public.npc_memories.covers_until is
  'Only on the summary row (kind summary): the created_at of the newest memory folded into it. Memories at or before it reach the call only through the summary, unless they are keystones.';
comment on column public.party_member_memories.keystone is
  'Always sent to the character''s call, however old (#1021). Writers default it on for a memory written by hand, a promise and a believed lie; the DM may clear or set it.';
comment on column public.party_member_memories.covers_until is
  'Only on the summary row (kind summary): the created_at of the newest memory folded into it.';

-- The summary is a kind of its own, longer than one memory (the fold writes about 150 words).
alter table public.npc_memories drop constraint npc_memories_kind_check;
alter table public.npc_memories add constraint npc_memories_kind_check
  check (kind in ('revealed', 'learned', 'promise', 'deceived', 'attitude', 'event', 'summary'));
alter table public.npc_memories drop constraint npc_memories_body_check;
alter table public.npc_memories add constraint npc_memories_body_check
  check (char_length(body) between 1 and (case when kind = 'summary' then 2000 else 1000 end));
alter table public.npc_memories add constraint npc_memories_summary_shape
  check ((kind = 'summary') = (covers_until is not null));
-- A summary is the character's own, whole and private: never shown to a player, never a keystone or a secret's line.
alter table public.npc_memories add constraint npc_memories_summary_private
  check (kind <> 'summary' or (audience = 'nobody' and not keystone and secret_id is null and cardinality(party_member_ids) = 0));
create unique index npc_memories_one_summary on public.npc_memories (npc_id) where kind = 'summary';

alter table public.party_member_memories drop constraint party_member_memories_kind_check;
alter table public.party_member_memories add constraint party_member_memories_kind_check
  check (kind in ('revealed', 'learned', 'promise', 'deceived', 'attitude', 'event', 'summary'));
alter table public.party_member_memories drop constraint party_member_memories_body_check;
alter table public.party_member_memories add constraint party_member_memories_body_check
  check (length(btrim(body)) between 1 and (case when kind = 'summary' then 2000 else 1000 end));
alter table public.party_member_memories add constraint party_member_memories_summary_shape
  check ((kind = 'summary') = (covers_until is not null));
alter table public.party_member_memories add constraint party_member_memories_summary_not_keystone
  check (kind <> 'summary' or not keystone);
create unique index party_member_memories_one_summary on public.party_member_memories (party_member_id) where kind = 'summary';

-- The rows already written get the writers' default.
update public.npc_memories set keystone = true
 where ai_provenance is null or kind in ('promise', 'deceived') or secret_id is not null;
update public.party_member_memories set keystone = true
 where ai_provenance is null or kind in ('promise', 'deceived');
