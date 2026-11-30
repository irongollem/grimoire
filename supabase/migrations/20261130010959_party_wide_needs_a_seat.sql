-- #1292 PR 2c, decision 6: a member with no character reads nothing that needs a character.
--
-- A party-wide discovery has `visible_to` NULL ("everyone"), and `private.in_audience` answered true for it whoever
-- the reader was, a reader with no character included. So a member with no seat (a DM who plays no one, or a player
-- with no character yet) read the bestiary's NULL-visible discoveries through `get_player_visible_monsters`, and the
-- `discovered_monsters` policy listed them, while every other player read (quests, canon, notes, places) gave such a
-- reader nothing. "Everyone" means every character: the rule is now false for a reader that names no character,
-- NULL audience or not. The callers that pass `visible_to is null` (the discovered-monsters policy and projection,
-- the unread read, quest beats) are all player reads whose reader is `reader_of`, so this is the one place it lands.
-- The DM reads discoveries through the policy's DM branch, as before.
--
-- Unchanged on purpose: the calendar, notice boards and story facts are whole-campaign facts, not audience
-- reads, and a member without a seat still reads them. (The canon, lore and common-belief reads, whose own `me`
-- CTE gave a seatless reader nothing, call `reader_of` since decision 2.)
-- No table or column is created.

create or replace function private.in_audience(p_everyone boolean, p_members uuid[], p_member uuid)
returns boolean
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce(p_member is not null and (p_everyone or p_member = any (p_members)), false)
$$;
