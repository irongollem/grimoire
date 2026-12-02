-- A turn of the AI table runs on the server to its end (#1401 story 1, 2 Dec 2026). Until now a turn belonged to the
-- browser tab that sent it: the request's own abort was the Stop button, so a player who opened "The story so far"
-- mid-turn aborted it as if they had pressed Stop, and the action was lost. Now the turn runs whether or not anyone is
-- watching, Stop is an explicit request, and a page that comes back can see that a turn is still being answered.
--
-- One fact, one place:
-- 1. Where does this fact live today? Nowhere: whether a turn is running lived only in the tab's open request.
-- 2. Why can no existing table hold it? It is the sitting's own state, one at a time: a column on `agent_sessions`
--    (same cardinality, same audience: only the sitting's owner reads it).
-- 3. What does it replace? The request's abort signal as the meaning of Stop; nothing stored.
--
-- Written by `agent-turn` with the service role only, like the sitting's other server-kept columns.

alter table public.agent_sessions
  add column turn_started_at timestamptz,
  add column stop_requested_at timestamptz;

comment on column public.agent_sessions.turn_started_at is 'When the turn now being answered began; null when none runs. Set and cleared by agent-turn; a page that comes back shows the Narrator still answering while it is set.';
comment on column public.agent_sessions.stop_requested_at is 'The player pressed Stop on the running turn: agent-turn ends it there and keeps what was said. Cleared when the next turn begins.';
