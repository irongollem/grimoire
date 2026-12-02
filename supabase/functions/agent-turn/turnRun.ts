// A turn belongs to the server, not to the tab that sent it (#1401 story 1, 2 Dec 2026). The sitting's row says whether
// one is being answered (`turn_started_at`) and whether Stop was pressed on it (`stop_requested_at`); this file holds
// the rules over those two columns, apart from the queries that read and write them (`index.ts`).

import { UUID_RE } from "../_shared/agent/parse.ts";
import { MESSAGES, type AgentTurnDeps, type Refusal, type SessionRow } from "./turnTypes.ts";

/**
 * How long a started turn counts as still running. Above the platform's wall clock for an edge function (400 s), so a
 * turn that is alive is never judged dead; a turn that crashed without clearing its mark frees the sitting after this.
 */
export const TURN_STALE_MS = 8 * 60_000;

/** How often a running turn reads its own sitting for a Stop. A server reading its own row, not a client poll. */
export const STOP_POLL_MS = 1000;

/** Whether the sitting has a turn being answered: started, and not so long ago that it must have died. */
export function turnRunning(session: Pick<SessionRow, "turn_started_at">, now: number): boolean {
  if (session.turn_started_at === null || session.turn_started_at === undefined) return false;
  const started = Date.parse(session.turn_started_at);
  return Number.isFinite(started) && now - started < TURN_STALE_MS;
}

/**
 * Stop is a request (`{ stop: true, sessionId }`): the turn reads it and ends where it is, keeping what was said.
 * Someone else's sitting is "not found", like everywhere else. Null is "done" (204); a stop for a sitting with no
 * turn running changes nothing and is done too.
 */
export async function stopTurn(input: {
  userId: string;
  sessionId: unknown;
  deps: Pick<AgentTurnDeps, "loadSession" | "now" | "turnRun">;
}): Promise<Refusal | null> {
  const { userId, sessionId, deps } = input;
  if (typeof sessionId !== "string" || !UUID_RE.test(sessionId)) return { status: 400, error: MESSAGES.badBody };
  const session = await deps.loadSession(sessionId);
  if (!session || session.user_id !== userId) return { status: 404, error: MESSAGES.notFound };
  if (turnRunning(session, deps.now())) await deps.turnRun.requestStop(sessionId);
  return null;
}

/**
 * Watches a running turn's sitting for a Stop and aborts `controller` when it is pressed. Returns the way to stop
 * watching. A read that fails is logged and tried again: a Stop that could not be read yet is not a reason to end a turn.
 */
export function watchForStop(input: {
  sessionId: string;
  deps: Pick<AgentTurnDeps, "turnRun">;
  controller: AbortController;
}): () => void {
  const { sessionId, deps, controller } = input;
  let reading = false;
  const timer = setInterval(() => {
    if (reading || controller.signal.aborted) return;
    reading = true;
    deps.turnRun.stopRequested(sessionId)
      .then((asked) => {
        if (asked) controller.abort();
      })
      .catch((error) => console.error("agent-turn: reading the sitting for a Stop failed:", error))
      .finally(() => {
        reading = false;
      });
  }, deps.turnRun.pollMs);
  return () => clearInterval(timer);
}
